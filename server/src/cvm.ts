import { McpServer } from '@contextvm/mcp-sdk/server/mcp.js';
import { verifyEvent } from 'nostr-tools/pure';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { CHUNK_BYTES, MAX_INVITE_JOBS, MAX_STATS_DAYS, PROOF_KIND } from '@print-portal/client/protocol';
import { parsePubkey } from '@print-portal/client/address';
import { errorText, who, type Portal } from './portal.ts';
import { VERSION } from './version.ts';

/** Errors a refusal throws on purpose; anything else is a bug worth a stack trace. */
const unexpected = (error: unknown) =>
  !(error instanceof Error) || ['TypeError', 'RangeError', 'ReferenceError', 'SyntaxError'].includes(error.name);

const role = (a: { owner?: number; admin?: number; invite?: number }) =>
  a.owner ? 'owner' : a.admin ? 'admin' : a.invite ? 'guest' : 'user';

const key = z.string().regex(/^[0-9a-f]{64}$/);
const id = z.string().uuid();
const proof = z.object({
  pubkey: key,
  id: key,
  kind: z.literal(PROOF_KIND),
  created_at: z.number().int(),
  tags: z.array(z.array(z.string().max(128)).max(2)).max(6),
  content: z.literal(''),
  sig: z.string().regex(/^[0-9a-f]{128}$/),
});

/**
 * Hooks into the transport's CEP-75 bindings, so signing out also ends them.
 * `index.ts` wires them to `NostrServerTransport`; tests pass fakes or none.
 */
export interface AuthHooks {
  /** End the CEP-75 binding of one transport (session) key. */
  endSession(transportKey: string): void;
  /** End every CEP-75 binding acting for a user. */
  endUser(pubkey: string): void;
}

