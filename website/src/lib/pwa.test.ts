import { describe, expect, it, vi } from 'vitest';
import { reloadOnPreloadError, whenIdle, type BusyQueue } from './pwa';

function queue(busy: boolean) {
  const listeners = new Set<() => void>();
  const q = {
    busy,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    set(next: boolean) {
      q.busy = next;
      for (const l of [...listeners]) l();
    },
    listeners,
  };
  return q satisfies BusyQueue;
}

describe('update prompt', () => {
  it('shows at once when nothing is sending', () => {
    const show = vi.fn();
    whenIdle(queue(false), show);
    expect(show).toHaveBeenCalledOnce();
  });

  it('waits until the send queue is idle, then shows once', () => {
    const q = queue(true);
    const show = vi.fn();
    whenIdle(q, show);
    q.set(true);
    expect(show).not.toHaveBeenCalled();
    q.set(false);
    q.set(false);
    expect(show).toHaveBeenCalledOnce();
    expect(q.listeners.size).toBe(0);
  });
});

describe('preload errors', () => {
  it('reloads once, and not again within a minute', () => {
    const target = new EventTarget() as EventTarget & { location: { reload(): void } };
    target.location = { reload: vi.fn() };
    const stored = new Map<string, string>();
    const storage = {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => void stored.set(k, v),
    } as Storage;
    let now = 100_000;
    reloadOnPreloadError(target as unknown as Window, storage, () => now);
    const fire = () => {
      const event = new Event('vite:preloadError', { cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(fire()).toBe(true);
    now += 5_000;
    expect(fire()).toBe(false);
    expect(target.location.reload).toHaveBeenCalledOnce();
    now += 120_000;
    expect(fire()).toBe(true);
    expect(target.location.reload).toHaveBeenCalledTimes(2);
  });
});
