import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { Client } from '@contextvm/mcp-sdk/client/index.js';
import { InMemoryTransport } from '@contextvm/mcp-sdk/inMemory.js';
import { generateSecretKey, getPublicKey, finalizeEvent } from 'nostr-tools/pure';
import { npubEncode } from 'nostr-tools/nip19';
import { Portal, type Queue } from '../src/portal.ts';
import { makeServer } from '../src/cvm.ts';
import { PROOF_KIND, type AdminStats, type AuditEntry, type JobStats } from '../../napplet/src/protocol.ts';
import { NO_CAPABILITIES } from '../../napplet/src/print-options.ts';

const DAY = 86_400_000;
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** A portal with an owner (alice) and a plain user (bob), both signed in over InMemoryTransport. */
async function setup(maxPending?: number) {
  const db = new Database(':memory:');
  let cupsId = 0;
  const queue: Queue = {
    submit: async () => ++cupsId,
    formats: async () => [],
    capabilities: async () => ({ ...NO_CAPABILITIES, copies: 10 }),
    inspect: async () => ({ status: 'queued' }),
    finished: async () => new Map(),
  };
  const portal = new Portal(db, ['office', 'lab'], queue, null, maxPending);
  const alice = generateSecretKey(),
    bob = generateSecretKey(),
    serverKey = getPublicKey(generateSecretKey());
  const owner = getPublicKey(alice),
    user = getPublicKey(bob);
  portal.setOwner(owner);
  const server = makeServer(portal, serverKey);
  const client = new Client({ name: 'test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  async function call<T = Record<string, unknown>>(session: string, name: string, args: Record<string, unknown> = {}) {
    const r = await client.callTool({ name, arguments: args, _meta: { clientPubkey: session } });
    if (r.isError) throw Error(JSON.stringify(r.content));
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
    await call(session, 'login', { proof });
    return session;
  }
  const aliceSession = await login(alice);
  await call(aliceSession, 'admin_users_add', {
    pubkey: user,
    printers: ['office', 'lab'],
    daily_jobs: 5,
    enabled: true,
  });
  const bobSession = await login(bob);
  async function print(session: string, printer: string, options?: Record<string, unknown>) {
    const bytes = Buffer.from(`%PDF-1.4\n${crypto.randomUUID()}`);
    const id = crypto.randomUUID();
    await call(session, 'uploads_begin', {
      id,
      size: bytes.length,
      digest: createHash('sha256').update(bytes).digest('hex'),
    });
    await call(session, 'uploads_put', { id, pos: 0, data: bytes.toString('base64') });
    return call(session, 'jobs_submit', { id, printer, ...(options && { options }) });
  }
  const insertJob = (jobOwner: string, printer: string, status: string, created: number, options = '{}') =>
    db.run('INSERT INTO jobs(id,owner,printer,status,created,options) VALUES(?,?,?,?,?,?)', [
      crypto.randomUUID(),
      jobOwner,
      printer,
      status,
      created,
      options,
    ]);
  return {
    portal,
    db,
    owner,
    user,
    aliceSession,
    bobSession,
    call,
    print,
    insertJob,
    async [Symbol.asyncDispose]() {
      await client.close();
      await server.close();
      db.close();
    },
  };
}

test('the pending-upload cap comes from the configuration and printers_list reports it', async () => {
  await using t = await setup(2);
  expect((await t.call(t.bobSession, 'printers_list')).max_pending_uploads).toBe(2);
  const begin = () =>
    t.call(t.bobSession, 'uploads_begin', { id: crypto.randomUUID(), size: 10, digest: 'a'.repeat(64) });
  await begin();
  await begin();
  await expect(begin()).rejects.toThrow('Upload limit reached: at most 2 pending uploads');
  expect(new Portal(new Database(':memory:'), ['office'], {} as Queue).maxPending).toBe(3);
});

test('serve refuses a pending-upload cap outside 1 to 50', () => {
  const dir = mkdtempSync(join(tmpdir(), 'print-pending-'));
  const cli = [
    process.execPath,
    join(import.meta.dir, '../src/cli.ts'),
    'serve',
    'a'.repeat(64),
    '--printers',
    'office',
  ];
  const env = { ...process.env, DATA_DIR: dir, RELAYS: 'ws://127.0.0.1:9' };
  try {
    for (const [extra, variable] of [
      [['--max-pending', '51'], undefined],
      [[], '0'],
      [[], '2.5'],
    ] as const) {
      const result = Bun.spawnSync([...cli, ...extra], {
        env: { ...env, MAX_PENDING_UPLOADS: variable },
        timeout: 5000,
      });
      expect(result.exitCode).toBe(1);
      expect(result.stderr.toString()).toContain(
        'Set --max-pending or MAX_PENDING_UPLOADS to a whole number from 1 to 50',
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('jobs_stats reports the quota, a zero-filled daily series and totals over the window', async () => {
  await using t = await setup();
  const now = Date.now();
  await t.print(t.bobSession, 'office', { copies: 3 });
  await t.print(t.bobSession, 'lab');
  t.insertJob(t.user, 'office', 'rejected', now);
  t.insertJob(t.user, 'office', 'completed', now - DAY, '{"copies":2}');
  t.insertJob(t.user, 'lab', 'failed', now - 40 * DAY);
  t.insertJob(t.owner, 'office', 'completed', now);

  const stats = await t.call<JobStats>(t.bobSession, 'jobs_stats', { days: 7 });
  expect(stats).toMatchObject({ today: 2, daily_jobs: 5, remaining: 3 });
  expect(stats.days).toHaveLength(7);
  expect(stats.days.at(-1)).toEqual({ day: utcDay(now), jobs: 2, copies: 4 });
  expect(stats.days.at(-2)).toEqual({ day: utcDay(now - DAY), jobs: 1, copies: 2 });
  expect(stats.days[0]).toEqual({ day: utcDay(now - 6 * DAY), jobs: 0, copies: 0 });
  expect(stats.by_status).toEqual({ accepted: 2, completed: 1, rejected: 1 });
  expect(stats.by_printer).toEqual({ lab: 1, office: 3 });

  const wide = await t.call<JobStats>(t.bobSession, 'jobs_stats');
  expect(wide.days).toHaveLength(30);
  expect((await t.call<JobStats>(t.bobSession, 'jobs_stats', { days: 365 })).by_status.failed).toBe(1);
  await expect(t.call(t.bobSession, 'jobs_stats', { days: 366 })).rejects.toThrow();
  await expect(t.call(t.bobSession, 'jobs_stats', { days: 0 })).rejects.toThrow();
  await expect(t.call(getPublicKey(generateSecretKey()), 'jobs_stats')).rejects.toThrow('Sign in again');
});

test('admin_stats summarizes queues, accounts and usage; only admins may call it', async () => {
  await using t = await setup();
  const now = Date.now();
  await expect(t.call(t.bobSession, 'admin_stats')).rejects.toThrow('Administrator required');
  await t.print(t.bobSession, 'office', { copies: 2 });
  t.insertJob(t.user, 'lab', 'completed', now - DAY);
  t.insertJob(t.owner, 'office', 'completed', now - 2 * DAY);
  t.insertJob(t.owner, 'office', 'rejected', now);
  t.insertJob(t.owner, 'retired', 'queued', now - 100 * DAY);
  await t.call(t.aliceSession, 'admin_users_add', {
    pubkey: getPublicKey(generateSecretKey()),
    printers: [],
    daily_jobs: 1,
    enabled: false,
  });

  const stats = await t.call<AdminStats>(t.aliceSession, 'admin_stats', { days: 3 });
  expect(stats.printers).toEqual([
    { name: 'office', active: 1, today: 1 },
    { name: 'lab', active: 0, today: 0 },
  ]);
  // A job on a queue no longer configured still counts as active.
  expect(stats).toMatchObject({ active: 2, today: 1, accounts: { total: 3, enabled: 2, admins: 1 } });
  expect(stats.days.map((d) => d.jobs)).toEqual([1, 1, 1]);
  expect(stats.days.at(-1)).toEqual({ day: utcDay(now), jobs: 1, copies: 2 });
  expect(stats.by_status).toEqual({ accepted: 1, completed: 2, rejected: 1 });
  expect(stats.top_users).toEqual([
    { pubkey: t.user, jobs: 2 },
    { pubkey: t.owner, jobs: 1 },
  ]);

  // A delegated admin may read it too.
  await t.call(t.aliceSession, 'admin_users_set_role', { pubkey: t.user, admin: true });
  expect((await t.call<AdminStats>(t.bobSession, 'admin_stats')).days).toHaveLength(30);
});

test('admin_audit_list pages newest first and filters by actor, target and action', async () => {
  await using t = await setup();
  await expect(t.call(t.bobSession, 'admin_audit_list')).rejects.toThrow('Administrator required');
  const grant = (granted: boolean) =>
    t.call(t.aliceSession, 'admin_printers_grant', { printer: 'lab', pubkey: t.user, granted });
  await grant(false);
  await grant(true);
  const job = await t.print(t.bobSession, 'office');
  await t.call(t.aliceSession, 'admin_jobs_cancel', { id: job.id });

  const list = async (args: Record<string, unknown> = {}) =>
    (await t.call<{ entries: AuditEntry[] }>(t.aliceSession, 'admin_audit_list', args)).entries;
  const all = await list();
  expect(all.map((e) => e.action)).toEqual(['cancel', 'grant', 'revoke', 'account']);
  expect(all[0]).toEqual({
    id: expect.any(Number),
    actor: t.owner,
    action: 'cancel',
    target: job.id as string,
    detail: 'queued',
    created: expect.any(Number),
  });
  expect(all[1]).toMatchObject({ target: t.user, detail: 'lab' });
  expect(JSON.parse(all[3].detail).change).toMatchObject({ create: true, pubkey: t.user });
  expect(all.map((e) => e.id)).toEqual([...all.map((e) => e.id)].sort((a, b) => b - a));

  expect((await list({ action: 'grant' })).map((e) => e.action)).toEqual(['grant']);
  expect((await list({ target: npubEncode(t.user) })).map((e) => e.action)).toEqual(['grant', 'revoke', 'account']);
  expect((await list({ target: job.id })).map((e) => e.action)).toEqual(['cancel']);
  expect(await list({ actor: t.user })).toEqual([]);
  expect(await list({ actor: npubEncode(t.owner) })).toHaveLength(4);
  expect(await list({ offset: 3 })).toHaveLength(1);
  await expect(list({ actor: 'nobody' })).rejects.toThrow('Invalid actor');

  for (let i = 0; i < 60; i++) await grant(i % 2 === 0 ? false : true);
  expect(await list()).toHaveLength(50);
  expect(await list({ offset: 50 })).toHaveLength(14);

  // A delegated admin never sees account rows, which carry quotas and removed keys.
  await t.call(t.aliceSession, 'admin_users_set_role', { pubkey: t.user, admin: true });
  const delegated = async (args: Record<string, unknown> = {}) =>
    (await t.call<{ entries: AuditEntry[] }>(t.bobSession, 'admin_audit_list', args)).entries;
  expect(await delegated({ action: 'account' })).toEqual([]);
  expect((await delegated({ offset: 50 })).map((e) => e.action)).not.toContain('account');
  expect((await list({ action: 'account' })).length).toBe(2);
});
