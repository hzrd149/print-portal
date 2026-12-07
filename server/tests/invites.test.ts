// One-off invites: owner-only creation, the expiry and job-cap limits, sessions
// ending with the invite, expire() disabling it, audit visibility, removal and
// the migration of a database from before invites.
import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { Client } from '@contextvm/mcp-sdk/client/index.js';
import { InMemoryTransport } from '@contextvm/mcp-sdk/inMemory.js';
import { generateSecretKey, getPublicKey, finalizeEvent } from 'nostr-tools/pure';
import { Portal, PrintRejected, type Queue } from '../src/portal.ts';
import { makeServer } from '../src/cvm.ts';
import { PROOF_KIND, type Account, type AuditEntry, type JobStats } from '@print-portal/client/protocol';
import { NO_CAPABILITIES } from '@print-portal/client/print-options';

const DAY = 86_400_000;

afterEach(() => setSystemTime());

async function setup() {
  const db = new Database(':memory:');
  let cupsId = 0;
  let reject = false;
  let gate: Promise<void> | undefined;
  const queue: Queue = {
    submit: async () => {
      if (reject) throw new PrintRejected('CUPS rejected the print job');
      return ++cupsId;
    },
    formats: async () => [],
    capabilities: async () => {
      await gate;
      return { ...NO_CAPABILITIES, copies: 10 };
    },
    inspect: async () => ({ status: 'queued' }),
    finished: async () => new Map(),
  };
  const portal = new Portal(db, ['office', 'lab'], queue);
  const alice = generateSecretKey(),
    carol = generateSecretKey(),
    serverKey = getPublicKey(generateSecretKey());
  const owner = getPublicKey(alice),
    admin = getPublicKey(carol);
  portal.setOwner(owner);
  const server = makeServer(portal, serverKey);
  const client = new Client({ name: 'test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  async function call<T = Record<string, unknown>>(session: string, name: string, args: Record<string, unknown> = {}) {
    const r = await client.callTool({ name, arguments: args, _meta: { clientPubkey: session } });
    if (r.isError) throw Error((r.content as { text: string }[])[0]?.text);
    return r.structuredContent as T;
  }
  async function login(secret: Uint8Array) {
    const session = getPublicKey(generateSecretKey());
    const { challenge } = await call(session, 'auth_challenge');
    const proof = finalizeEvent(
      {
        kind: PROOF_KIND,
        content: '',
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['p', serverKey],
          ['session', session],
          ['alt', 'Print Portal login'],
          ['challenge', String(challenge)],
        ],
      },
      secret,
    );
    const account = await call<Account>(session, 'login', { proof });
    return { session, account };
  }
  const ownerSession = (await login(alice)).session;
  await call(ownerSession, 'admin_users_add', { pubkey: admin, printers: ['office'], daily_jobs: 5, enabled: true });
  await call(ownerSession, 'admin_users_set_role', { pubkey: admin, admin: true });
  const adminSession = (await login(carol)).session;
  async function print(session: string, printer = 'office', options?: Record<string, unknown>) {
    const bytes = Buffer.from(`%PDF-1.4\n${crypto.randomUUID()}`);
    const id = crypto.randomUUID();
    await call(session, 'uploads_begin', {
      id,
      size: bytes.length,
      digest: createHash('sha256').update(bytes).digest('hex'),
    });
    await call(session, 'uploads_put', { id, pos: 0, data: bytes.toString('base64') });
    return call(session, 'jobs_submit', { id, printer, ...(options ? { options } : {}) });
  }
  return {
    portal,
    db,
    owner,
    ownerSession,
    adminSession,
    call,
    login,
    print,
    rejectNext: (on: boolean) => (reject = on),
    /** Hold `jobs_submit` at its capabilities lookup until the returned function runs. */
    hold: () => {
      let release!: () => void;
      gate = new Promise((resolve) => (release = resolve));
      return () => {
        gate = undefined;
        release();
      };
    },
  };
}

