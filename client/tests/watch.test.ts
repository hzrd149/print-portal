import { expect, test } from 'bun:test';
import type { Job } from '../src/protocol.ts';
import { watchJob } from '../src/watch.ts';

const job = (status: string, reason: string | null = null): Job => ({
  id: 'j',
  owner: 'o',
  printer: 'office',
  status,
  created: 0,
  options: '{}',
  reason,
});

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
  for await (const j of watchJob({ job: async () => states[polls++] }, 'j', { intervalMs: 1 }))
    seen.push(j.reason ? `${j.status}: ${j.reason}` : j.status);
  expect(seen).toEqual(['unknown', 'pending', 'processing', 'processing: Paper low', 'completed']);
  expect(polls).toBe(6);
});

test('stops when the signal aborts', async () => {
  const controller = new AbortController();
  const seen: string[] = [];
  let polls = 0;
  for await (const j of watchJob({ job: async () => (polls++, job('processing')) }, 'j', {
    intervalMs: 60_000,
    signal: controller.signal,
  })) {
    seen.push(j.status);
    setTimeout(() => controller.abort(), 5);
  }
  expect(seen).toEqual(['processing']);
  expect(polls).toBe(1);
});

test('a failed poll throws out of the loop', async () => {
  const run = async () => {
    for await (const _ of watchJob({ job: async () => Promise.reject(Error('Job unavailable')) }, 'j')) void _;
  };
  await expect(run()).rejects.toThrow('Job unavailable');
});
