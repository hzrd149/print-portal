// Pure helpers for the jobs views: status groups and labels, merging jobs from
// several servers with the local library's names, filters kept in the URL, and
// the status timeline. No React here, so the tests and the watcher share them.
import { isTerminal } from '@print-portal/client/jobs';
import { jobOptionRows, jobOptionsText } from './job-text';
import type { JobRecord } from '@/lib/library';
import { TERMINAL_JOB_STATUSES, type Job } from '@print-portal/client/protocol';

export { isTerminal, jobOptionRows, jobOptionsText };

/** How the jobs list groups statuses in its filter. */
export type StatusGroup = 'active' | 'done' | 'failed' | 'cancelled';

export const STATUS_GROUPS: { value: StatusGroup; label: string }[] = [
  { value: 'active', label: 'In progress' },
  { value: 'done', label: 'Printed' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
];

export function statusGroup(status: string): StatusGroup {
  if (status === 'completed') return 'done';
  if (status === 'failed' || status === 'rejected') return 'failed';
  if (status === 'cancelled') return 'cancelled';
  return 'active';
}

export type StatusTone = 'success' | 'warning' | 'info' | 'destructive' | 'secondary';

export interface StatusInfo {
  label: string;
  tone: StatusTone;
  /** Still changing (not terminal): queued, printing, cancelling and so on. */
  active: boolean;
}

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

/** A bar or dot color for each status tone, for charts and breakdowns. */
export const TONE_BAR: Record<StatusTone, string> = {
  success: 'bg-success',
  info: 'bg-cyan',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
  secondary: 'bg-muted-foreground/50',
};

/** Every status the server reports, in the order a job moves through them. */
export const JOB_STATUSES = Object.keys(STATUS);

/** A friendly label and badge tone for a job status (statuses this app does not know pass through, as not active). */
export function statusInfo(status: string): StatusInfo {
  const known = STATUS[status];
  if (!known) return { label: status.charAt(0).toUpperCase() + status.slice(1), tone: 'secondary', active: false };
  return { ...known, active: !TERMINAL_JOB_STATUSES.includes(status) };
}

/** Whether a job can still be cancelled by its owner. */
export const canCancel = (job: Job) => !isTerminal(job) && job.status !== 'cancellation requested';

/** `<server>:<job id>`, used in `?job=` and `?reprint=` links. */
export const jobRef = (server: string, id: string) => `${server}:${id}`;

export function parseJobRef(ref: string | null): { server: string; id: string } | undefined {
  const m = ref?.match(/^([0-9a-f]{64}):(.+)$/i);
  return m ? { server: m[1].toLowerCase(), id: m[2] } : undefined;
}

/** A job joined with what this browser knows about it. */
export interface JobRow {
  /** `jobRef(server, job.id)`. */
  key: string;
  server: string;
  serverName: string;
  job: Job;
  /** The library record (filename, size, format, kept file), when this browser sent it. */
  record?: JobRecord;
  /** The filename, or "Job abcd1234" when this browser does not know it. */
  name: string;
  /** Print settings as one line ('' for queue defaults). */
  optionsText: string;
}

/** The first 8 characters of a job id, the way people quote it. */
export const shortJobId = (id: string) => id.replace(/-/g, '').slice(0, 8);

/** "Job abcd1234", for a job whose filename this browser does not know. */
export const fallbackName = (id: string) => `Job ${shortJobId(id)}`;

export interface ServerJobs {
  server: string;
  serverName: string;
  jobs: Job[];
}

/**
 * Merge job lists from several servers (and several pages of each) into one
 * list, newest first, without duplicates, named from the library's records.
 */
export function mergeJobs(lists: ServerJobs[], records: JobRecord[] = []): JobRow[] {
  const byKey = new Map(records.map((r) => [jobRef(r.server, r.job), r]));
  const rows = new Map<string, JobRow>();
  for (const { server, serverName, jobs } of lists) {
    for (const job of jobs) {
      const key = jobRef(server, job.id);
      const record = byKey.get(key);
      rows.set(key, {
        key,
        server,
        serverName,
        job,
        record,
        name: record?.name || fallbackName(job.id),
        optionsText: jobOptionsText(job),
      });
    }
  }
  return [...rows.values()].sort((a, b) => b.job.created - a.job.created || a.key.localeCompare(b.key));
}

/** The jobs list filters, as kept in the URL's search params. */
export interface JobFilters {
  q: string;
  status?: StatusGroup;
  printer?: string;
  server?: string;
  /** `YYYY-MM-DD`, local dates, inclusive. */
  from?: string;
  to?: string;
}

const FILTER_KEYS = ['q', 'status', 'printer', 'server', 'from', 'to'] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function readFilters(params: URLSearchParams): JobFilters {
  const status = params.get('status');
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  return {
    q: params.get('q') ?? '',
    status: STATUS_GROUPS.some((g) => g.value === status) ? (status as StatusGroup) : undefined,
    printer: params.get('printer') || undefined,
    server: params.get('server') || undefined,
    from: DATE.test(from) ? from : undefined,
    to: DATE.test(to) ? to : undefined,
  };
}

/** Write `change` into a copy of `params`, dropping empty values and keeping unrelated ones (like `job`). */
export function writeFilters(params: URLSearchParams, change: Partial<JobFilters>): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const k of FILTER_KEYS) {
    if (!(k in change)) continue;
    const v = change[k];
    if (v) next.set(k, v);
    else next.delete(k);
  }
  return next;
}

export const hasFilters = (f: JobFilters) => !!(f.q.trim() || f.status || f.printer || f.server || f.from || f.to);

