// Saved print servers: parsing what the user pastes, and a small store kept in
// localStorage (the list plus the active server). Pure apart from the storage
// it is given, so it is easy to test.
import { decode as decodeNip19 } from 'nostr-tools/nip19';
import { DEFAULT_RELAYS, HEX64, parseServerAddress, serverAddress, type ServerRef } from '@print-portal/client/address';
import { intentServer } from '../../../napplet/src/intent';

export const SERVERS_KEY = 'print-portal-web:servers';
export const ACTIVE_SERVER_KEY = 'print-portal-web:active-server';
export const MAX_SERVER_NAME = 60;

/** A print server the user saved in this browser. */
export interface SavedServer {
  pubkey: string;
  relays: string[];
  /** The user's name for it; '' until they give one. */
  name: string;
  /** When it was added, Unix milliseconds. */
  added: number;
}

export type ServerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const SERVER_ERROR = 'Enter a server nprofile, npub, hex key or a share link';

/** The server inside a share link: `?server=`, `#server=`, a `napplet:print/open` URI or a Kehto Paja intent link. */
function serverFromLink(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return;
  }
  if (url.protocol === 'napplet:') return intentServer({ server: url.searchParams.get('server') ?? '' });
  const fromParams = (params: URLSearchParams) => {
    const server = params.get('server');
    if (server) return server;
    const intent = params.get('intent');
    if (intent) return serverFromLink(intent);
  };
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  return fromParams(url.searchParams) ?? fromParams(hash);
}

/**
 * Turn what the user pasted into a server ref: an nprofile, an npub or a hex
 * key (both with the default ContextVM relays), optionally `nostr:`-prefixed,
 * or any share link that carries one.
 */
export function parseServerInput(input: string): ServerRef {
  let value = input.trim();
  if (!value) throw Error(SERVER_ERROR);
  if (/^(https?|napplet):/i.test(value)) {
    const inner = serverFromLink(value);
    if (!inner) throw Error('That link does not name a print server');
    value = inner.trim();
  }
  value = value.replace(/^nostr:/i, '');
  if (value.startsWith('npub1')) {
    try {
      const decoded = decodeNip19(value);
      if (decoded.type === 'npub') return { pubkey: decoded.data, relays: DEFAULT_RELAYS };
    } catch {
      // Fall through to the error below.
    }
    throw Error(SERVER_ERROR);
  }
  try {
    return parseServerAddress(value);
  } catch {
    throw Error(SERVER_ERROR);
  }
}

