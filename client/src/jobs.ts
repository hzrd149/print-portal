// Small, pure helpers for print jobs and errors.
import { TERMINAL_JOB_STATUSES, type Job } from './protocol.ts';

/** Whether the job has stopped changing (completed, cancelled, failed and so on). */
export const isTerminal = (job: Pick<Job, 'status'>): boolean => TERMINAL_JOB_STATUSES.includes(job.status);

/** The message of an error, or the value as a string. */
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
