/**
 * Every print portal tool with its arguments and result, as listed in
 * `specs/cvm-print-portal.md`, so callers pass a tool name and get its argument
 * and result types from it, plus which reads each change makes stale. Pure.
 *
 * @example
 * ```ts
 * import type { ToolArgs, ToolResult } from "@print-portal/client/tools";
 *
 * type ListArgs = ToolArgs<"admin_jobs_list">;
 * type Stats = ToolResult<"jobs_stats">;
 * ```
 *
 * @module
 */
import type { BlobRef } from './blob.ts';
import type { PrintCapabilities, PrintOptions } from './print-options.ts';
import type {
  Account,
  AccountCounts,
  AccountKind,
  AdminStats,
  AuditEntry,
  Job,
  JobStats,
  PrinterAccess,
  PrinterStats,
} from './protocol.ts';

/** A login proof (kind 21316), as `login` takes it. */
export interface ProofEvent {
  /** The event id, hex. */
  id: string;
  /** The user's hex pubkey. */
  pubkey: string;
  /** `PROOF_KIND`. */
  kind: number;
  /** Unix seconds. */
  created_at: number;
  /** `p` (server), `session`, `challenge` and `alt` tags. */
  tags: string[][];
  /** Empty. */
  content: string;
  /** The Schnorr signature, hex. */
  sig: string;
}

/** `printers_list`: the queues the caller may print to and what they take. */
export interface PrintersList {
  /** The queues the caller may print to. */
  printers: string[];
  /** MIME types each queue accepts. */
  formats: Record<string, string[]>;
  /** Each queue's capabilities (null when CUPS did not report them). */
  options: Record<string, PrintCapabilities | null>;
  /** Largest blob document the server downloads; 0 = no downloads. Older servers omit it. */
  max_blob_bytes?: number;
  /** Unfinished uploads the caller may hold at once. Older servers omit it (assume 3). */
  max_pending_uploads?: number;
}

/** A job as the admin tools return it, with the CUPS job id. */
export type AdminJob = Job & { cups_id?: number | null };

/** A tool that takes no arguments or returns an empty object. */
export type Empty = Record<string, never>;