/** A fresh guest key, as the owner's app would generate it. */
function guest() {
  const secret = generateSecretKey();
  return { secret, pubkey: getPublicKey(secret) };
}

test('only the owner creates invites, with at least one limit within the maximums', async () => {
  const { call, ownerSession, adminSession, db } = await setup();
  const g = guest();
  const create = (session: string, args: Record<string, unknown>) =>
    call<{ account: Account }>(session, 'admin_invites_create', { pubkey: g.pubkey, printers: ['office'], ...args });
  await expect(create(adminSession, { max_jobs: 1 })).rejects.toThrow('Server owner required');
  await expect(create(ownerSession, {})).rejects.toThrow('An invite needs an expiry, a job limit or both');
  await expect(create(ownerSession, { expires: Date.now() - 1 })).rejects.toThrow('within 90 days');
  await expect(create(ownerSession, { expires: Date.now() + 91 * DAY })).rejects.toThrow('within 90 days');
  await expect(create(ownerSession, { max_jobs: 101 })).rejects.toThrow();
  await expect(create(ownerSession, { max_jobs: 0 })).rejects.toThrow();
  await expect(create(ownerSession, { max_jobs: 1, printers: [] })).rejects.toThrow('at least one printer');
  await expect(create(ownerSession, { max_jobs: 1, printers: ['nowhere'] })).rejects.toThrow('Unknown queue');
  expect(db.query('SELECT COUNT(*) n FROM users WHERE invite=1').get()).toEqual({ n: 0 });

  const expires = Date.now() + 7 * DAY;
  const { account } = await create(ownerSession, { printers: ['lab', 'office'], expires, max_jobs: 3, daily_jobs: 2 });
  expect(account).toMatchObject({
    pubkey: g.pubkey,
    admin: 0,
    owner: 0,
    enabled: 1,
    invite: 1,
    printers: 'office,lab',
    daily_jobs: 2,
    expires,
    max_jobs: 3,
    jobs_left: 3,
  });
  await expect(create(ownerSession, { max_jobs: 1 })).rejects.toThrow('Account already exists');
  await expect(call(ownerSession, 'admin_users_set_role', { pubkey: g.pubkey, admin: true })).rejects.toThrow(
    'guest account cannot be an administrator',
  );

  // The owner sees the invite fields; ordinary accounts have none set.
  const { users } = await call<{ users: Account[] }>(ownerSession, 'admin_users_list');
  expect(users.find((u) => u.pubkey === g.pubkey)).toMatchObject({ invite: 1, expires, max_jobs: 3, jobs_left: 3 });
  expect(users.find((u) => !u.invite)).toMatchObject({ expires: null, max_jobs: null, jobs_left: null });
  const { account: got } = await call<{ account: Account }>(ownerSession, 'admin_users_get', { pubkey: g.pubkey });
  expect(got.jobs_left).toBe(3);
});

test('a job cap counts every job but rejected ones, and refuses once used up', async () => {
  const { call, ownerSession, login, print, rejectNext } = await setup();
  const g = guest();
  await call(ownerSession, 'admin_invites_create', { pubkey: g.pubkey, printers: ['office'], max_jobs: 2 });
  const { session, account } = await login(g.secret);
  expect(account).toMatchObject({ invite: 1, max_jobs: 2, jobs_left: 2, expires: null });

  await print(session);
  rejectNext(true);
  expect(await print(session)).toMatchObject({ status: 'rejected' });
  rejectNext(false);
  const stats = await call<JobStats>(session, 'jobs_stats', { days: 1 });
  expect(stats.invite).toEqual({ expires: null, max_jobs: 2, jobs_left: 1 });
  await print(session);
  await expect(print(session)).rejects.toThrow('Invite used up');
  expect((await call<JobStats>(session, 'jobs_stats', { days: 1 })).invite?.jobs_left).toBe(0);
  // Still signed in: the guest can follow their jobs.
  expect((await call<{ jobs: unknown[] }>(session, 'jobs_list')).jobs).toHaveLength(3);
});

