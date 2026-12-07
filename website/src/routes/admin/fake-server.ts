// A small in-memory print server for the admin page tests. It answers the
// admin tools with the same shapes and the same refusals as server/src (the
// real server needs bun:sqlite, which Vitest under Node cannot load).
import type { Link } from '@print-portal/client/cvm';
import type { Connector } from '@/lib/connections';
import type { Account, AuditEntry, Job } from '../../../../napplet/src/protocol';

export interface FakeServerOptions {
  queues: string[];
  accounts: Account[];
  /** The signed-in user. */
  me: string;
  jobs?: Job[];
  audit?: AuditEntry[];
}

type Handler = (args: Record<string, unknown>) => unknown;

export class FakeServer {
  readonly pubkey = 'c'.repeat(64);
  readonly session = 'd'.repeat(64);
  queues: string[];
  accounts: Account[];
  me: string;
  jobs: Job[];
  audit: AuditEntry[];
  /** Every tool call, in order. */
  calls: { name: string; args: Record<string, unknown> }[] = [];
  /** Make the next call to a tool fail with this message. */
  failNext = new Map<string, string>();
  /** Calls to these tools wait until `release()`. */
  private gates = new Map<string, Promise<void>>();
  private openGates = new Map<string, () => void>();

  constructor(options: FakeServerOptions) {
    this.queues = options.queues;
    this.accounts = options.accounts.map((a) => ({ ...a }));
    this.me = options.me;
    this.jobs = options.jobs ?? [];
    this.audit = options.audit ?? [];
  }

  /** Hold every call to `tool` until `release(tool)`. */
  hold(tool: string) {
    this.gates.set(tool, new Promise((resolve) => this.openGates.set(tool, resolve)));
  }

  release(tool: string) {
    this.openGates.get(tool)?.();
    this.gates.delete(tool);
  }

  private account(pubkey: unknown) {
    const found = this.accounts.find((a) => a.pubkey === pubkey);
    if (!found) throw Error('Unknown account');
    return found;
  }

  private get caller() {
    return this.account(this.me);
  }

  private requireOwner() {
    if (!this.caller.owner) throw Error('Server owner required');
  }