/** Each tool's arguments and result, keyed by tool name. `PrintClient.call` reads its types from here. */
export interface Tools {
  // Public
  /** (public) A nonce for this session, to sign into the login proof. */
  auth_challenge: { args: Empty; result: { session: string; challenge: string; server: string } };
  /** (public) Bind this session to the user with a signed proof, for one hour. */
  login: { args: { proof: ProofEvent }; result: Account };
  /** (public) Forget this session's sign in, legacy or CEP-75. */
  logout: { args: Empty; result: Empty };
  // Printing (user)
  /** (user) The caller's account: how a CEP-75 client, which never calls `login`, learns its roles. */
  auth_account: { args: Empty; result: Account };
  /** (user) The queues you may print to, their formats, capabilities and limits. */
  printers_list: { args: Empty; result: PrintersList };
  /** (user) Start or resume an upload; documents over 2 MiB pass `blob` instead of chunks. */
  uploads_begin: {
    args: { id: string; size: number; digest: string; blob?: BlobRef };
    result: { positions: number[] };
  };
  /** (user) Store one base64 chunk at a multiple of `CHUNK_BYTES`. */
  uploads_put: { args: { id: string; pos: number; data: string }; result: Empty };
  /** (user) Print an uploaded document. Idempotent: a retry with the same id returns the existing job. */
  jobs_submit: { args: { id: string; printer: string; options?: PrintOptions }; result: Job };
  /** (user) Your jobs, newest first, 50 per page. */
  jobs_list: { args: { offset?: number }; result: { jobs: Job[] } };
  /** (user) One of your jobs, its status refreshed from CUPS. */
  jobs_get: { args: { id: string }; result: Job };
  /** (user) Cancel one of your jobs. */
  jobs_cancel: { args: { id: string }; result: Job };
  /** (user) Your quota and usage over up to `MAX_STATS_DAYS` days. */
  jobs_stats: { args: { days?: number }; result: JobStats };
  // Job and printer administration (admin)
  /** (admin) Every job, filtered and paged. */
  admin_jobs_list: {
    args: { offset?: number; owner?: string; printer?: string; status?: string };
    result: { jobs: AdminJob[] };
  };
  /** (admin) Any job, with its CUPS id. */
  admin_jobs_get: { args: { id: string }; result: AdminJob };
  /** (admin) Cancel any job. */
  admin_jobs_cancel: { args: { id: string }; result: AdminJob };
  /** (admin) Queue stats and a page of accounts with their grants. */
  admin_printers_list: { args: { offset?: number }; result: { printers: PrinterStats[]; users: PrinterAccess[] } };
  /** (admin) The server overview. */
  admin_stats: { args: { days?: number }; result: AdminStats };
  /** (admin) The audit log, 50 rows per page, newest first. */
  admin_audit_list: {
    args: { offset?: number; actor?: string; target?: string; action?: string };
    result: { entries: AuditEntry[] };
  };
  /** (admin) Grant or revoke one queue for one account. */
  admin_printers_grant: { args: { printer: string; pubkey: string; granted: boolean }; result: Empty };
  // Account administration (owner)
  /** (owner) Accounts, members or guests, paged. */
  admin_users_list: {
    args: { offset?: number; kind?: AccountKind };
    /** `counts` is missing from servers before 0.3.1. */
    result: { queues: string[]; users: Account[]; counts?: AccountCounts };
  };
  /** (owner) One account and its usage today. */
  admin_users_get: { args: { pubkey: string }; result: { account: Account; usage: { jobs_today: number } } };
  /** (owner) Add an account. */
  admin_users_add: {
    args: { pubkey: string; printers: string[]; daily_jobs: number; enabled: boolean };
    result: Empty;
  };
  /** (owner) Change an account's printers, quota or enabled flag. */
  admin_users_update: {
    args: { pubkey: string; printers?: string[]; previous_printers?: string; daily_jobs?: number; enabled?: boolean };
    result: Empty;
  };
  /** (owner) Make an account an admin, or not. */
  admin_users_set_role: { args: { pubkey: string; admin: boolean }; result: Empty };
  /** A one-off guest account for a key the client generated; at least one of `expires` and `max_jobs`. */
  admin_invites_create: {
    args: { pubkey: string; printers: string[]; daily_jobs?: number; expires?: number; max_jobs?: number };
    result: { account: Account };
  };
  /** (owner) Remove an account. */
  admin_users_remove: { args: { pubkey: string }; result: Empty };
}

/** A print portal tool name. */
export type ToolName = keyof Tools;
/** The arguments of tool `N`. */
export type ToolArgs<N extends ToolName> = Tools[N]['args'];
/** The result of tool `N`. */
export type ToolResult<N extends ToolName> = Tools[N]['result'];

const ACCOUNT_VIEWS = [
  'admin_users_list',
  'admin_users_get',
  'admin_printers_list',
  'admin_stats',
  'admin_audit_list',
] as const satisfies readonly ToolName[];

/**
 * The read tools whose cached results a change can make stale. A client
 * refetches them once the change settles (also after an error: a timed-out
 * call may still have landed).
 */
export const INVALIDATES: Partial<Record<ToolName, readonly ToolName[]>> = {
  jobs_submit: ['jobs_list', 'jobs_stats'],
  jobs_cancel: ['jobs_list', 'jobs_get', 'jobs_stats'],
  admin_jobs_cancel: ['admin_jobs_list', 'admin_jobs_get', 'admin_stats', 'admin_audit_list', 'jobs_list', 'jobs_get'],
  // Your own grants change your printers_list.
  admin_printers_grant: [
    'admin_printers_list',
    'admin_users_list',
    'admin_users_get',
    'admin_audit_list',
    'printers_list',
  ],
  admin_users_add: ACCOUNT_VIEWS,
  admin_users_update: [...ACCOUNT_VIEWS, 'printers_list'],
  admin_users_set_role: ACCOUNT_VIEWS,
  admin_invites_create: ACCOUNT_VIEWS,
  admin_users_remove: ACCOUNT_VIEWS,
};
