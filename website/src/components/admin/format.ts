// Small, pure helpers for the admin pages: job statuses, ids, times and grants.
import type { BadgeProps } from './badge-variant';

export type StatusTone = NonNullable<BadgeProps['variant']>;

export interface StatusInfo {
  label: string;
  tone: StatusTone;
  /** Still changing: queued, printing and so on. */
  active: boolean;
}

const STATUS: Record<string, StatusInfo> = {
  unknown: { label: 'Unconfirmed', tone: 'warning', active: true },
  accepted: { label: 'Accepted', tone: 'info', active: true },
  queued: { label: 'Queued', tone: 'info', active: true },
  held: { label: 'Held', tone: 'warning', active: true },
  printing: { label: 'Printing', tone: 'info', active: true },
  stopped: { label: 'Stopped', tone: 'warning', active: true },
  'cancellation requested': { label: 'Cancelling', tone: 'secondary', active: true },
  completed: { label: 'Printed', tone: 'success', active: false },
  cancelled: { label: 'Cancelled', tone: 'secondary', active: false },
  failed: { label: 'Failed', tone: 'destructive', active: false },
  rejected: { label: 'Rejected', tone: 'destructive', active: false },
};

/** Every status the server reports, in the order a job moves through them. */
export const JOB_STATUSES = Object.keys(STATUS);

/** A friendly label and badge tone for a job status; unknown values pass through. */
export function statusInfo(status: string): StatusInfo {
  return STATUS[status] ?? { label: status, tone: 'outline', active: false };
}

/** The first 8 characters of a job id, the way people quote it. */
export const shortId = (id: string) => id.slice(0, 8);

/** "3 minutes ago", "yesterday", "in 2 hours". */
export function timeAgo(ms: number, now = Date.now()): string {
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const seconds = Math.round((ms - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return 'just now';
  if (abs < 60 * 45) return rtf.format(Math.round(seconds / 60), 'minute');
  if (abs < 3600 * 22) return rtf.format(Math.round(seconds / 3600), 'hour');
  if (abs < 86400 * 26) return rtf.format(Math.round(seconds / 86400), 'day');
  if (abs < 86400 * 320) return rtf.format(Math.round(seconds / (86400 * 30)), 'month');
  return rtf.format(Math.round(seconds / (86400 * 365)), 'year');
}

/** A full local date and time for tooltips. */
export const fullTime = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The queues in a comma-separated grant string. */
export const grantsOf = (printers: string | undefined) => (printers ?? '').split(',').filter(Boolean);

/** "a, b and c". */
export function listText(items: readonly string[]) {
  if (items.length < 2) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

/** "1 job", "3 jobs". */
export const plural = (n: number, word: string, many = `${word}s`) => `${n.toLocaleString()} ${n === 1 ? word : many}`;

export type StepState = 'done' | 'current' | 'todo' | 'bad';

export interface TimelineStep {
  label: string;
  state: StepState;
  /** Unix milliseconds, when known. */
  at?: number;
}

const LAST_STEP: Record<string, string> = {
  completed: 'Printed',
  cancelled: 'Cancelled',
  failed: 'Failed',
  rejected: 'Rejected',
  'cancellation requested': 'Cancelling',
};

/**
 * The steps a job has been through. The server keeps only the creation time
 * and the current status, so later steps carry no time.
 */
export function jobTimeline(job: { status: string; created: number; cups_id?: number | null }): TimelineStep[] {
  const s = job.status;
  const sent: TimelineStep =
    s === 'unknown'
      ? { label: 'Handoff unconfirmed', state: 'current' }
      : s === 'rejected'
        ? { label: 'Not accepted by the printer', state: 'bad' }
        : { label: 'Sent to the printer', state: 'done' };
  let printing: TimelineStep = { label: 'Printing', state: 'todo' };
  if (s === 'printing') printing = { label: 'Printing', state: 'current' };
  else if (s === 'held') printing = { label: 'Held', state: 'current' };
  else if (s === 'stopped') printing = { label: 'Stopped', state: 'current' };
  else if (s === 'completed') printing = { label: 'Printing', state: 'done' };
  const ended = !statusInfo(s).active;
  const last: TimelineStep = {
    label: LAST_STEP[s] ?? 'Done',
    state: s === 'completed' ? 'done' : ended ? 'bad' : s === 'cancellation requested' ? 'current' : 'todo',
  };
  return [{ label: 'Submitted', state: 'done', at: job.created }, sent, printing, last];
}
