// Small, pure helpers for showing print jobs, shared with the napplet.
import type { Job } from '@print-portal/client/protocol';
import { describeOptions, optionRows, type PrintOptions } from '@print-portal/client/print-options';

/** A one-line status for a job, with its reason when there is one. */
export function jobMessage(job: Job) {
  if (job.status === 'unknown') return 'Sent, but the printer did not confirm it';
  return `Job ${job.status}${job.reason ? `: ${job.reason}` : ''}`;
}

/** The job's stored print settings, or {} when they do not parse as an object. */
export function jobOptions(job: Pick<Job, 'options'>): PrintOptions {
  try {
    const parsed: unknown = JSON.parse(job.options || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as PrintOptions) : {};
  } catch {
    return {};
  }
}

/** The job's stored print settings as text, or '' for queue defaults or unreadable JSON. */
export const jobOptionsText = (job: Pick<Job, 'options'>) => describeOptions(jobOptions(job));

/** The job's stored print settings as label and value rows; [] for queue defaults or unreadable JSON. */
export const jobOptionRows = (job: Pick<Job, 'options'>) => optionRows(jobOptions(job));
