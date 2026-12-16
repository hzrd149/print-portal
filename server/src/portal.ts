import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import {
  CHUNK_BYTES,
  DEFAULT_MAX_PENDING_UPLOADS,
  MAX_BYTES,
  MAX_INVITE_DAYS,
  MAX_INVITE_JOBS,
  TERMINAL_JOB_STATUSES,
  type Account,
  type AccountCounts,
  type AccountKind,
  type AdminStats,
  type AuditEntry,
  type DayStats,
  type Job,
  type JobStats,
} from '@print-portal/client/protocol';

/** SQL over the `accounts` view: an invite that can still sign in and print (one `?`: now, Unix ms). */
const ACTIVE_GUEST = '(enabled=1 AND (expires IS NULL OR expires>?) AND (jobs_left IS NULL OR jobs_left>0))';
import { FORMATS, PDF, sniffFormat } from '@print-portal/client/formats';
import { checkOptions, type PrintCapabilities, type PrintOptions } from '@print-portal/client/print-options';
import { npub, shortKey } from '../../napplet/src/names.ts';
import { decryptDocument, TAG_BYTES, type BlobRef } from '@print-portal/client/blob';
import type { Downloader } from './blob.ts';

/** A short npub for console lines, matching what the napplet shows for the account. */
export const who = (pubkey: string) => shortKey(npub(pubkey));
export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A definitive negative Print-Job response from CUPS. */
export class PrintRejected extends Error {}

export interface Queue {
  submit(printer: string, title: string, document: Buffer, format: string, options?: PrintOptions): Promise<number>;
  /** The queue's `document-format-supported` MIME types. */
  formats(printer: string): Promise<string[]>;
  capabilities(printer: string): Promise<PrintCapabilities>;
  /** `reason` explains a held, stopped, cancelled, failed or untraceable job; null when there is nothing to say. */
  inspect(title: string, printer: string, cupsId: number | null, cancel: boolean): Promise<JobState>;
  finished(printer: string): Promise<Map<string, JobState & { id: number }>>;
}

export interface JobState {
  status: string;
  reason?: string | null;
}

const unfinishedJob = `status NOT IN ('${TERMINAL_JOB_STATUSES.join("','")}')`;

interface StoredJob extends Job {
  cups_id: number | null;
  reason: string | null;
}
interface Upload {
  owner: string;
  size: number;
  digest: string;
  /** JSON `BlobRef` when the document is downloaded instead of sent in chunks. */
  blob: string | null;
}

/** Documents the server downloads as encrypted blobs; null when the operator turned downloads off. */
export interface BlobPolicy {
  maxBytes: number;
  download: Downloader;
}