export function makeServer(portal: Portal, serverKey: string, auth?: AuthHooks) {
  const server = new McpServer({ name: 'napplet-print-portal', version: VERSION });
  // Legacy logins (kind-21316 proof): session key -> user.
  const sessions = new Map<string, { user: string; expires: number }>();
  // CEP-75 bindings already logged, so each one is logged once: session key -> user.
  const announced = new Map<string, string>();
  const challenges = new Map<string, { nonce: string; expires: number }>();
  const active = new Set<Promise<object>>();
  let draining = false;
  function tool<S extends z.ZodRawShape>(
    name: string,
    shape: S,
    access: 'public' | 'user' | 'admin' | 'owner',
    run: (args: z.infer<z.ZodObject<S>>, actor: string) => object,
  ) {
    server.registerTool(name, { inputSchema: shape }, (async (
      args: z.infer<z.ZodObject<S>>,
      extra: { _meta?: Record<string, unknown> },
    ) => {
      const started = Date.now();
      let actor: string | undefined;
      try {
        if (draining) throw Error('Print server is shutting down');
        const session = key.parse(extra._meta?.clientPubkey);
        actor = session;
        if (access !== 'public') {
          // The transport strips any `authPubkey` a client sends and injects the
          // CEP-75 identity it verified (a bound user, or a direct identity).
          // Precedence: a CEP-75 binding to another identity, then a legacy
          // login, then the session key's own identity, so a direct identity
          // never overrides an explicit legacy login as someone else.
          const parsed = key.safeParse(extra._meta?.authPubkey);
          const authorized = parsed.success ? parsed.data : undefined;
          const binding = sessions.get(session);
          const legacy = binding && binding.expires > Date.now() ? binding.user : undefined;
          const viaCep75 = authorized !== undefined && (authorized !== session || !legacy);
          if (viaCep75) actor = authorized;
          else if (legacy) actor = legacy;
          else throw Error('Sign in again');
          const account = portal.user(actor);
          if (viaCep75 && announced.get(session) !== actor) {
            if (announced.size >= 4096) announced.clear();
            announced.set(session, actor);
            console.log(`Login: ${who(actor)} (${role(account)}, ${actor === session ? 'direct identity' : 'CEP-75'})`);
          }
          if (access === 'admin' && !account.admin) throw Error('Administrator required');
          if (access === 'owner' && !account.owner) throw Error('Server owner required');
        }
        const task = Promise.resolve(run(args, actor));
        active.add(task);
        try {
          const data = await task;
          // One line per chunk would bury everything else.
          if (name !== 'uploads_put') console.log(`${name} by ${who(actor)} (${Date.now() - started} ms)`);
          return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
        } finally {
          active.delete(task);
        }
      } catch (error) {
        const by = actor ? ` for ${who(actor)}` : '';
        if (unexpected(error)) console.error(`${name} failed${by}:`, error);
        else if (!(error as { logged?: boolean }).logged) console.log(`${name} refused${by}: ${errorText(error)}`);
        return {
          isError: true,
          content: [{ type: 'text', text: error instanceof Error ? error.message : 'Request failed' }],
        };
      }
    }) as never);
  }
  tool('auth_challenge', {}, 'public', (_, session) => {
    const now = Date.now();
    for (const [k, v] of challenges) if (v.expires <= now) challenges.delete(k);
    for (const [k, v] of sessions) if (v.expires <= now) sessions.delete(k);
    if (challenges.size >= 2048) throw Error('Too many pending logins');
    const nonce = randomBytes(32).toString('hex');
    challenges.set(session, { nonce, expires: now + 300_000 });
    return { session, challenge: nonce, server: serverKey };
  });
  tool('login', { proof }, 'public', ({ proof: event }, session) => {
    const pending = challenges.get(session);
    const tag = (name: string) => event.tags.find((t) => t[0] === name)?.[1];
    // The client only learns the proof was invalid; the operator sees which check failed.
    const problem = !pending
      ? 'no pending challenge'
      : pending.expires <= Date.now()
        ? 'challenge expired'
        : tag('challenge') !== pending.nonce
          ? 'wrong challenge'
          : tag('p') !== serverKey
            ? 'proof names another server'
            : tag('session') !== session
              ? 'wrong session'
              : tag('alt') !== 'Print Portal login'
                ? 'wrong alt tag'
                : Math.abs(Date.now() / 1000 - event.created_at) > 300
                  ? 'clock skew over 5 minutes'
                  : !verifyEvent(event)
                    ? 'bad signature'
                    : null;
    if (problem) {
      console.log(`Login refused for ${who(event.pubkey)}: ${problem}`);
      throw Object.assign(Error('Invalid login proof'), { logged: true });
    }
    challenges.delete(session);
    const user = portal.user(event.pubkey);
    // A session bound to an invite ends when the invite does.
    sessions.set(session, { user: user.pubkey, expires: Math.min(Date.now() + 3600_000, user.expires ?? Infinity) });
    console.log(`Login: ${who(user.pubkey)} (${role(user)})`);
    return user;
  });
  // The caller's account: how a CEP-75 client, which never calls `login`, learns its roles.
  tool('auth_account', {}, 'user', (_, actor) => portal.user(actor));
  tool('logout', {}, 'public', (_, session) => {
    const user = sessions.get(session)?.user ?? announced.get(session);
    if (user) console.log(`Logout: ${who(user)}`);
    sessions.delete(session);
    announced.delete(session);
    auth?.endSession(session);
    return {};
  });
  tool('printers_list', {}, 'user', async (_, actor) => {
    const printers = portal.queues.filter((q) => portal.user(actor).printers.split(',').includes(q));
    // A queue CUPS cannot describe right now is still listed; it just offers no settings.
    const [formats, options] = await Promise.all([
      Promise.all(printers.map((p) => portal.formats(p))),
      Promise.all(printers.map((p) => portal.capabilities(p).catch(() => null))), // capabilities() logs the failure
    ]);
    const byQueue = <T>(values: T[]) => Object.fromEntries(printers.map((p, i) => [p, values[i]]));
    return {
      printers,
      formats: byQueue(formats),
      options: byQueue(options),
      max_blob_bytes: portal.maxBlobBytes,
      max_pending_uploads: portal.maxPending,
    };
  });
  const blob = z
    .object({
      urls: z
        .array(
          z
            .string()
            .max(2048)
            .regex(/^(https:\/\/|blossom:)/),
        )
        .min(1)
        .max(5),
      sha256: key,
      key,
      iv: z.string().regex(/^[0-9a-f]{24}$/),
    })
    .strict();
  // The size limit for blobs is the operator's (`Portal.maxBlobBytes`); begin() checks it.
  tool('uploads_begin', { id, size: z.number().int().min(1), digest: key, blob: blob.optional() }, 'user', (a, u) =>
    portal.begin(u, a.id, a.size, a.digest, a.blob),
  );
  tool(
    'uploads_put',
    { id, pos: z.number().int().nonnegative(), data: z.string().max((4 * CHUNK_BYTES) / 3) },
    'user',
    (a, u) => {
      portal.put(u, a.id, a.pos, a.data);
      return {};
    },
  );
  const dimension = z.number().int().min(1).max(0x7fffffff);
  const keyword = z.string().max(64);
  const options = z
    .object({
      copies: z.number().int().optional(),
      media: keyword.optional(),
      mediaSize: z.object({ x: dimension, y: dimension }).strict().optional(),
      sides: keyword.optional(),
      color: keyword.optional(),
      orientation: z.number().int().optional(),
      scaling: keyword.optional(),
      numberUp: z.number().int().optional(),
      pages: z.string().max(200).optional(),
      borderless: z.boolean().optional(),
    })
    .strict();
  tool('jobs_submit', { id, printer: z.string().max(128), options: options.optional() }, 'user', (a, u) =>
    portal.submit(u, a.id, a.printer, a.options),
  );
  const paging = { offset: z.number().int().nonnegative().default(0) };
  for (const admin of [false, true]) {
    const prefix = admin ? 'admin_' : '';
    const access = admin ? 'admin' : 'user';
    if (admin) {
      tool(
        'admin_jobs_list',
        { ...paging, owner: key.optional(), printer: z.string().optional(), status: z.string().optional() },
        access,
        ({ offset, owner, printer, status }) => ({
          jobs: portal.db
            .query(
              `SELECT * FROM jobs WHERE
          (? IS NULL OR owner=?) AND (? IS NULL OR printer=?) AND (? IS NULL OR status=?)
          ORDER BY created DESC,id LIMIT 50 OFFSET ?`,
            )
            .all(
              owner ?? null,
              owner ?? null,
              printer ?? null,
              printer ?? null,
              status ?? null,
              status ?? null,
              offset,
            ),
        }),
      );
    } else {
      tool('jobs_list', paging, access, ({ offset }, u) => ({
        jobs: portal.db
          .query('SELECT * FROM jobs WHERE owner=? ORDER BY created DESC,id LIMIT 50 OFFSET ?')
          .all(u, offset),
      }));
    }
    for (const cancel of [false, true])
      tool(prefix + 'jobs_' + (cancel ? 'cancel' : 'get'), { id }, access, (a, u) =>
        portal.inspect(u, a.id, admin, cancel),
      );
  }
  tool('admin_printers_list', paging, 'admin', async ({ offset }, actor) => {
    const printers = await portal.printerStats();
    if (!portal.user(actor).admin) throw Error('Administrator required');
    return {
      printers,
      users: portal.db
        .query('SELECT pubkey,admin,owner,enabled,printers,invite FROM accounts ORDER BY pubkey LIMIT 50 OFFSET ?')
        .all(offset),
    };
  });
  const window = { days: z.number().int().min(1).max(MAX_STATS_DAYS).default(30) };
  tool('jobs_stats', window, 'user', ({ days }, u) => portal.jobStats(u, days));
  tool('admin_stats', window, 'admin', async ({ days }, actor) => {
    const stats = await portal.adminStats(days);
    if (!portal.user(actor).admin) throw Error('Administrator required');
    return stats;
  });
  const filter = z.string().max(128).optional();
  tool(
    'admin_audit_list',
    { ...paging, actor: filter, target: filter, action: z.string().max(32).optional() },
    'admin',
    ({ offset, actor, target, action }, u) => {
      let actorKey: string | undefined;
      if (actor !== undefined)
        try {
          actorKey = parsePubkey(actor);
        } catch {
          throw Error('Invalid actor: expected an npub, nprofile or 64-character hex public key');
        }
      // A target is an account key, or the job id of a `cancel`.
      let targetKey = target?.trim();
      if (targetKey !== undefined)
        try {
          targetKey = parsePubkey(targetKey);
        } catch {
          // Not a key: match it as written.
        }
      const owner = Boolean(portal.user(u).owner);
      return { entries: portal.auditList(offset, { actor: actorKey, target: targetKey, action }, owner) };
    },
  );
  tool('admin_printers_grant', { printer: z.string().max(128), pubkey: key, granted: z.boolean() }, 'admin', (a, u) => {
    portal.grant(u, a.printer, a.pubkey, a.granted);
    return {};
  });
  tool(
    'admin_users_list',
    { ...paging, kind: z.enum(['members', 'guests']).optional() },
    'owner',
    ({ offset, kind }) => ({
      queues: portal.queues,
      users: portal.accountPage(offset, kind),
      counts: portal.accountCounts(),
    }),
  );
  tool('admin_users_get', { pubkey: key }, 'owner', ({ pubkey }) => {
    const account = portal.db.query('SELECT * FROM accounts WHERE pubkey=?').get(pubkey);
    if (!account) throw Error('Unknown account');
    return { account, usage: { jobs_today: portal.jobsToday(pubkey) } };
  });
  const policy = {
    pubkey: key,
    printers: z.array(z.string().max(128)).max(128),
    daily_jobs: z.number().int().min(0).max(10000),
    enabled: z.boolean(),
  };
  tool('admin_users_add', policy, 'owner', (a, u) => {
    portal.edit(u, a.pubkey, { ...a, create: true });
    return {};
  });
  tool(
    'admin_users_update',
    {
      pubkey: key,
      printers: policy.printers.optional(),
      previous_printers: z.string().optional(),
      daily_jobs: policy.daily_jobs.optional(),
      enabled: policy.enabled.optional(),
    },
    'owner',
    (a, u) => {
      portal.edit(u, a.pubkey, a);
      return {};
    },
  );
  tool('admin_users_set_role', { pubkey: key, admin: z.boolean() }, 'owner', (a, u) => {
    portal.edit(u, a.pubkey, { admin: a.admin });
    return {};
  });
  // The client generates the guest's key and sends only its public key; the secret never reaches the server.
  tool(
    'admin_invites_create',
    {
      pubkey: key,
      printers: policy.printers,
      daily_jobs: policy.daily_jobs.optional(),
      expires: z.number().int().positive().optional(),
      max_jobs: z.number().int().min(1).max(MAX_INVITE_JOBS).optional(),
    },
    'owner',
    ({ pubkey, ...invite }, u) => ({ account: portal.createInvite(u, pubkey, invite) }),
  );
  tool('admin_users_remove', { pubkey: key }, 'owner', ({ pubkey }, actor) => {
    portal.remove(actor, pubkey);
    for (const [session, binding] of sessions) if (binding.user === pubkey) sessions.delete(session);
    for (const [session, user] of announced) if (user === pubkey) announced.delete(session);
    auth?.endUser(pubkey);
    return {};
  });
  return Object.assign(server, {
    async drain() {
      draining = true;
      await Promise.allSettled(active);
    },
  });
}
