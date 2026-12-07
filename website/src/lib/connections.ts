// One signed-in PrintClient per saved server for the active account. Built
// lazily: a server is contacted only when a screen asks for it. Switching the
// account closes every connection; the next screen builds fresh ones.
import { connectNostr, PrintClient, type Link, type LoginStep, type ProofSigner } from '@print-portal/client/cvm';
import type { PrintCapabilities } from '../../../napplet/src/print-options';
import { DEFAULT_MAX_PENDING_UPLOADS, type Account } from '../../../napplet/src/protocol';
import type { ServerRef } from '../../../napplet/src/address';
import { describeProblem, type Problem } from './errors';
import { CLIENT_NAME } from './nostr';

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

/** `printers_list`, as the server returns it, with defaults for older servers. */
export interface ServerPrinters {
  printers: string[];
  formats: Record<string, string[]>;
  options: Record<string, PrintCapabilities | null>;
  /** Largest blob document the server downloads; 0 = no downloads. */
  max_blob_bytes: number;
  /** Unfinished uploads the user may hold at once. */
  max_pending_uploads: number;
}

export interface Connection {
  /** The server's hex pubkey. */
  pubkey: string;
  status: ConnectionStatus;
  /** Set once signed in (status `ready`). */
  client?: PrintClient;
  /** The user's account on this server. */
  account?: Account;
  printers?: ServerPrinters;
  problem?: Problem;
  /** When `printers` last loaded, Unix milliseconds. */
  updated?: number;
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

export type Connector = (server: ServerRef) => Promise<Link>;

const STEP_STATUS: Record<LoginStep, ConnectionStatus> = {
  contact: 'connecting',
  sign: 'signing',
  verify: 'verifying',
};

export async function fetchPrinters(client: PrintClient): Promise<ServerPrinters> {
  const list = await client.call<Partial<ServerPrinters> & { printers: string[] }>('printers_list');
  return {
    printers: list.printers,
    formats: list.formats ?? {},
    options: list.options ?? {},
    max_blob_bytes: list.max_blob_bytes ?? 0,
    max_pending_uploads: list.max_pending_uploads ?? DEFAULT_MAX_PENDING_UPLOADS,
  };
}

const defaultConnector: Connector = (server) => connectNostr(server, { clientName: CLIENT_NAME });

export class ConnectionPool {
  private connections = new Map<string, Connection>();
  /** The current sign-in attempt per server; a dropped or restarted one stops applying its results. */
  private attempts = new Map<string, object>();
  private snapshot: PoolSnapshot = { connections: new Map() };
  private listeners = new Set<() => void>();
  private user?: PoolUser;
  /** Bumped on every account switch so late logins from the old account are dropped. */
  private generation = 0;

  constructor(private readonly connector: Connector = defaultConnector) {}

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

  /** Reload `printers_list` (queues, formats, options and limits). */
  async refresh(pubkey: string) {
    const conn = this.connections.get(pubkey);
    if (!conn?.client) return;
    const printers = await fetchPrinters(conn.client);
    if (this.connections.get(pubkey)?.client !== conn.client) return;
    this.update(pubkey, { printers, account: conn.client.account ?? conn.account, updated: Date.now() });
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
    let link: Link | undefined;
    let client: PrintClient | undefined;
    try {
      link = await this.connector(server);
      if (!current()) throw new Stale();
      client = new PrintClient(server, link, user.signer);
      const account = await client.login((step) => {
        if (current()) this.update(pubkey, { status: STEP_STATUS[step] });
      });
      if (!current()) throw new Stale();
      const printers = await fetchPrinters(client);
      if (!current()) throw new Stale();
      this.update(pubkey, { status: 'ready', client, account, printers, updated: Date.now() });
    } catch (e) {
      if (client) void client.logout().catch(() => {});
      else void link?.close().catch(() => {});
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
