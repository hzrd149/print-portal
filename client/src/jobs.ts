// Small, pure helpers for showing print jobs and errors.
import { TERMINAL_JOB_STATUSES, type Job } from '../../napplet/src/protocol.js';
import { describeOptions } from '../../napplet/src/print-options.js';

/** Whether the job has stopped changing (completed, cancelled, failed and so on). */
export const isTerminal = (job: Job) => TERMINAL_JOB_STATUSES.includes(job.status);

export function errorText(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

/** A one-line status for a job, with its reason when there is one. */
export function jobMessage(job: Job) {
  if (job.status === 'unknown') return 'Sent, but the printer did not confirm it';
  return `Job ${job.status}${job.reason ? `: ${job.reason}` : ''}`;
}

/** The job's stored print settings as text, or '' when they do not parse. */
export function jobOptionsText(job: Job) {
  try {
    return describeOptions(JSON.parse(job.options || '{}'));
  } catch {
    return '';
  }
}