  private handlers: Record<string, Handler> = {
    auth_challenge: () => ({ session: this.session, challenge: 'x'.repeat(32), server: this.pubkey }),
    login: () => this.caller,
    printers_list: () => {
      const mine = this.caller.printers.split(',').filter(Boolean);
      return {
        printers: mine,
        formats: Object.fromEntries(mine.map((q) => [q, ['application/pdf']])),
        options: Object.fromEntries(mine.map((q) => [q, null])),
        max_blob_bytes: 0,
        max_pending_uploads: 3,
      };
    },
    admin_printers_list: ({ offset = 0 }) => ({
      printers: this.queues.map((name) => ({ name, active: 0, today: 0 })),
      users: this.accounts
        .slice(Number(offset), Number(offset) + 50)
        .map(({ pubkey, admin, owner, enabled, printers }) => ({ pubkey, admin, owner, enabled, printers })),
    }),
    admin_printers_grant: ({ printer, pubkey, granted }) => {
      if (!this.queues.includes(String(printer))) throw Error('Unknown queue');
      const target = this.account(pubkey);
      if (target.owner && !this.caller.owner) throw Error("Only the server owner can change the owner's printers");
      const held = new Set(target.printers.split(',').filter(Boolean));
      if (granted) held.add(String(printer));
      else held.delete(String(printer));
      target.printers = this.queues.filter((q) => held.has(q)).join(',');
      return {};
    },
    admin_users_list: ({ offset = 0, kind }) => {
      this.requireOwner();
      const now = Date.now();
      const active = (a: Account) =>
        !!a.enabled && (a.expires == null || a.expires > now) && (a.jobs_left == null || a.jobs_left > 0);
      const guests = this.accounts.filter((a) => a.invite);
      const shown =
        kind === 'guests' ? guests : kind === 'members' ? this.accounts.filter((a) => !a.invite) : this.accounts;
      return {
        queues: this.queues,
        users: shown.slice(Number(offset), Number(offset) + 50),
        counts: {
          members: this.accounts.length - guests.length,
          guests: guests.length,
          active_guests: guests.filter(active).length,
        },
      };
    },
    admin_users_get: ({ pubkey }) => {
      this.requireOwner();
      return { account: this.account(pubkey), usage: { jobs_today: 0 } };
    },
    admin_users_add: ({ pubkey, printers, daily_jobs, enabled }) => {
      this.requireOwner();
      if (this.accounts.some((a) => a.pubkey === pubkey)) throw Error('UNIQUE constraint failed: users.pubkey');
      this.accounts.push({
        pubkey: String(pubkey),
        admin: 0,
        owner: 0,
        enabled: enabled ? 1 : 0,
        printers: (printers as string[]).join(','),
        daily_jobs: Number(daily_jobs),
      });
      return {};
    },
    admin_invites_create: ({ pubkey, printers, daily_jobs = 10, expires, max_jobs }) => {
      this.requireOwner();
      if (expires === undefined && max_jobs === undefined)
        throw Error('An invite needs an expiry, a job limit or both');
      if (this.accounts.some((a) => a.pubkey === pubkey)) throw Error('Account already exists');
      const account: Account = {
        pubkey: String(pubkey),
        admin: 0,
        owner: 0,
        enabled: 1,
        printers: (printers as string[]).join(','),
        daily_jobs: Number(daily_jobs),
        invite: 1,
        expires: expires === undefined ? null : Number(expires),
        max_jobs: max_jobs === undefined ? null : Number(max_jobs),
        jobs_left: max_jobs === undefined ? null : Number(max_jobs),
      };
      this.accounts.push(account);
      return { account };
    },
    jobs_stats: () => {
      const me = this.caller;
      return {
        today: 0,
        daily_jobs: me.daily_jobs,
        remaining: me.daily_jobs,
        days: [],
        by_status: {},
        by_printer: {},
        invite: me.invite
          ? { expires: me.expires ?? null, max_jobs: me.max_jobs ?? null, jobs_left: me.jobs_left ?? null }
          : null,
      };
    },
    admin_users_update: ({ pubkey, enabled, daily_jobs }) => {
      this.requireOwner();
      const target = this.account(pubkey);
      if (target.owner && enabled === false) throw Error('The server owner must remain enabled and an administrator');
      if (enabled !== undefined) target.enabled = enabled ? 1 : 0;
      if (daily_jobs !== undefined) target.daily_jobs = Number(daily_jobs);
      return {};
    },
    admin_users_set_role: ({ pubkey, admin }) => {
      this.requireOwner();
      const target = this.account(pubkey);
      if (target.owner && !admin) throw Error('The server owner must remain enabled and an administrator');
      target.admin = admin ? 1 : 0;
      return {};
    },
    admin_users_remove: ({ pubkey }) => {
      this.requireOwner();
      if (this.account(pubkey).owner) throw Error('Cannot remove the server owner');
      this.accounts = this.accounts.filter((a) => a.pubkey !== pubkey);
      return {};
    },
    admin_audit_list: ({ offset = 0, action }) => {
      const owner = !!this.caller.owner;
      const rows = this.audit.filter(
        (e) => (owner || !['account', 'invite', 'remove'].includes(e.action)) && (!action || e.action === action),
      );
      return { entries: rows.slice(Number(offset), Number(offset) + 50) };
    },
    admin_jobs_list: ({ offset = 0 }) => ({ jobs: this.jobs.slice(Number(offset), Number(offset) + 50) }),
    admin_jobs_get: ({ id }) => {
      const job = this.jobs.find((j) => j.id === id);
      if (!job) throw Error('Job unavailable');
      return job;
    },
    admin_stats: () => ({
      printers: this.queues.map((name) => ({ name, active: 0, today: 0 })),
      active: 0,
      today: 0,
      accounts: { total: this.accounts.length, enabled: this.accounts.length, admins: 1 },
      days: [],
      by_status: {},
      top_users: [],
    }),
    logout: () => ({}),
  };

  async answer(name: string, args: Record<string, unknown>) {
    this.calls.push({ name, args });
    await this.gates.get(name);
    const failure = this.failNext.get(name);
    if (failure) {
      this.failNext.delete(name);
      return { isError: true, content: [{ type: 'text', text: failure }] };
    }
    try {
      const handler = this.handlers[name];
      if (!handler) throw Error(`Unknown tool ${name}`);
      const result = handler(args);
      return { structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }] };
    }
  }

  connector: Connector = async () => {
    const client = {
      callTool: ({ name, arguments: args }: { name: string; arguments?: Record<string, unknown> }) =>
        this.answer(name, args ?? {}),
      close: async () => {},
    } as unknown as Link['client'];
    return { client, session: this.session, close: async () => {} } satisfies Link;
  };

  /** Calls to `name` so far. */
  callsTo(name: string) {
    return this.calls.filter((c) => c.name === name);
  }
}

/** A Storage stand-in holding one saved server. */
export function storageWith(server: { pubkey: string }) {
  const map = new Map<string, string>([
    [
      'print-portal-web:servers',
      JSON.stringify([{ pubkey: server.pubkey, relays: ['wss://relay.example.com'], name: 'Office', added: 1 }]),
    ],
    ['print-portal-web:active-server', server.pubkey],
  ]);
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    /** Everything stored, for tests that check what was saved. */
    dump: () => JSON.stringify([...map]),
  };
}
