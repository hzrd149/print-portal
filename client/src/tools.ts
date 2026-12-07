// Every print portal tool with its arguments and result, as listed in
// specs/cvm-print-portal.md, so callers pass a tool name and get its argument
// and result types from it, plus which reads each change makes stale. Pure.
import type { BlobRef } from '../../napplet/src/blob.js';
import type { PrintCapabilities, PrintOptions } from '../../napplet/src/print-options.js';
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
} from '../../napplet/src/protocol.js';

/** A login proof (kind 21316), as `login` takes it. */
export interface ProofEvent {
  id: string;
  pubkey: string;
  kind: number;
  created_at: number;
  tags: string[][];
  content: string;
  sig: string;
}

/** `printers_list`: the queues the caller may print to and what they take. */
export interface PrintersList {
  printers: string[];
  formats: Record<string, string[]>;
  options: Record<string, PrintCapabilities | null>;
  /** Largest blob document the server downloads; 0 = no downloads. Older servers omit it. */
  max_blob_bytes?: number;
  /** Unfinished uploads the caller may hold at once. Older servers omit it (assume 3). */
  max_pending_uploads?: number;
}

/** A job as the admin tools return it, with the CUPS job id. */
export type AdminJob = Job & { cups_id?: number | null };

type Empty = Record<string, never>;

export interface Tools {
  // Public
  auth_challenge: { args: Empty; result: { session: string; challenge: string; server: string } };
  login: { args: { proof: ProofEvent }; result: Account };
  logout: { args: Empty; result: Empty };
  // Printing (user)
  printers_list: { args: Empty; result: PrintersList };
  uploads_begin: {
    args: { id: string; size: number; digest: string; blob?: BlobRef };
    result: { positions: number[] };
  };
  uploads_put: { args: { id: string; pos: number; data: string }; result: Empty };
  jobs_submit: { args: { id: string; printer: string; options?: PrintOptions }; result: Job };
  jobs_list: { args: { offset?: number }; result: { jobs: Job[] } };
  jobs_get: { args: { id: string }; result: Job };
  jobs_cancel: { args: { id: string }; result: Job };
  jobs_stats: { args: { days?: number }; result: JobStats };
  // Job and printer administration (admin)
  admin_jobs_list: {
    args: { offset?: number; owner?: string; printer?: string; status?: string };
    result: { jobs: AdminJob[] };
  };
  admin_jobs_get: { args: { id: string }; result: AdminJob };
  admin_jobs_cancel: { args: { id: string }; result: AdminJob };
  admin_printers_list: { args: { offset?: number }; result: { printers: PrinterStats[]; users: PrinterAccess[] } };
  admin_stats: { args: { days?: number }; result: AdminStats };
  admin_audit_list: {
    args: { offset?: number; actor?: string; target?: string; action?: string };
    result: { entries: AuditEntry[] };
  };
  admin_printers_grant: { args: { printer: string; pubkey: string; granted: boolean }; result: Empty };
  // Account administration (owner)
  admin_users_list: {
    args: { offset?: number; kind?: AccountKind };
    /** `counts` is missing from servers before 0.3.1. */
    result: { queues: string[]; users: Account[]; counts?: AccountCounts };
  };
  admin_users_get: { args: { pubkey: string }; result: { account: Account; usage: { jobs_today: number } } };
  admin_users_add: {
    args: { pubkey: string; printers: string[]; daily_jobs: number; enabled: boolean };
    result: Empty;
  };
  admin_users_update: {
    args: { pubkey: string; printers?: string[]; previous_printers?: string; daily_jobs?: number; enabled?: boolean };
    result: Empty;
  };
  admin_users_set_role: { args: { pubkey: string; admin: boolean }; result: Empty };
  /** A one-off guest account for a key the client generated; at least one of `expires` and `max_jobs`. */
  admin_invites_create: {
    args: { pubkey: string; printers: string[]; daily_jobs?: number; expires?: number; max_jobs?: number };
    result: { account: Account };
  };
  admin_users_remove: { args: { pubkey: string }; result: Empty };
}

export type ToolName = keyof Tools;
export type ToolArgs<N extends ToolName> = Tools[N]['args'];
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
