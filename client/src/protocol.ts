/**
 * The print portal's wire types and limits, as `specs/cvm-print-portal.md`
 * defines them: accounts, jobs, stats and audit rows. Pure; shared with the
 * server.
 *
 * @example
 * ```ts
 * import { MAX_BYTES, TERMINAL_JOB_STATUSES } from "@print-portal/client/protocol";
 * ```
 *
 * @module
 */

/** A ContextVM server: its pubkey (hex) and the relays it listens on. */
export interface ServerRef {
  /** Hex pubkey. */
  pubkey: string;
  /** Relay URLs; the default relays when absent. */
  relays?: string[];
}

/** The event kind of the login proof. */
export const PROOF_KIND = 21316;
/** The event kind of a CEP-75 authorization (ContextVM transport key authorization), the same for every CVM server. */
export const AUTHORIZATION_KIND = 27519;
/** Bytes per `uploads_put` chunk (12 KiB); every chunk but the last is this long. */
export const CHUNK_BYTES = 12 * 1024;
/** The largest document sent in chunks (2 MiB); larger ones travel as an encrypted blob. */
export const MAX_BYTES = 2 * 1024 * 1024;
/** Job statuses that never change again. */
export const TERMINAL_JOB_STATUSES: string[] = ['completed', 'cancelled', 'failed', 'rejected'];

/** A user account, as `login` and the admin tools return it. Flags are 0 or 1. */
export interface Account {
  /** The user's hex pubkey. */
  pubkey: string;
  /** 1 for an admin. */
  admin: number;
  /** 1 for the owner (set by the operator, never stored). */
  owner: number;
  /** 1 when the account may sign in. */
  enabled: number;
  /** The granted queues, comma-separated. */
  printers: string;
  /** Jobs allowed per UTC day. */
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
  /** Permanent accounts. */
  members: number;
  /** Invite accounts. */
  guests: number;
  /** Invites that can still sign in and print. */
  active_guests: number;
}

/** The furthest ahead an invite may expire, in days, and the largest job cap it may carry. */
export const MAX_INVITE_DAYS = 90;
/** The largest lifetime job cap an invite may carry. */
export const MAX_INVITE_JOBS = 100;

/** An invite's limits as `jobs_stats` reports them to the guest. */
export type InviteLimits = Required<Pick<Account, 'expires' | 'max_jobs' | 'jobs_left'>>;

/** A queue in the admin printers view, with its unfinished and today's job counts. */
export interface PrinterStats {
  /** The queue name. */
  name: string;
  /** Non-terminal jobs. */
  active: number;
  /** Jobs since UTC midnight, excluding rejected ones. */
  today: number;
}

/** An account as the admin printers view sees it (no quota). */
export type PrinterAccess = Pick<Account, 'pubkey' | 'admin' | 'owner' | 'enabled' | 'printers' | 'invite'>;

/** A print job. `status` is `unknown`, `accepted`, `queued`, `held`, `printing`, `stopped`, `cancellation requested` or a terminal status (see `TERMINAL_JOB_STATUSES`). */
export interface Job {
  /** The upload id the client chose (a UUID), also the CUPS job title. */
  id: string;
  /** The owner's hex pubkey. */
  owner: string;
  /** The CUPS queue. */
  printer: string;
  /** `unknown` means the job may or may not print: poll it, never resubmit it under a new id. */
  status: string;
  /** When the job was submitted, Unix milliseconds. */
  created: number;
  /** The job's checked `PrintOptions` as JSON; `{}` leaves every setting to the queue. */
  options: string;
  /** Why the job was rejected, failed, stopped, held or cancelled, or why its handoff is unconfirmed. */
  reason?: string | null;
}

/** Pending uploads per user when the operator sets no `MAX_PENDING_UPLOADS`, and the range allowed. */
export const DEFAULT_MAX_PENDING_UPLOADS = 3;
/** The most pending uploads per user an operator may allow. */
export const MAX_PENDING_UPLOADS_LIMIT = 50;
/** The longest window, in days, `jobs_stats` and `admin_stats` report. */
export const MAX_STATS_DAYS = 365;

/** One UTC day of jobs, excluding rejected ones. */
export interface DayStats {
  /** The UTC date, `YYYY-MM-DD`. */
  day: string;
  /** Jobs that day. */
  jobs: number;
  /** Copies over those jobs (a job without a `copies` option counts as one). */
  copies: number;
}

/** `jobs_stats`: the caller's usage. Totals cover the same window as `days`. */
export interface JobStats {
  /** Jobs since UTC midnight that count against the quota (all but rejected ones). */
  today: number;
  /** The caller's daily quota. */
  daily_jobs: number;
  /** Jobs left today. */
  remaining: number;
  /** One entry per UTC day, oldest first, ending today. */
  days: DayStats[];
  /** Jobs in the window by status (rejected ones included). */
  by_status: Record<string, number>;
  /** Jobs in the window by queue (excluding rejected ones). */
  by_printer: Record<string, number>;
  /** The guest's invite limits; null for an ordinary account. Servers from before invites omit it. */
  invite?: InviteLimits | null;
}

/** `admin_stats`: the server overview. Window totals cover the same window as `days`. */
export interface AdminStats {
  /** Per-queue counts. */
  printers: PrinterStats[];
  /** Non-terminal jobs on every queue, whenever they were created. */
  active: number;
  /** Jobs since UTC midnight on every queue, excluding rejected ones. */
  today: number;
  /** Account counts. */
  accounts: { total: number; enabled: number; admins: number };
  /** One entry per UTC day, oldest first, ending today. */
  days: DayStats[];
  /** Jobs in the window by status (rejected ones included). */
  by_status: Record<string, number>;
  /** The 10 accounts with the most jobs in the window (excluding rejected ones), most first. */
  top_users: { pubkey: string; jobs: number }[];
}

/** One row of the admin audit log. */
export interface AuditEntry {
  /** Stable row id; larger is newer. */
  id: number;
  /** The hex pubkey of the admin who acted. */
  actor: string;
  /** `account`, `invite`, `grant`, `revoke`, `remove` or `cancel`. */
  action: string;
  /** The account's hex pubkey, or the job id for `cancel`. */
  target: string;
  /** `account`: JSON `{ before, change }`; `invite`: JSON of the invite's limits; `grant`/`revoke`: the queue; `cancel`: the resulting status; `remove`: ''. */
  detail: string;
  /** Unix milliseconds. */
  created: number;
}