test('an invite stops at its expiry: login, sessions, and expire() disabling it', async () => {
  const { call, ownerSession, login, print, portal, db } = await setup();
  const g = guest();
  const start = Date.now();
  await call(ownerSession, 'admin_invites_create', {
    pubkey: g.pubkey,
    printers: ['office'],
    expires: start + 30 * 60_000,
  });
  const { session } = await login(g.secret);
  await print(session);
  expect((await call<JobStats>(session, 'jobs_stats', { days: 1 })).invite).toMatchObject({ max_jobs: null });

  setSystemTime(new Date(start + 31 * 60_000));
  // The session was bound only until the expiry; signing in again is refused by name.
  await expect(call(session, 'printers_list')).rejects.toThrow('Sign in again');
  await expect(login(g.secret)).rejects.toThrow('Invite expired');
  expect(db.query('SELECT enabled FROM users WHERE pubkey=?').get(g.pubkey)).toEqual({ enabled: 1 });
  portal.expire();
  expect(db.query('SELECT enabled, invite FROM users WHERE pubkey=?').get(g.pubkey)).toEqual({
    enabled: 0,
    invite: 1,
  });
  // The row, its job and the audit history stay.
  expect(db.query('SELECT COUNT(*) n FROM jobs WHERE owner=?').get(g.pubkey)).toEqual({ n: 1 });
  expect(db.query("SELECT COUNT(*) n FROM audit WHERE action='invite' AND target=?").get(g.pubkey)).toEqual({ n: 1 });
  // An ordinary account is untouched by expire().
  expect(db.query('SELECT COUNT(*) n FROM users WHERE enabled=1').get()).toEqual({ n: 2 });
});

test('the owner ends an invite early by disabling or removing it', async () => {
  const { call, ownerSession, login } = await setup();
  const g = guest();
  await call(ownerSession, 'admin_invites_create', { pubkey: g.pubkey, printers: ['office'], max_jobs: 5 });
  const { session } = await login(g.secret);
  await call(ownerSession, 'admin_users_update', { pubkey: g.pubkey, enabled: false });
  await expect(call(session, 'printers_list')).rejects.toThrow('Invite ended');
  await expect(login(g.secret)).rejects.toThrow('Invite ended');
  await call(ownerSession, 'admin_users_update', { pubkey: g.pubkey, enabled: true });
  const again = await login(g.secret);
  await call(ownerSession, 'admin_users_remove', { pubkey: g.pubkey });
  await expect(call(again.session, 'printers_list')).rejects.toThrow('Sign in again');
  await expect(login(g.secret)).rejects.toThrow('Account not enabled on this server');
});

test('invite audit rows are for the owner only', async () => {
  const { call, ownerSession, adminSession } = await setup();
  const g = guest();
  const expires = Date.now() + DAY;
  await call(ownerSession, 'admin_invites_create', { pubkey: g.pubkey, printers: ['office'], expires });
  const own = await call<{ entries: AuditEntry[] }>(ownerSession, 'admin_audit_list', { action: 'invite' });
  expect(own.entries).toHaveLength(1);
  expect(JSON.parse(own.entries[0]!.detail)).toEqual({
    printers: ['office'],
    daily_jobs: 10,
    expires,
    max_jobs: null,
  });
  const theirs = await call<{ entries: AuditEntry[] }>(adminSession, 'admin_audit_list');
  expect(theirs.entries.some((e) => e.action === 'invite')).toBe(false);
  // A delegated admin sees that an account is a guest, nothing more.
  const view = await call<{ users: { pubkey: string; invite: number }[] }>(adminSession, 'admin_printers_list');
  expect(view.users.find((u) => u.pubkey === g.pubkey)?.invite).toBe(1);
});

