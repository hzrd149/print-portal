// Saved servers and their signed-in clients. See src/lib/connections.ts.
import { useContext, useEffect, useSyncExternalStore } from 'react';
import type { PrintClient } from '@print-portal/client/cvm';
import type { Account } from '../../../napplet/src/protocol';
import type { Connection, ConnectionStatus, PoolSnapshot, ServerPrinters } from '@/lib/connections';
import type { Problem } from '@/lib/errors';
import type { SavedServer } from '@/lib/servers';
import type { ServerRef } from '../../../napplet/src/address';
import { ServerContext, type ServerContextValue } from '@/providers/server-context';

export function useServerContext(): ServerContextValue {
  const value = useContext(ServerContext);
  if (!value) throw Error('Server hooks must be used inside <ServerProvider>');
  return value;
}

/** The saved servers, the active one, and the actions that change them. */
export function useServerList() {
  const { store, pool } = useServerContext();
  const { servers, active } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return {
    servers,
    active: servers.find((s) => s.pubkey === active),
    /** Parse an nprofile, npub, hex key or share link and save it. Throws a readable error. */
    add: (input: string | ServerRef, name?: string, activate?: boolean) => store.add(input, name, activate),
    rename: (pubkey: string, name: string) => store.rename(pubkey, name),
    remove: (pubkey: string) => {
      pool.drop(pubkey);
      store.remove(pubkey);
    },
    setActive: (pubkey: string) => store.setActive(pubkey),
  };
}

export interface ServerHandle {
  /** The saved server, or undefined when there is none. */
  server?: SavedServer;
  /** `idle` until a connection starts, and when nobody is signed in. */
  status: ConnectionStatus;
  /** The signed-in client, once `status` is `ready`. */
  client?: PrintClient;
  /** The user's account on this server (role flags, printer grants, quota). */
  account?: Account;
  /** `printers_list`, including `max_blob_bytes` and `max_pending_uploads`. */
  printers?: ServerPrinters;
  /** Why the connection failed, in kind words. */
  problem?: Problem;
  isAdmin: boolean;
  isOwner: boolean;
  /** The signed-in Nostr pubkey the connection belongs to. */
  user?: string;
  /** Start connecting now (pages using `useServer` connect on their own). */
  connect(): void;
  /** Reload `printers_list`. */
  refresh(): Promise<void>;
  /** Close and sign in again (after an error, or to pick up role changes). */
  reconnect(): void;
}

function usePool(): PoolSnapshot {
  const { pool } = useServerContext();
  return useSyncExternalStore(pool.subscribe, pool.getSnapshot);
}

function handle(
  ctx: ServerContextValue,
  server: SavedServer | undefined,
  conn: Connection | undefined,
  user: string | undefined,
): ServerHandle {
  return {
    server,
    status: conn?.status ?? 'idle',
    client: conn?.status === 'ready' ? conn.client : undefined,
    account: conn?.account,
    printers: conn?.printers,
    problem: conn?.problem,
    isAdmin: !!conn?.account?.admin,
    isOwner: !!conn?.account?.owner,
    user,
    connect: () => {
      if (server) ctx.pool.ensure(server);
    },
    refresh: () => (server ? ctx.pool.refresh(server.pubkey) : Promise.resolve()),
    reconnect: () => {
      if (server) ctx.pool.reconnect(server);
    },
  };
}

/** One saved server's connection, started on first use. */
export function useServerConnection(pubkey: string | undefined): ServerHandle {
  const ctx = useServerContext();
  const { servers } = useServerList();
  const snapshot = usePool();
  const server = servers.find((s) => s.pubkey === pubkey);
  useEffect(() => {
    if (server && snapshot.user) ctx.pool.ensure(server);
  }, [ctx.pool, server, snapshot.user]);
  return handle(ctx, server, pubkey ? snapshot.connections.get(pubkey) : undefined, snapshot.user);
}

/** The active server's connection. */
export function useServer(): ServerHandle {
  const { active } = useServerList();
  return useServerConnection(active?.pubkey);
}

/** Every saved server's connection, for views across servers (all jobs). Connects to each. */
export function useServerClients(): ServerHandle[] {
  const ctx = useServerContext();
  const { servers } = useServerList();
  const snapshot = usePool();
  useEffect(() => {
    if (!snapshot.user) return;
    for (const server of servers) ctx.pool.ensure(server);
  }, [ctx.pool, servers, snapshot.user]);
  return servers.map((s) => handle(ctx, s, snapshot.connections.get(s.pubkey), snapshot.user));
}

/** Connection states for every saved server without connecting (the servers page). */
export function useServerStatuses(): ServerHandle[] {
  const ctx = useServerContext();
  const { servers } = useServerList();
  const snapshot = usePool();
  return servers.map((s) => handle(ctx, s, snapshot.connections.get(s.pubkey), snapshot.user));
}
