// One signed-in PrintClient per saved server for the active account. Built
// lazily: a server is contacted only when a screen asks for it. Switching the
// account closes every connection; the next screen builds fresh ones.
import { bytesToHex } from 'nostr-tools/utils';
import { generateSecretKey } from 'nostr-tools/pure';
import { AUTHORIZATION_KIND, PrintClient, type LoginStep, type ProofSigner, type Transport } from '@print-portal/client';
import { nostrTransport } from '@print-portal/client/nostr';
import type { Account } from '@print-portal/client/protocol';
import type { ServerRef } from '@print-portal/client/address';
import { describeProblem, type Problem } from './errors';
import { CLIENT_NAME } from './nostr';
import { forgetSession, loadSession, saveSession, type SessionStorage } from './sessions';

export type ConnectionStatus = 'idle' | 'connecting' | 'signing' | 'verifying' | 'ready' | 'error';

const STATUS_LABELS: Record<ConnectionStatus, string> = {
  idle: 'Not connected',
  connecting: 'Connecting…',
  signing: 'Waiting for your signer…',
  verifying: 'Signing in…',
  ready: 'Connected',
  error: 'Problem',
};

/** A short label for a connection status. */
export function statusLabel(status: ConnectionStatus) {
  return STATUS_LABELS[status];
}

export interface Connection {
  /** The server's hex pubkey. */
  pubkey: string;
  status: ConnectionStatus;
  /** Set once signed in (status `ready`). */
  client?: PrintClient;
  /** The user's account on this server. */
  account?: Account;
  problem?: Problem;
}

/** The signed-in Nostr account the pool logs in as. */
export interface PoolUser {
  pubkey: string;
  signer: ProofSigner;
}

/** What hooks read: the signed-in user's pubkey and every connection by server pubkey. */
export interface PoolSnapshot {
  user?: string;
  connections: ReadonlyMap<string, Connection>;
}

/**
 * Opens a transport to a print server for `user`; tests pass an in-memory one.
 * The default (`sessionConnector`) turns on CEP-75 with `user.signer`, the same
 * signer the `PrintClient` gets, so background renewals count as pending signer
 * requests too, and reuses a stored session key across reloads.
 */
export type Connector = (server: ServerRef, user: PoolUser) => Transport | Promise<Transport>;

const STEP_STATUS: Record<LoginStep, ConnectionStatus> = {
  contact: 'connecting',
  sign: 'signing',
  verify: 'verifying',
};

/**
 * Runs once a login succeeds, before the connection counts as ready, so
 * `ready` means a tool call went through. The website loads `printers_list`
 * into the query cache here.
 */
export type AfterLogin = (client: PrintClient, server: string, user: string) => Promise<unknown>;

const defaultAfterLogin: AfterLogin = (client) => client.call('printers_list');

/**
 * The default connector: `nostrTransport` with CEP-75 through `user.signer`,
 * reusing the session key this browser stored for the server and account (see
 * `./sessions`) while its authorization lasts, so a reload signs in with no
 * prompt. Each authorization the signer signs for the key, the first or a
 * background renewal, stores the key with its `exp`; a `logout` call forgets it.
 * A key the server no longer binds (expired, ended, or a server restart) gets
 * `Sign in again`, and `PrintClient` authorizes the same key again.
 */
export function sessionConnector({
  open = nostrTransport,
  storage = localStorage,
}: { open?: typeof nostrTransport; storage?: SessionStorage } = {}): Connector {
  return async (server, user) => {
    const stored = loadSession(server.pubkey, user.pubkey, storage);
    const secret = stored?.secret ?? bytesToHex(generateSecretKey());
    let transport: Transport | undefined;
    const signer: ProofSigner = {
      getPublicKey: () => user.signer.getPublicKey(),
      async signEvent(template) {
        const signed = await user.signer.signEvent(template);
        const exp = Number(template.tags.find((tag) => tag[0] === 'exp')?.[1]);
        if (template.kind === AUTHORIZATION_KIND && Number.isFinite(exp)) {
          // Stored when signed, before the server accepts it: a refused key just
          // gets `Sign in again` after the next reload and is authorized again.
          const support = (await transport?.authorization?.()) ?? stored?.support ?? 'optional';
          saveSession(server.pubkey, user.pubkey, { secret, expires: exp, support }, storage);
        }
        return signed;
      },
    };
    const opened = await open(server, {
      clientName: CLIENT_NAME,
      sessionKey: secret,
      authorization: { signer, serverSupport: stored?.support },
    });
    transport = opened;
    return {
      ...opened,
      call(name, args, opts) {
        // Logging out ends the binding on the server: the key is no use any more.
        if (name === 'logout') forgetSession(server.pubkey, user.pubkey, storage);
        return opened.call(name, args, opts);
      },
    };
  };
}

