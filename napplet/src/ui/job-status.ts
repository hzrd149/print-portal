/*
 * Job statuses as the web app shows them: a friendly label and a badge tone,
 * matching STATUS in website/src/components/jobs/job-model.ts.
 */

export type StatusTone = 'success' | 'warning' | 'info' | 'destructive' | 'secondary';

const STATUS: Record<string, { label: string; tone: StatusTone }> = {
  unknown: { label: 'Unconfirmed', tone: 'warning' },
  accepted: { label: 'Sent to printer', tone: 'info' },
  queued: { label: 'Queued', tone: 'info' },
  held: { label: 'Held', tone: 'warning' },
  printing: { label: 'Printing', tone: 'info' },
  stopped: { label: 'Stopped', tone: 'warning' },
  'cancellation requested': { label: 'Cancelling', tone: 'warning' },
  completed: { label: 'Printed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'secondary' },
  failed: { label: 'Failed', tone: 'destructive' },
  rejected: { label: 'Rejected', tone: 'destructive' },
};

/** A status's label and tone; statuses this napplet does not know pass through capitalized. */
export function statusInfo(status: string): { label: string; tone: StatusTone } {
  return STATUS[status] ?? { label: status.charAt(0).toUpperCase() + status.slice(1), tone: 'secondary' };
}