const MiB = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MiB`;
const DAY_MS = 86_400_000;
/** This UTC midnight in Unix milliseconds. */
function utcMidnight() {
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  return midnight.getTime();
}
/** Jobs that count: everything except a confirmed rejection, as the daily quota counts them. */
const counted = "status<>'rejected'";
/** A job without a `copies` option prints once (the checked options drop `copies: 1`). */
const copies = "COALESCE(json_extract(options,'$.copies'),1)";

export class Portal {
  /** Queue capabilities change only when the operator reconfigures CUPS. */
  private capabilityCache = new Map<string, { value: Promise<PrintCapabilities>; expires: number }>();
  constructor(
    readonly db: Database,
    readonly queues: string[],
    readonly cups: Queue,
    readonly blobs: BlobPolicy | null = null,
    /** Unfinished uploads each user may hold at once. */
    readonly maxPending = DEFAULT_MAX_PENDING_UPLOADS,
  ) {
    db.exec(`PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS users(pubkey TEXT PRIMARY KEY, admin INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1, printers TEXT NOT NULL DEFAULT '', daily_jobs INTEGER NOT NULL DEFAULT 10);
      DROP VIEW IF EXISTS main.accounts; DROP TABLE IF EXISTS server_owner;
      CREATE TABLE IF NOT EXISTS uploads(id TEXT PRIMARY KEY,owner TEXT,size INTEGER,digest TEXT,expires INTEGER);
      CREATE TABLE IF NOT EXISTS chunks(upload TEXT REFERENCES uploads(id) ON DELETE CASCADE, pos INTEGER, data BLOB, PRIMARY KEY(upload,pos));
      CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,owner TEXT,printer TEXT,status TEXT,created INTEGER,cups_id INTEGER);
      CREATE TABLE IF NOT EXISTS audit(actor TEXT,action TEXT,target TEXT,detail TEXT,created INTEGER);`);
    const columns = db
      .query<{ name: string }, []>('PRAGMA table_info(jobs)')
      .all()
      .map((c) => c.name);
    if (!columns.includes('options')) db.exec("ALTER TABLE jobs ADD COLUMN options TEXT NOT NULL DEFAULT '{}'");
    if (!columns.includes('reason')) db.exec('ALTER TABLE jobs ADD COLUMN reason TEXT');
    const uploadColumns = db
      .query<{ name: string }, []>('PRAGMA table_info(uploads)')
      .all()
      .map((c) => c.name);
    if (!uploadColumns.includes('blob')) db.exec('ALTER TABLE uploads ADD COLUMN blob TEXT');
    // Invite (guest) accounts: an expiry and/or a lifetime job cap; null means no limit.
    const userColumns = db
      .query<{ name: string }, []>('PRAGMA table_info(users)')
      .all()
      .map((c) => c.name);
    if (!userColumns.includes('invite')) db.exec('ALTER TABLE users ADD COLUMN invite INTEGER NOT NULL DEFAULT 0');
    if (!userColumns.includes('expires')) db.exec('ALTER TABLE users ADD COLUMN expires INTEGER');
    if (!userColumns.includes('max_jobs')) db.exec('ALTER TABLE users ADD COLUMN max_jobs INTEGER');
    db.exec(`CREATE INDEX IF NOT EXISTS audit_created ON audit(created);
      CREATE INDEX IF NOT EXISTS jobs_created ON jobs(created);
      CREATE INDEX IF NOT EXISTS jobs_owner_created ON jobs(owner,created);`);
    this.accountsView();
  }
  /** The server owner, from OWNER on every start; null until `setOwner`. Never stored. */
  owner: string | null = null;
  /**
   * `accounts` is `users` plus the `owner` flag, as a per-connection view over the configured owner,
   * and `jobs_left` for an account with a job cap (an invite).
   */
  private accountsView() {
    this.db.exec(`DROP VIEW IF EXISTS temp.accounts;
      CREATE TEMP VIEW accounts AS SELECT users.*, ${this.owner ? `users.pubkey='${this.owner}'` : '0'} AS owner,
        CASE WHEN users.max_jobs IS NULL THEN NULL ELSE MAX(0, users.max_jobs -
          (SELECT COUNT(*) FROM jobs WHERE jobs.owner=users.pubkey AND ${counted})) END AS jobs_left
        FROM users`);
  }
  /** What `printer` supports, cached for a minute; a failed lookup is not cached. */
  capabilities(printer: string) {
    const now = Date.now();
    const hit = this.capabilityCache.get(printer);
    if (hit && hit.expires > now) return hit.value;
    const value = this.cups.capabilities(printer);
    this.capabilityCache.set(printer, { value, expires: now + 60_000 });
    value.catch((error) => {
      this.capabilityCache.delete(printer);
      console.log(`CUPS: could not read the settings of ${printer}: ${errorText(error)}`);
    });
    return value;
  }
  /**
   * Make `pubkey` (hex) the owner for this process: the configuration is the source of truth.
   * The owner's account is created, or enabled and made an admin, so they can always sign in.
   * A previous owner keeps their account as it was, without owner rights.
   */
  setOwner(pubkey: string) {
    if (!/^[0-9a-f]{64}$/.test(pubkey)) throw Error('Invalid owner: expected a hex public key');
    const before = this.db.query<Account, [string]>('SELECT * FROM users WHERE pubkey=?').get(pubkey);
    this.db.run(
      // An owner is never a guest: an invite on this key becomes a full account.
      'INSERT INTO users(pubkey,admin,enabled) VALUES(?,1,1) ON CONFLICT(pubkey) DO UPDATE SET admin=1,enabled=1,invite=0,expires=NULL,max_jobs=NULL',
      [pubkey],
    );
    if (!before) console.log(`Created an account for the owner ${who(pubkey)}`);
    else if (before.invite) console.log(`The owner ${who(pubkey)} had an invite; it is now a full account`);
    else if (!before.admin || !before.enabled) console.log(`Enabled the owner ${who(pubkey)} as an administrator`);
    this.owner = pubkey;
    this.accountsView();
  }
  /** The enabled account `key`; an invite past its expiry, or ended by the owner, is refused by name. */
  user(key: string) {
    const user = this.db.query<Account, [string]>('SELECT * FROM accounts WHERE pubkey=?').get(key);
    if (user?.invite) {
      if (user.expires != null && user.expires <= Date.now()) throw Error('Invite expired');
      if (!user.enabled) throw Error('Invite ended');
    }
    if (!user?.enabled) throw Error('Account not enabled on this server');
    return user;
  }
  /** Whether `key` may sign in now (`user()` without the throw): CEP-75 direct identities. */
  isActive(key: string): boolean {
    try {
      this.user(key);
      return true;
    } catch {
      return false;
    }
  }
  /** Jobs that count against a job cap: every job the account ever had, except confirmed rejections. */
  /**
   * One page of accounts (50), optionally only members or only guests. Members are
   * ordered by key; guests that still work come first, the soonest to expire first.
   */
  accountPage(offset: number, kind?: AccountKind): Account[] {
    if (kind === 'guests')
      return this.db
        .query<Account, [number, number]>(
          `SELECT *, ${ACTIVE_GUEST} AS active FROM accounts WHERE invite=1
           ORDER BY active DESC, expires IS NULL, expires, pubkey LIMIT 50 OFFSET ?`,
        )
        .all(Date.now(), offset)
        .map(({ active: _active, ...account }: Account & { active?: number }) => account);
    const where = kind === 'members' ? 'WHERE invite=0' : '';
    return this.db
      .query<Account, [number]>(`SELECT * FROM accounts ${where} ORDER BY pubkey LIMIT 50 OFFSET ?`)
      .all(offset);
  }
  /** How many members and guests there are, and how many guests can still print. */
  accountCounts(): AccountCounts {
    const row = this.db
      .query<AccountCounts, [number]>(
        `SELECT COALESCE(SUM(invite=0),0) AS members, COALESCE(SUM(invite=1),0) AS guests,
           COALESCE(SUM(invite=1 AND ${ACTIVE_GUEST}),0) AS active_guests FROM accounts`,
      )
      .get(Date.now());
    return row ?? { members: 0, guests: 0, active_guests: 0 };
  }
  jobsUsed(owner: string) {
    return this.db
      .query<{ n: number }, [string]>(`SELECT COUNT(*) n FROM jobs WHERE owner=? AND ${counted}`)
      .get(owner)!.n;
  }
  /**
   * The owner invites a guest: a new, never admin account for `key` (a key the client generated;
   * the server never sees its secret) that stops at `expires` and/or after `max_jobs` jobs.
   */
  createInvite(
    actor: string,
    key: string,
    invite: { printers: string[]; daily_jobs?: number; expires?: number; max_jobs?: number },
  ) {
    return this.db
      .transaction(() => {
        if (!this.user(actor).owner) throw Error('Server owner required');
        const { printers, daily_jobs = 10, expires = null, max_jobs = null } = invite;
        if (expires === null && max_jobs === null) throw Error('An invite needs an expiry, a job limit or both');
        const now = Date.now();
        // A minute of grace for a client clock slightly ahead of the server's.
        if (expires !== null && (expires <= now || expires > now + MAX_INVITE_DAYS * DAY_MS + 60_000))
          throw Error(`An invite must expire within ${MAX_INVITE_DAYS} days`);
        if (max_jobs !== null && (!Number.isInteger(max_jobs) || max_jobs < 1 || max_jobs > MAX_INVITE_JOBS))
          throw Error(`An invite may print from 1 to ${MAX_INVITE_JOBS} jobs`);
        if (!printers.length) throw Error('Choose at least one printer for the invite');
        if (printers.some((p) => !this.queues.includes(p))) throw Error('Unknown queue');
        if (this.db.query('SELECT 1 FROM users WHERE pubkey=?').get(key)) throw Error('Account already exists');
        const granted = this.queues.filter((q) => printers.includes(q)).join(',');
        this.db.run(
          'INSERT INTO users(pubkey,admin,enabled,printers,daily_jobs,invite,expires,max_jobs) VALUES(?,0,1,?,?,1,?,?)',
          [key, granted, daily_jobs, expires, max_jobs],
        );
        const limits = { printers: granted.split(','), daily_jobs, expires, max_jobs };
        this.audit(actor, 'invite', key, JSON.stringify(limits), limits);
        return this.db.query<Account, [string]>('SELECT * FROM accounts WHERE pubkey=?').get(key)!;
      })
      .immediate();
  }
  /** Record an admin action; `summary` replaces a long `detail` in the terminal log. */
  audit(actor: string, action: string, target: string, detail: string, summary: unknown = detail || undefined) {
    this.db.run('INSERT INTO audit VALUES(?,?,?,?,?)', [actor, action, target, detail, Date.now()]);
    const about = typeof summary === 'string' ? summary : JSON.stringify(summary);
    console.log(
      `Admin ${who(actor)}: ${action} ${action === 'cancel' ? target : who(target)}${about ? ` ${about}` : ''}`,
    );
  }
  edit(
    actor: string,
    key: string,
    change: {
      create?: boolean;
      admin?: boolean;
      enabled?: boolean;
      printers?: string[];
      previous_printers?: string;
      daily_jobs?: number;
    },
  ) {
    this.db
      .transaction(() => {
        if (!this.user(actor).owner) throw Error('Server owner required');
        if (actor === key && (change.admin === false || change.enabled === false))
          throw Error('The server owner must remain enabled and an administrator');
        if (change.create) this.db.run('INSERT INTO users(pubkey) VALUES(?)', [key]);
        const before = this.db.query<Account, [string]>('SELECT * FROM users WHERE pubkey=?').get(key);
        if (!before) throw Error('Unknown account');
        if (change.admin && before.invite) throw Error('A guest account cannot be an administrator');
        if (change.printers?.some((p) => !this.queues.includes(p))) throw Error('Unknown queue');
        if (change.printers && change.previous_printers !== undefined && change.previous_printers !== before.printers)
          throw Error('Printer grants changed. Refresh and reopen this account before editing its grants.');
        this.db.run('UPDATE users SET admin=?,enabled=?,printers=?,daily_jobs=? WHERE pubkey=?', [
          Number(change.admin ?? before.admin),
          Number(change.enabled ?? before.enabled),
          change.printers?.join(',') ?? before.printers,
          change.daily_jobs ?? before.daily_jobs,
          key,
        ]);
        const {
          previous_printers: _p,
          create: _c,
          pubkey: _k,
          ...changed
        } = change as typeof change & { pubkey?: string };
        this.audit(actor, 'account', key, JSON.stringify({ before, change }), changed);
      })
      .immediate();
  }
  /** Grant or revoke one queue for one account. Admins may do this; the owner's grants stay the owner's. */
  grant(actor: string, printer: string, key: string, granted: boolean) {
    this.db
      .transaction(() => {
        const admin = this.user(actor);
        if (!admin.admin) throw Error('Administrator required');
        if (!this.queues.includes(printer)) throw Error('Unknown queue');
        const target = this.db.query<Account, [string]>('SELECT * FROM accounts WHERE pubkey=?').get(key);
        if (!target) throw Error('Unknown account');
        if (target.owner && !admin.owner) throw Error("Only the server owner can change the owner's printers");
        const held = new Set(target.printers.split(',').filter(Boolean));
        if (granted === held.has(printer)) return;
        if (granted) held.add(printer);
        else held.delete(printer);
        const printers = this.queues.filter((q) => held.has(q)).join(',');
        this.db.run('UPDATE users SET printers=? WHERE pubkey=?', [printers, key]);
        this.audit(actor, granted ? 'grant' : 'revoke', key, printer);
      })
      .immediate();
  }
  /** Refresh known terminal states in one CUPS lookup per queue with pending jobs. */
  async printerStats() {
    const pending = this.db.query<StoredJob, []>(`SELECT * FROM jobs WHERE ${unfinishedJob}`).all();
    const byQueue = Map.groupBy(pending, (job) => job.printer);
    const lookups = await Promise.all(
      this.queues
        .filter((name) => byQueue.has(name))
        .map(async (name) => ({
          jobs: byQueue.get(name)!,
          // An unavailable scheduler or expired CUPS history leaves the last known status intact.
          finished: await this.cups.finished(name).catch((error) => {
            console.log(`CUPS: could not check finished jobs on ${name}: ${errorText(error)}`);
            return null;
          }),
        })),
    );
    const markFinished = this.db.query(
      `UPDATE jobs SET status=?,reason=?,cups_id=COALESCE(cups_id,?) WHERE id=? AND ${unfinishedJob}
        AND (cups_id IS NULL OR cups_id=?)`,
    );
    this.db.transaction(() => {
      for (const { jobs, finished } of lookups) {
        if (!finished) continue;
        for (const job of jobs) {
          const match = finished.get(job.id);
          if (match && markFinished.run(match.status, match.reason ?? null, match.id, job.id, match.id).changes)
            this.logStatus(job, match);
        }
      }
    })();
    const rows = this.db
      .query<{ printer: string; active: number; today: number }, [number]>(
        `SELECT printer, SUM(${unfinishedJob}) AS active,
          SUM(created>=? AND ${counted}) AS today FROM jobs GROUP BY printer`,
      )
      .all(utcMidnight());
    return this.queues.map((name) => {
      const row = rows.find((r) => r.printer === name);
      return { name, active: row?.active ?? 0, today: row?.today ?? 0 };
    });
  }
  jobsToday(owner: string) {
    return this.db
      .query<{ n: number }, [string, number]>(`SELECT COUNT(*) n FROM jobs WHERE owner=? AND created>=? AND ${counted}`)
      .get(owner, utcMidnight())!.n;
  }
  /** The first millisecond of a window of `days` UTC days ending today. */
  private windowStart(days: number) {
    return utcMidnight() - (days - 1) * DAY_MS;
  }
  /** Counted jobs and copies per UTC day from `start`, zero-filled, oldest first; `owner` null means everyone. */
  private series(start: number, days: number, owner: string | null): DayStats[] {
    // A separate `owner=?` form (not `? IS NULL OR owner=?`) lets SQLite use jobs_owner_created.
    const rows = this.db
      .query<DayStats, (string | number)[]>(
        `SELECT strftime('%Y-%m-%d',created/1000,'unixepoch') AS day, COUNT(*) AS jobs, SUM(${copies}) AS copies
          FROM jobs WHERE created>=? AND ${counted} ${owner === null ? '' : 'AND owner=?'} GROUP BY day`,
      )
      .all(...(owner === null ? [start] : [start, owner]));
    const byDay = new Map(rows.map((r) => [r.day, r]));
    return Array.from({ length: days }, (_, i) => {
      const day = new Date(start + i * DAY_MS).toISOString().slice(0, 10);
      return { day, jobs: byDay.get(day)?.jobs ?? 0, copies: byDay.get(day)?.copies ?? 0 };
    });
  }
  /** Jobs from `start` grouped by `column` (every status, rejected included). */
  private totals(column: 'status' | 'printer', start: number, owner: string | null) {
    const rows = this.db
      .query<{ key: string; n: number }, (string | number)[]>(
        `SELECT ${column} AS key, COUNT(*) AS n FROM jobs WHERE created>=? ${owner === null ? '' : 'AND owner=?'}
          GROUP BY ${column} ORDER BY ${column}`,
      )
      .all(...(owner === null ? [start] : [start, owner]));
    return Object.fromEntries(rows.map((r) => [r.key, r.n]));
  }
  /** `jobs_stats`: one account's quota and usage over the last `days` UTC days. */
  jobStats(owner: string, days: number): JobStats {
    const user = this.user(owner);
    const start = this.windowStart(days);
    const today = this.jobsToday(owner);
    return {
      today,
      daily_jobs: user.daily_jobs,
      remaining: Math.max(0, user.daily_jobs - today),
      days: this.series(start, days, owner),
      by_status: this.totals('status', start, owner),
      by_printer: this.totals('printer', start, owner),
      invite: user.invite
        ? { expires: user.expires ?? null, max_jobs: user.max_jobs ?? null, jobs_left: user.jobs_left ?? null }
        : null,
    };
  }
  /** `admin_stats`: queues (refreshed from CUPS), accounts and usage over the last `days` UTC days. */
  async adminStats(days: number): Promise<AdminStats> {
    const printers = await this.printerStats();
    const start = this.windowStart(days);
    const jobs = this.db
      .query<{ active: number | null; today: number | null }, [number]>(
        `SELECT SUM(${unfinishedJob}) AS active, SUM(created>=? AND ${counted}) AS today FROM jobs`,
      )
      .get(utcMidnight())!;
    const accounts = this.db
      .query<{ total: number; enabled: number | null; admins: number | null }, []>(
        'SELECT COUNT(*) AS total, SUM(enabled<>0) AS enabled, SUM(admin<>0) AS admins FROM users',
      )
      .get()!;
    return {
      printers,
      active: jobs.active ?? 0,
      today: jobs.today ?? 0,
      accounts: { total: accounts.total, enabled: accounts.enabled ?? 0, admins: accounts.admins ?? 0 },
      days: this.series(start, days, null),
      by_status: this.totals('status', start, null),
      top_users: this.db
        .query<{ pubkey: string; jobs: number }, [number]>(
          `SELECT owner AS pubkey, COUNT(*) AS jobs FROM jobs WHERE created>=? AND ${counted}
            GROUP BY owner ORDER BY jobs DESC, owner LIMIT 10`,
        )
        .all(start),
    };
  }
  /**
   * One page (50 rows) of the audit log, newest first; each filter is an exact match.
   * Account rows carry quotas, invites and removed keys, which only the owner manages, so
   * `accounts: false` (a delegated admin) leaves out `account`, `invite` and `remove` rows.
   */
  auditList(
    offset: number,
    filter: { actor?: string; target?: string; action?: string } = {},
    accounts = true,
  ): AuditEntry[] {
    const { actor = null, target = null, action = null } = filter;
    return this.db
      .query<AuditEntry, (string | number | null)[]>(
        `SELECT rowid AS id, actor, action, target, detail, created FROM audit
          WHERE (? IS NULL OR actor=?) AND (? IS NULL OR target=?) AND (? IS NULL OR action=?)
          ${accounts ? '' : "AND action NOT IN ('account','invite','remove')"}
          ORDER BY created DESC, rowid DESC LIMIT 50 OFFSET ?`,
      )
      .all(actor, actor, target, target, action, action, offset);
  }
  /** Drop expired uploads, and disable invites past their expiry (keeping the rows, jobs and audit history). */
  expire() {
    const now = Date.now();
    const { changes } = this.db.run('DELETE FROM uploads WHERE expires<=?', [now]);
    if (changes) console.log(`Expired ${changes} unfinished upload${changes === 1 ? '' : 's'}`);
    const ended = this.db
      .query<{ pubkey: string }, [number, string]>(
        'UPDATE users SET enabled=0 WHERE invite=1 AND enabled=1 AND expires IS NOT NULL AND expires<=? AND pubkey<>? RETURNING pubkey',
      )
      .all(now, this.owner ?? '');
    for (const { pubkey } of ended) {
      this.db.run('DELETE FROM uploads WHERE owner=?', [pubkey]);
      console.log(`Invite ${who(pubkey)} expired; the account is now disabled`);
    }
  }
  remove(actor: string, key: string) {
    this.db
      .transaction(() => {
        if (!this.user(actor).owner) throw Error('Server owner required');
        if (actor === key) throw Error('Cannot remove the server owner');
        if (!this.db.run('DELETE FROM users WHERE pubkey=?', [key]).changes) throw Error('Unknown account');
        this.db.run('DELETE FROM uploads WHERE owner=?', [key]);
        this.audit(actor, 'remove', key, '');
      })
      .immediate();
  }
  /** The largest document this server downloads as a blob; 0 when it does not. */
  get maxBlobBytes() {
    return this.blobs?.maxBytes ?? 0;
  }
  begin(owner: string, id: string, size: number, digest: string, blob?: BlobRef) {
    const user = this.user(owner);
    if (!user.printers) throw Error('No printer grant');
    if (user.jobs_left === 0) throw Error('Invite used up');
    this.expire();
    const ref = blob ? JSON.stringify({ urls: blob.urls, sha256: blob.sha256, key: blob.key, iv: blob.iv }) : null;
    const current = this.db.query<Upload, [string]>('SELECT * FROM uploads WHERE id=?').get(id);
    if (current) {
      if (current.owner !== owner || current.size !== size || current.digest !== digest || current.blob !== ref)
        throw Error('Upload conflict');
    } else {
      if (blob && !this.blobs) throw Error('This print server does not download documents');
      if (size < 1 || size > (blob ? this.maxBlobBytes : MAX_BYTES))
        throw Error(`Document too large: this print server takes up to ${MiB(blob ? this.maxBlobBytes : MAX_BYTES)}`);
      const row = this.db.query<{ n: number }, [string]>('SELECT COUNT(*) n FROM uploads WHERE owner=?').get(owner)!;
      if (row.n >= this.maxPending) throw Error(`Upload limit reached: at most ${this.maxPending} pending uploads`);
      this.db.run('INSERT INTO uploads(id,owner,size,digest,expires,blob) VALUES(?,?,?,?,?,?)', [
        id,
        owner,
        size,
        digest,
        Date.now() + 900_000,
        ref,
      ]);
      console.log(`Upload ${id} started by ${who(owner)} (${size} bytes${blob ? ', as a blob' : ''})`);
    }
    return {
      positions: this.db
        .query<{ pos: number }, [string]>('SELECT pos FROM chunks WHERE upload=?')
        .all(id)
        .map((r) => r.pos),
    };
  }
  private upload(owner: string, id: string) {
    const row = this.db
      .query<Upload, [string, string, number]>('SELECT * FROM uploads WHERE id=? AND owner=? AND expires>?')
      .get(id, owner, Date.now());
    if (!row) throw Error('Upload unavailable');
    return row;
  }
  put(owner: string, id: string, pos: number, data: string) {
    if (!this.user(owner).printers) throw Error('No printer grant');
    const upload = this.upload(owner, id);
    if (upload.blob) throw Error('This upload is downloaded by the server, not sent in chunks');
    const bytes = Buffer.from(data, 'base64');
    if (
      !Number.isSafeInteger(pos) ||
      pos < 0 ||
      pos % CHUNK_BYTES ||
      pos >= upload.size ||
      bytes.length !== Math.min(CHUNK_BYTES, upload.size - pos) ||
      bytes.toString('base64') !== data
    )
      throw Error('Invalid chunk');
    const previous = this.db
      .query<{ data: Uint8Array }, [string, number]>('SELECT data FROM chunks WHERE upload=? AND pos=?')
      .get(id, pos);
    if (previous && !bytes.equals(previous.data)) throw Error('Conflicting chunk');
    this.db.run('INSERT OR IGNORE INTO chunks VALUES(?,?,?)', [id, pos, bytes]);
  }
  job(id: string) {
    return this.db.query<StoredJob, [string]>('SELECT * FROM jobs WHERE id=?').get(id);
  }
  /** The portal formats `printer` accepts: PDF always, plus each other one CUPS lists for the queue. */
  async formats(printer: string) {
    let supported: string[] = [];
    try {
      supported = await this.cups.formats(printer);
    } catch (error) {
      // Without an answer offer only PDF, which every queue has always taken.
      console.log(`CUPS: could not read the file types of ${printer}, offering PDF only: ${errorText(error)}`);
    }
    return FORMATS.map((f) => f.mime).filter((mime) => mime === PDF || supported.includes(mime));
  }
  private existing(owner: string, id: string, printer: string) {
    const prior = this.job(id);
    if (prior && (prior.owner !== owner || prior.printer !== printer)) throw Error('Job conflict');
    return prior;
  }
  /** Refuse a job past the invite's job cap or the daily quota. */
  private limits(owner: string, user: Account) {
    if (user.max_jobs != null && this.jobsUsed(owner) >= user.max_jobs) throw Error('Invite used up');
    if (this.jobsToday(owner) >= user.daily_jobs) throw Error('Daily job quota reached');
  }
  async submit(owner: string, id: string, printer: string, requested: PrintOptions = {}) {
    const user = this.user(owner);
    const prior = this.existing(owner, id, printer);
    if (prior) return prior;
    if (!this.queues.includes(printer) || !user.printers.split(',').includes(printer))
      throw Error('Printer access denied');
    let options: PrintOptions = {};
    if (Object.keys(requested).length) {
      const caps = await this.capabilities(printer).catch(() => {
        throw Error('Printer settings are unavailable; try again');
      });
      options = checkOptions(requested, caps);
    }
    // Refuse before downloading a blob; the transaction below checks again.
    this.limits(owner, user);
    const upload = this.upload(owner, id);
    const document = upload.blob ? await this.fetchBlob(id, upload) : this.chunked(id);
    if (document.length !== upload.size || createHash('sha256').update(document).digest('hex') !== upload.digest)
      throw Error('Incomplete upload');
    const format = sniffFormat(document);
    if (!format || !(await this.formats(printer)).includes(format))
      throw Error(`${printer} cannot print this file type`);
    const created = this.db
      .transaction(() => {
        // A concurrent retry may have committed the job while the formats were checked.
        if (this.existing(owner, id, printer)) return false;
        // The account may have changed during the awaits above (an invite expired or
        // ended, a grant revoked, the account disabled): read it again.
        const now = this.user(owner);
        if (!now.printers.split(',').includes(printer)) throw Error('Printer access denied');
        this.limits(owner, now);
        this.db.run('INSERT INTO jobs(id,owner,printer,status,created,cups_id,options) VALUES(?,?,?,?,?,NULL,?)', [
          id,
          owner,
          printer,
          'unknown',
          Date.now(),
          JSON.stringify(options),
        ]);
        this.db.run('DELETE FROM uploads WHERE id=?', [id]);
        return true;
      })
      .immediate();
    if (!created) return this.job(id)!;
    // Commit before crossing the physical side-effect boundary. Never resubmit an uncertain handoff.
    const settings = Object.keys(options).length ? `, ${JSON.stringify(options)}` : '';
    const about = `Job ${id} from ${who(owner)} on ${printer} (${format}, ${document.length} bytes${settings})`;
    try {
      const cupsId = await this.cups.submit(printer, id, document, format, options);
      this.db.run(
        "UPDATE jobs SET status=CASE WHEN status='unknown' THEN 'accepted' ELSE status END,cups_id=? WHERE id=?",
        [cupsId, id],
      );
      console.log(`${about}: accepted as CUPS job ${cupsId}`);
    } catch (error) {
      if (error instanceof PrintRejected) {
        this.db.run("UPDATE jobs SET status='rejected',reason=? WHERE id=? AND status='unknown'", [error.message, id]);
        console.log(`${about}: rejected: ${error.message}`);
      } else {
        // Other errors may mean a lost receipt; leave the recorded handoff uncertain.
        const message = errorText(error);
        console.log(`${about}: handoff not confirmed (${message}); status left unknown, not sent again`);
        this.db.run("UPDATE jobs SET reason=? WHERE id=? AND status='unknown'", [
          `The printer did not confirm this job (${message}). It was not sent again; check the printer before retrying.`,
          id,
        ]);
      }
    }
    return this.job(id)!;
  }
  private chunked(id: string) {
    const chunks = this.db
      .query<{ data: Uint8Array }, [string]>('SELECT data FROM chunks WHERE upload=? ORDER BY pos')
      .all(id);
    return Buffer.concat(chunks.map((c) => c.data));
  }
  /** Download and decrypt a blob upload. Happens before the job row exists, so a failure is a plain refusal. */
  private async fetchBlob(id: string, upload: Upload) {
    if (!this.blobs) throw Error('This print server does not download documents');
    const blob = JSON.parse(upload.blob!) as BlobRef;
    const started = Date.now();
    const { bytes, from } = await this.blobs.download(blob, upload.size + TAG_BYTES);
    const document = Buffer.from(await decryptDocument(bytes, blob.key, blob.iv));
    console.log(
      `Upload ${id}: downloaded ${MiB(bytes.length)} from ${from} in ${((Date.now() - started) / 1000).toFixed(1)} s`,
    );
    return document;
  }
  private logStatus(job: StoredJob, { status, reason }: JobState) {
    if (status === job.status && (reason ?? null) === job.reason) return;
    console.log(`Job ${job.id} on ${job.printer}: ${job.status} → ${status}${reason ? ` (${reason})` : ''}`);
  }
  async inspect(actor: string, id: string, all: boolean, cancel: boolean) {
    const user = this.user(actor);
    const job = this.job(id);
    if (!job || (all ? !user.admin : job.owner !== actor)) throw Error('Job unavailable');
    if (!TERMINAL_JOB_STATUSES.includes(job.status)) {
      const state = await this.cups.inspect(id, job.printer, job.cups_id, cancel).catch((error) => {
        console.log(`CUPS: could not ${cancel ? 'cancel' : 'check'} job ${id} on ${job.printer}: ${errorText(error)}`);
        throw error;
      });
      // A job CUPS cannot find keeps the reason it already has (for example a lost receipt).
      const reason = state.status === 'unknown' && job.reason ? job.reason : (state.reason ?? null);
      if (
        this.db.run('UPDATE jobs SET status=?,reason=? WHERE id=? AND status=?', [state.status, reason, id, job.status])
          .changes
      )
        this.logStatus(job, { ...state, reason });
    }
    const result = this.job(id)!;
    if (cancel && all) this.audit(actor, 'cancel', id, result.status);
    return result;
  }
}
