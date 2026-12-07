import { describe, expect, it } from 'vitest';
import { TaskQueue } from './queue';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('TaskQueue', () => {
  it('runs at most the cap per key, first in first out', async () => {
    const gates = new Map<string, ReturnType<typeof deferred>>();
    const started: string[] = [];
    const queue = new TaskQueue<{ id: string; key: string }>(
      async (task) => {
        started.push(task.id);
        const gate = deferred();
        gates.set(task.id, gate);
        await gate.promise;
      },
      (key) => (key === 'a' ? 2 : 1),
    );
    for (const id of ['1', '2', '3', '4']) queue.push({ id, key: 'a' });
    queue.push({ id: 'b1', key: 'b' });
    expect(started).toEqual(['1', '2', 'b1']);
    expect(queue.active('a')).toBe(2);
    expect(queue.push({ id: '3', key: 'a' })).toBe(false);

    expect(queue.cancel('3')).toBe(true);
    expect(queue.cancel('1')).toBe(false);
    gates.get('1')!.resolve();
    await tick();
    expect(started).toEqual(['1', '2', 'b1', '4']);
    expect(queue.active('a')).toBe(2);

    for (const g of gates.values()) g.resolve();
    await queue.idle();
    expect(queue.size).toBe(0);
  });

  it('keeps going after a task throws', async () => {
    const done: string[] = [];
    const queue = new TaskQueue<{ id: string; key: string }>(
      async (task) => {
        if (task.id === 'x') throw Error('boom');
        done.push(task.id);
      },
      () => 1,
    );
    queue.push({ id: 'x', key: 'k' });
    queue.push({ id: 'y', key: 'k' });
    await queue.idle();
    expect(done).toEqual(['y']);
  });
});