const defaultConnector: Connector = (server, user) => sessionConnector()(server, user);

export class ConnectionPool {
  private connections = new Map<string, Connection>();
  /** The current sign-in attempt per server; a dropped or restarted one stops applying its results. */
  private attempts = new Map<string, object>();
  private snapshot: PoolSnapshot = { connections: new Map() };
  private listeners = new Set<() => void>();
  private user?: PoolUser;
  /** Bumped on every account switch so late logins from the old account are dropped. */
  private generation = 0;

  constructor(
    private readonly connector: Connector = defaultConnector,
    private readonly afterLogin: AfterLogin = defaultAfterLogin,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  get userPubkey() {
    return this.user?.pubkey;
  }

  /** Switch the account every connection signs in as; closes all connections when it changes. */
  setUser(user: PoolUser | undefined) {
    if (user?.pubkey === this.user?.pubkey) {
      this.user = user;
      return;
    }
    this.closeAll();
    this.user = user;
    this.generation++;
    this.emit();
  }

  /** Connect and sign in to `server` unless already connected, connecting or failed. */
  ensure(server: ServerRef) {
    if (!this.user || this.connections.has(server.pubkey)) return;
    void this.start(server);
  }

  /** Drop any connection to `server` and sign in again. */
  reconnect(server: ServerRef) {
    this.drop(server.pubkey);
    if (this.user) void this.start(server);
  }

  /** Close the connection to `pubkey`, if any. */
  drop(pubkey: string) {
    const conn = this.connections.get(pubkey);
    if (!conn) return;
    this.connections.delete(pubkey);
    this.attempts.delete(pubkey);
    void conn.client?.logout().catch(() => {});
    this.emit();
  }

  closeAll() {
    for (const conn of this.connections.values()) void conn.client?.logout().catch(() => {});
    this.connections.clear();
    this.attempts.clear();
    this.emit();
  }

  private async start(server: ServerRef) {
    const user = this.user;
    if (!user) return;
    const generation = this.generation;
    const pubkey = server.pubkey;
    const attempt = {};
    this.attempts.set(pubkey, attempt);
    const current = () => generation === this.generation && this.attempts.get(pubkey) === attempt;
    this.connections.set(pubkey, { pubkey, status: 'connecting' });
    this.emit();
    let transport: Transport | undefined;
    let client: PrintClient | undefined;
    try {
      transport = await this.connector(server, user);
      if (!current()) throw new Stale();
      client = new PrintClient(server, transport, user.signer);
      const account = await client.login((step) => {
        if (current()) this.update(pubkey, { status: STEP_STATUS[step] });
      });
      if (!current()) throw new Stale();
      await this.afterLogin(client, pubkey, user.pubkey);
      if (!current()) throw new Stale();
      this.update(pubkey, { status: 'ready', client, account });
    } catch (e) {
      if (client) void client.logout().catch(() => {});
      else void (async () => transport?.close?.())().catch(() => {});
      if (e instanceof Stale || !current()) return;
      this.update(pubkey, { status: 'error', problem: describeProblem(e) });
    }
  }

  private update(pubkey: string, change: Partial<Connection>) {
    const conn = this.connections.get(pubkey);
    if (!conn) return;
    this.connections.set(pubkey, { ...conn, ...change });
    this.emit();
  }

  private emit() {
    this.snapshot = { user: this.user?.pubkey, connections: new Map(this.connections) };
    for (const listener of this.listeners) listener();
  }
}

class Stale extends Error {}
