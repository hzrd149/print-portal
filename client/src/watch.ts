// Follow a job until it stops changing.
import { isTerminal } from './jobs.ts';
import type { Job } from './protocol.ts';

/** Options for `watchJob`. */
export interface WatchOptions {
  /** How often to ask the server, in milliseconds; 3000 by default. */
  intervalMs?: number;
  /** Stops the watch (the iterator then ends without an error). */
  signal?: AbortSignal;
}

/**
 * Poll `jobs_get` (through `client.job`): yields the job's first state and
 * each change of status or reason, and ends after a terminal state. A failed
 * poll throws out of the loop; start a new watch to carry on.
 */
export async function* watchJob(
  client: { job(id: string): Promise<Job> },
  id: string,
  { intervalMs = 3000, signal }: WatchOptions = {},
): AsyncGenerator<Job, void, undefined> {
  let last: string | undefined;
  while (!signal?.aborted) {
    const job = await client.job(id);
    if (signal?.aborted) return;
    const key = `${job.status}\n${job.reason ?? ''}`;
    if (key !== last) {
      last = key;
      yield job;
    }
    if (isTerminal(job)) return;
    await sleep(intervalMs, signal);
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}
