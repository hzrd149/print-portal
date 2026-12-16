// CEP-75 sign-ins that survive a page reload. The print server binds a CVM
// session key to the user (one kind-27519 authorization) until the
// authorization's `exp`, a logout or a server restart. Keeping that session
// key in localStorage, per server and account, lets the next page load connect
// with the same key and sign in with no signer prompt.
//
// The stored secret is only a session key: it is not the user's key, and the
// server grants it at most 24 hours (`maxLifetimeSeconds`). The website already
// keeps private-key accounts in localStorage, so this adds no weaker storage.
// Entries are dropped at expiry, on logout, and when the account is removed.
// The napplet (no web storage) and the gateway keep nothing like this.
//
// Pure apart from the storage and clock it is given, so it is easy to test.
import { HEX64 } from '@print-portal/client/address';

export const SESSIONS_KEY = 'print-portal-web:sessions';

/** An entry this close to its expiry is not reused: a fresh key signs in instead. */
export const SESSION_MARGIN_SECONDS = 300;

export type SessionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** A session key the server bound to an account. */
export interface StoredSession {
  /** The session key's secret, hex. */
  secret: string;
  /** When the authorization expires (its `exp`), Unix seconds. */
  expires: number;
  /**
   * The server's CEP-75 advertisement: a server announces it only in its first
   * reply to a session key, so a reused key does not hear it again.
   */
  support: 'required' | 'optional';
}

type Sessions = Record<string, StoredSession>;

const nowSeconds = () => Math.floor(Date.now() / 1000);

const entryKey = (server: string, user: string) => `${server}:${user}`;

function isSession(value: unknown): value is StoredSession {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.secret === 'string' &&
    HEX64.test(v.secret) &&
    typeof v.expires === 'number' &&
    Number.isFinite(v.expires) &&
    (v.support === 'required' || v.support === 'optional')
  );
}

/** Every valid, unexpired entry. */
function read(storage: SessionStorage, now: number): Sessions {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SESSIONS_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const sessions: Sessions = {};
    for (const [key, value] of Object.entries(parsed)) if (isSession(value) && value.expires > now) sessions[key] = value;
    return sessions;
  } catch {
    return {};
  }
}

function write(storage: SessionStorage, sessions: Sessions) {
  try {
    if (Object.keys(sessions).length) storage.setItem(SESSIONS_KEY, JSON.stringify(sessions));
    else storage.removeItem(SESSIONS_KEY);
  } catch {
    // Storage full or blocked: the next load just signs in again.
  }
}

/** The session key bound for `user` on `server`, unless it expires within `SESSION_MARGIN_SECONDS`. */
export function loadSession(
  server: string,
  user: string,
  storage: SessionStorage = localStorage,
  now = nowSeconds(),
): StoredSession | undefined {
  const session = read(storage, now)[entryKey(server, user)];
  return session && session.expires - SESSION_MARGIN_SECONDS > now ? session : undefined;
}

/** Remember a session key (also after a renewal moved its expiry); prunes expired entries. */
export function saveSession(
  server: string,
  user: string,
  session: StoredSession,
  storage: SessionStorage = localStorage,
  now = nowSeconds(),
) {
  const sessions = read(storage, now);
  if (session.expires > now) sessions[entryKey(server, user)] = session;
  else delete sessions[entryKey(server, user)];
  write(storage, sessions);
}

/** Forget the session key for `user` on `server` (after a logout ended its binding). */
export function forgetSession(server: string, user: string, storage: SessionStorage = localStorage, now = nowSeconds()) {
  const sessions = read(storage, now);
  delete sessions[entryKey(server, user)];
  write(storage, sessions);
}

/** Keep only the entries of `users` (the accounts still in this browser), dropping expired ones too. */
export function keepSessionsFor(users: Iterable<string>, storage: SessionStorage = localStorage, now = nowSeconds()) {
  const keep = new Set(users);
  const sessions = read(storage, now);
  for (const key of Object.keys(sessions)) if (!keep.has(key.slice(key.indexOf(':') + 1))) delete sessions[key];
  write(storage, sessions);
}