/** Local midnight of a `YYYY-MM-DD` date, in Unix milliseconds. */
function localDay(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

export function filterJobs(rows: JobRow[], f: JobFilters): JobRow[] {
  const q = f.q.trim().toLowerCase();
  const from = f.from ? localDay(f.from) : -Infinity;
  const to = f.to ? localDay(f.to) + 24 * 3600_000 : Infinity;
  return rows.filter(
    (r) =>
      (!q ||
        r.name.toLowerCase().includes(q) ||
        r.job.printer.toLowerCase().includes(q) ||
        r.job.id.toLowerCase().includes(q)) &&
      (!f.status || statusGroup(r.job.status) === f.status) &&
      (!f.printer || r.job.printer === f.printer) &&
      (!f.server || r.server === f.server) &&
      r.job.created >= from &&
      r.job.created < to,
  );
}

export type StepState = 'done' | 'current' | 'upcoming' | 'skipped' | 'error';

export interface TimelineStep {
  id: 'uploaded' | 'queued' | 'printing' | 'finished';
  label: string;
  state: StepState;
  /** A short line under the step. */
  note?: string;
  /** When the step happened, if known (only the upload time is). */
  at?: number;
}

/**
 * The job's progress as four steps: uploaded → queued → printing → finished
 * (printed, failed or cancelled). The server keeps only the current status and
 * the creation time, so earlier steps are inferred from the status.
 */
export function jobTimeline(job: Pick<Job, 'status' | 'created'>): TimelineStep[] {
  const uploaded: TimelineStep = { id: 'uploaded', label: 'Uploaded', state: 'done', at: job.created };
  const queued: TimelineStep = { id: 'queued', label: 'Queued', state: 'upcoming' };
  const printing: TimelineStep = { id: 'printing', label: 'Printing', state: 'upcoming' };
  const finished: TimelineStep = { id: 'finished', label: 'Printed', state: 'upcoming' };
  switch (job.status) {
    case 'unknown':
      queued.state = 'current';
      queued.note = 'Waiting for the printer to confirm';
      break;
    case 'accepted':
    case 'queued':
      queued.state = 'current';
      queued.note = 'Waiting for its turn';
      break;
    case 'held':
      queued.state = 'current';
      queued.note = 'Held by the printer';
      break;
    case 'printing':
      queued.state = 'done';
      printing.state = 'current';
      break;
    case 'stopped':
      queued.state = 'done';
      printing.state = 'current';
      printing.note = 'The printer stopped';
      break;
    case 'cancellation requested':
      queued.state = 'done';
      printing.state = 'skipped';
      finished.label = 'Cancelling';
      finished.state = 'current';
      break;
    case 'completed':
      queued.state = printing.state = finished.state = 'done';
      break;
    case 'cancelled':
      queued.state = 'done';
      printing.state = 'skipped';
      finished.label = 'Cancelled';
      finished.state = 'skipped';
      break;
    case 'failed':
      queued.state = 'done';
      printing.state = 'skipped';
      finished.label = 'Failed';
      finished.state = 'error';
      break;
    case 'rejected':
      queued.state = 'error';
      queued.note = 'The printer refused it';
      printing.state = 'skipped';
      finished.label = 'Rejected';
      finished.state = 'error';
      break;
    default:
      queued.state = 'current';
  }
  return [uploaded, queued, printing, finished];
}

const TERMINAL = new Set(TERMINAL_JOB_STATUSES);

/** What the watcher reports when a job stops changing. */
export interface JobFinished {
  server: string;
  job: Job;
}

/**
 * Remembers each job's last seen status and reports a job once, the first time
 * it is seen terminal after having been seen not terminal. Jobs first seen
 * already terminal are never reported.
 */
export class JobTracker {
  private seen = new Map<string, string>();

  observe(server: string, job: Job): JobFinished | undefined {
    const key = jobRef(server, job.id);
    const before = this.seen.get(key);
    this.seen.set(key, job.status);
    if (before === undefined || before === job.status) return undefined;
    if (!TERMINAL.has(before) && TERMINAL.has(job.status)) return { server, job };
    return undefined;
  }

  /** Keys of jobs last seen not terminal. */
  active(): string[] {
    return [...this.seen].filter(([, s]) => !TERMINAL.has(s)).map(([k]) => k);
  }

  clear() {
    this.seen.clear();
  }
}

/** The toast or notification text for a finished job. */
export function finishedMessage(name: string, job: Job): { title: string; body: string; tone: StatusTone } {
  const { tone } = statusInfo(job.status);
  const reason = job.reason ? job.reason : '';
  switch (job.status) {
    case 'completed':
      return { title: `${name} printed`, body: `Your job on ${job.printer} is done.`, tone };
    case 'cancelled':
      return { title: `${name} was cancelled`, body: reason || `It was cancelled on ${job.printer}.`, tone };
    case 'rejected':
      return { title: `${name} was rejected`, body: reason || `${job.printer} refused the job.`, tone };
    default:
      return { title: `${name} failed`, body: reason || `Something went wrong on ${job.printer}.`, tone };
  }
}

/** A compact local time: "Today, 14:05", "Dec 3, 14:05" this year, else "Dec 3, 2025". */
export function formatWhen(ms: number, now = Date.now()) {
  const d = new Date(ms);
  const today = new Date(now);
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `Today, ${time}`;
  const yesterday = new Date(now - 24 * 3600_000);
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`;
  if (d.getFullYear() === today.getFullYear())
    return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${time}`;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
