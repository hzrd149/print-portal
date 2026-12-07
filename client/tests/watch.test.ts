import { expect, test } from 'bun:test';
import { PrintClient, type ToolCallResult } from '../src/client.ts';
import type { Job } from '../src/protocol.ts';

const job = (status: string, reason: string | null = null): Job => ({
  id: 'j',
  owner: 'o',
  printer: 'office',
  status,
  created: 0,
  options: '{}',
  reason,
});

/** A client whose `jobs_get` answers with `answer()`. */
const clientFor = (answer: () => Promise<Job>) =>
  new PrintClient(
    { pubkey: 'a'.repeat(64) },
    {
      async call(name): Promise<ToolCallResult> {
        expect(name).toBe('jobs_get');
        try {
          return { structuredContent: await answer() };
        } catch (e) {
          return { isError: true, content: [{ type: 'text', text: (e as Error).message }] };
        }
      },
    },
    { getPublicKey: async () => 'b'.repeat(64), signEvent: async () => Promise.reject(Error('unused')) },
  );

test('yields the first state and each change, and ends at a terminal state', async () => {
  const states = [
    job('unknown'),
    job('pending'),
    job('pending'),
    job('processing'),
    job('processing', 'Paper low'),
    job('completed'),
  ];
  let polls = 0;
  const seen: string[] = [];
  for await (const j of clientFor(async () => states[polls++]).watch('j', { interval: 1 }))
    seen.push(j.reason ? `${j.status}: ${j.reason}` : j.status);
  expect(seen).toEqual(['unknown', 'pending', 'processing', 'processing: Paper low', 'completed']);
  expect(polls).toBe(6);
});

test('stops when the signal aborts', async () => {
  const controller = new AbortController();
  const seen: string[] = [];
  let polls = 0;
  const client = clientFor(async () => (polls++, job('processing')));
  for await (const j of client.watch('j', { interval: 60_000, signal: controller.signal })) {
    seen.push(j.status);
    setTimeout(() => controller.abort(), 5);
  }
  expect(seen).toEqual(['processing']);
  expect(polls).toBe(1);
});

test('a failed poll throws out of the loop', async () => {
  const client = clientFor(async () => Promise.reject(Error('Job unavailable')));
  const run = async () => {
    for await (const _ of client.watch('j')) void _;
  };
  await expect(run()).rejects.toThrow('Job unavailable');
});