/** The server named by a `/connect` link's `?server=` or `#server=` parameter, or ''. */
export function connectTarget(search: string, hash: string) {
  const fromQuery = new URLSearchParams(search).get('server');
  const fromHash = new URLSearchParams(hash.replace(/^#/, '')).get('server');
  return (fromQuery ?? fromHash ?? '').trim();
}

/** A short label for a server without a name. */
export function defaultServerName(pubkey: string) {
  return `Server ${pubkey.slice(0, 6)}`;
}

export function serverLabel(server: Pick<SavedServer, 'pubkey' | 'name'>) {
  return server.name || defaultServerName(server.pubkey);
}

/** The server's copyable nprofile. */
export function serverNprofile(server: Pick<SavedServer, 'pubkey' | 'relays'>) {
  return serverAddress(server);
}

/** A link that opens this site, adds the server and opens the app. */
export function connectLink(server: Pick<SavedServer, 'pubkey' | 'relays'>, base = defaultBase()) {
  return `${base.replace(/\/?$/, '/')}connect#server=${serverNprofile(server)}`;
}

function defaultBase() {
  return typeof location === 'undefined' ? '/' : new URL(import.meta.env.BASE_URL, location.origin).href;
}

function isSavedServer(value: unknown): value is SavedServer {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<SavedServer>;
  return (
    typeof s.pubkey === 'string' &&
    HEX64.test(s.pubkey) &&
    Array.isArray(s.relays) &&
    s.relays.every((r) => typeof r === 'string') &&
    typeof s.name === 'string' &&
    typeof s.added === 'number'
  );
}

/** The saved list; anything malformed is dropped. */
export function loadServers(storage: ServerStorage): SavedServer[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SERVERS_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    return parsed.filter(isSavedServer).filter((s) => !seen.has(s.pubkey) && seen.add(s.pubkey));
  } catch {
    return [];
  }
}

/** Add a server, or update the relays of one already saved (keeping its name and place). */
export function addServer(list: SavedServer[], ref: ServerRef, name = '', now = Date.now()): SavedServer[] {
  const relays = ref.relays?.length ? [...ref.relays] : [...DEFAULT_RELAYS];
  const clean = cleanName(name);
  const existing = list.find((s) => s.pubkey === ref.pubkey);
  if (existing) return list.map((s) => (s.pubkey === ref.pubkey ? { ...s, relays, name: clean || s.name } : s));
  return [...list, { pubkey: ref.pubkey, relays, name: clean, added: now }];
}

export function renameServer(list: SavedServer[], pubkey: string, name: string): SavedServer[] {
  return list.map((s) => (s.pubkey === pubkey ? { ...s, name: cleanName(name) } : s));
}

export function removeServer(list: SavedServer[], pubkey: string): SavedServer[] {
  return list.filter((s) => s.pubkey !== pubkey);
}

function cleanName(name: string) {
  return name
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim()
    .slice(0, MAX_SERVER_NAME);
}

export interface ServerListState {
  servers: SavedServer[];
  /** The active server's pubkey, when there is one. */
  active?: string;
}

/**
 * The saved servers and the active one, persisted on every change, with a
 * `subscribe`/`getSnapshot` pair for `useSyncExternalStore`. Changes made in
 * another tab are picked up through the `storage` event.
 */
export class ServerStore {
  private state: ServerListState;
  private listeners = new Set<() => void>();

  constructor(private readonly storage: ServerStorage) {
    this.state = this.read();
  }

  getSnapshot = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1 && typeof window !== 'undefined') window.addEventListener('storage', this.onStorage);
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size && typeof window !== 'undefined') window.removeEventListener('storage', this.onStorage);
    };
  };

  private onStorage = (e: StorageEvent) => {
    if (e.key === SERVERS_KEY || e.key === ACTIVE_SERVER_KEY) this.set(this.read(), false);
  };

  /** Parse `input`, save the server (first saved one becomes active) and return it. */
  add(input: string | ServerRef, name = '', activate = false): SavedServer {
    const ref = typeof input === 'string' ? parseServerInput(input) : input;
    const servers = addServer(this.state.servers, ref, name);
    const active = activate || !this.state.active ? ref.pubkey : this.state.active;
    this.set({ servers, active });
    return servers.find((s) => s.pubkey === ref.pubkey)!;
  }

  rename(pubkey: string, name: string) {
    this.set({ ...this.state, servers: renameServer(this.state.servers, pubkey, name) });
  }

  remove(pubkey: string) {
    const servers = removeServer(this.state.servers, pubkey);
    const active = this.state.active === pubkey ? servers[0]?.pubkey : this.state.active;
    this.set({ servers, active });
  }

  setActive(pubkey: string) {
    if (!this.state.servers.some((s) => s.pubkey === pubkey)) return;
    this.set({ ...this.state, active: pubkey });
  }

  private read(): ServerListState {
    const servers = loadServers(this.storage);
    let active: string | undefined;
    try {
      active = this.storage.getItem(ACTIVE_SERVER_KEY) ?? undefined;
    } catch {
      active = undefined;
    }
    if (!servers.some((s) => s.pubkey === active)) active = servers[0]?.pubkey;
    return { servers, active };
  }

  private set(state: ServerListState, persist = true) {
    this.state = state;
    if (persist) {
      try {
        this.storage.setItem(SERVERS_KEY, JSON.stringify(state.servers));
        if (state.active) this.storage.setItem(ACTIVE_SERVER_KEY, state.active);
        else this.storage.removeItem(ACTIVE_SERVER_KEY);
      } catch (e) {
        console.warn('Could not save the server list', e);
      }
    }
    for (const listener of this.listeners) listener();
  }
}