test('a database from before invites gains the columns and keeps its accounts', () => {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE users(pubkey TEXT PRIMARY KEY, admin INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1, printers TEXT NOT NULL DEFAULT '', daily_jobs INTEGER NOT NULL DEFAULT 10);
    CREATE TABLE jobs(id TEXT PRIMARY KEY,owner TEXT,printer TEXT,status TEXT,created INTEGER,cups_id INTEGER);`);
  const old = 'a'.repeat(64);
  db.run("INSERT INTO users(pubkey,printers) VALUES(?,'office')", [old]);
  const queue = {} as Queue;
  const portal = new Portal(db, ['office'], queue);
  const columns = db
    .query<{ name: string }, []>('PRAGMA table_info(users)')
    .all()
    .map((c) => c.name);
  expect(columns).toEqual(expect.arrayContaining(['invite', 'expires', 'max_jobs']));
  expect(portal.user(old)).toMatchObject({ invite: 0, expires: null, max_jobs: null, jobs_left: null, enabled: 1 });
  // Opening it again is a no-op.
  new Portal(db, ['office'], queue);
});

test('an invite ended while a job is being checked does not print it', async () => {
  const { call, ownerSession, login, print, hold } = await setup();
  const g = guest();
  await call(ownerSession, 'admin_invites_create', { pubkey: g.pubkey, printers: ['office'], max_jobs: 5 });
  const { session } = await login(g.secret);
  const release = hold();
  const pending = print(session, 'office', { copies: 1 });
  await Bun.sleep(10);
  await call(ownerSession, 'admin_users_update', { pubkey: g.pubkey, enabled: false });
  release();
  await expect(pending).rejects.toThrow('Invite ended');
});

test('an owner key that held an invite becomes a full account and never expires', async () => {
  const { portal, call, ownerSession } = await setup();
  const g = guest();
  await call(ownerSession, 'admin_invites_create', {
    pubkey: g.pubkey,
    printers: ['office'],
    expires: Date.now() + DAY,
  });
  portal.setOwner(g.pubkey);
  expect(portal.user(g.pubkey)).toMatchObject({ invite: 0, expires: null, max_jobs: null, admin: 1, owner: 1 });
  setSystemTime(new Date(Date.now() + 2 * DAY));
  portal.expire();
  expect(portal.user(g.pubkey)).toMatchObject({ enabled: 1 });
});

test('admin_users_list separates members from guests and counts active guests', async () => {
  const { call, ownerSession, print, login } = await setup();
  const soon = guest(),
    later = guest(),
    spent = guest(),
    ended = guest();
  await call(ownerSession, 'admin_invites_create', {
    pubkey: later.pubkey,
    printers: ['office'],
    expires: Date.now() + 5 * DAY,
  });
  await call(ownerSession, 'admin_invites_create', {
    pubkey: soon.pubkey,
    printers: ['office'],
    expires: Date.now() + DAY,
  });
  await call(ownerSession, 'admin_invites_create', { pubkey: spent.pubkey, printers: ['office'], max_jobs: 1 });
  await call(ownerSession, 'admin_invites_create', { pubkey: ended.pubkey, printers: ['office'], max_jobs: 3 });
  await print((await login(spent.secret)).session);
  await call(ownerSession, 'admin_users_update', { pubkey: ended.pubkey, enabled: false });

  type List = { users: Account[]; counts: { members: number; guests: number; active_guests: number } };
  const all = await call<List>(ownerSession, 'admin_users_list');
  expect(all.users).toHaveLength(6);
  expect(all.counts).toEqual({ members: 2, guests: 4, active_guests: 2 });

  const members = await call<List>(ownerSession, 'admin_users_list', { kind: 'members' });
  expect(members.users.every((u) => !u.invite)).toBe(true);
  expect(members.users).toHaveLength(2);

  const guests = await call<List>(ownerSession, 'admin_users_list', { kind: 'guests' });
  expect(guests.users.map((u) => u.pubkey).slice(0, 2)).toEqual([soon.pubkey, later.pubkey]);
  expect(new Set(guests.users.slice(2).map((u) => u.pubkey))).toEqual(new Set([spent.pubkey, ended.pubkey]));
  expect(guests.counts).toEqual(all.counts);
});
