// Small, pure helpers for print jobs and errors.
import { TERMINAL_JOB_STATUSES, type Job } from './protocol.ts';

/** Whether the job has stopped changing (completed, cancelled, failed and so on). */
export const isTerminal = (job: Job) => TERMINAL_JOB_STATUSES.includes(job.status);

export function errorText(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
