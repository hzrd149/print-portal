/** A ContextVM server: its pubkey (hex) and the relays it listens on. */
export interface ServerRef {
  pubkey: string;
  relays?: string[];
}

export const PROOF_KIND = 21316;
export const CHUNK_BYTES = 12 * 1024;
export const MAX_BYTES = 2 * 1024 * 1024;
export const TERMINAL_JOB_STATUSES = ['completed', 'cancelled', 'failed', 'rejected'];

export interface Account {
  pubkey: string;
  admin: number;
  owner: number;
  enabled: number;
  printers: string;
  daily_jobs: number;
  /** 1 for a one-off invite (guest) account. Servers from before invites omit the invite fields. */
  invite?: number;
  /** When the invite stops working, Unix milliseconds; null without an expiry. */
  expires?: number | null;
  /** Jobs the invite may print over its whole life (rejected ones do not count); null without a cap. */
  max_jobs?: number | null;
  /** `max_jobs` minus the jobs used so far, never below 0; null without a cap. */
  jobs_left?: number | null;
}

/** Which accounts `admin_users_list` returns: permanent members or invite guests. */
export type AccountKind = 'members' | 'guests';

/** Account totals `admin_users_list` reports. A guest is active while it can still sign in and print. */
export interface AccountCounts {
  members: number;
  guests: number;
  active_guests: number;
}

/** The furthest ahead an invite may expire, in days, and the largest job cap it may carry. */
export const MAX_INVITE_DAYS = 90;
export const MAX_INVITE_JOBS = 100;

/** An invite's limits as `jobs_stats` reports them to the guest. */
export type InviteLimits = Required<Pick<Account, 'expires' | 'max_jobs' | 'jobs_left'>>;

/** A queue in the admin printers view, with its unfinished and today's job counts. */
export interface PrinterStats {
  name: string;
  active: number;
  today: number;
}

/** An account as the admin printers view sees it (no quota). */
export type PrinterAccess = Pick<Account, 'pubkey' | 'admin' | 'owner' | 'enabled' | 'printers' | 'invite'>;

export interface Job {
  id: string;
  owner: string;
  printer: string;
  status: string;
  created: number;
  /** The job's checked `PrintOptions` as JSON; `{}` leaves every setting to the queue. */
  options: string;
  /** Why the job was rejected, failed, stopped, held or cancelled, or why its handoff is unconfirmed. */
  reason?: string | null;
}

/** Pending uploads per user when the operator sets no `MAX_PENDING_UPLOADS`, and the range allowed. */
export const DEFAULT_MAX_PENDING_UPLOADS = 3;
export const MAX_PENDING_UPLOADS_LIMIT = 50;
/** The longest window, in days, `jobs_stats` and `admin_stats` report. */
export const MAX_STATS_DAYS = 365;

/** One UTC day of jobs, excluding rejected ones. */
export interface DayStats {
  /** The UTC date, `YYYY-MM-DD`. */
  day: string;
  jobs: number;
  /** Copies over those jobs (a job without a `copies` option counts as one). */
  copies: number;
}

/** `jobs_stats`: the caller's usage. Totals cover the same window as `days`. */
export interface JobStats {
  /** Jobs since UTC midnight that count against the quota (all but rejected ones). */
  today: number;
  daily_jobs: number;
  remaining: number;
  /** One entry per UTC day, oldest first, ending today. */
  days: DayStats[];
  by_status: Record<string, number>;
  by_printer: Record<string, number>;
  /** The guest's invite limits; null for an ordinary account. Servers from before invites omit it. */
  invite?: InviteLimits | null;
}

/** `admin_stats`: the server overview. Window totals cover the same window as `days`. */
export interface AdminStats {
  printers: PrinterStats[];
  /** Non-terminal jobs on every queue, whenever they were created. */
  active: number;
  /** Jobs since UTC midnight on every queue, excluding rejected ones. */
  today: number;
  accounts: { total: number; enabled: number; admins: number };
  days: DayStats[];
  by_status: Record<string, number>;
  /** The 10 accounts with the most jobs in the window (excluding rejected ones), most first. */
  top_users: { pubkey: string; jobs: number }[];
}

/** One row of the admin audit log. */
export interface AuditEntry {
  /** Stable row id; larger is newer. */
  id: number;
  actor: string;
  /** `account`, `invite`, `grant`, `revoke`, `remove` or `cancel`. */
  action: string;
  /** The account's hex pubkey, or the job id for `cancel`. */
  target: string;
  /** `account`: JSON `{ before, change }`; `invite`: JSON of the invite's limits; `grant`/`revoke`: the queue; `cancel`: the resulting status; `remove`: ''. */
  detail: string;
  created: number;
}
