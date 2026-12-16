import { describe, expect, it } from 'vitest';
import {
  SESSION_MARGIN_SECONDS,
  SESSIONS_KEY,
  forgetSession,
  keepSessionsFor,
  loadSession,
  saveSession,
  type StoredSession,
} from './sessions';

const server = 'c'.repeat(64);
const other = 'b'.repeat(64);
const alice = 'a'.repeat(64);
const bob = 'e'.repeat(64);
const now = 1_800_000_000;
const session = (expires = now + 86_400): StoredSession => ({ secret: '1'.repeat(64), expires, support: 'optional' });

describe('stored session keys', () => {
  it('saves and loads one per server and account', () => {
    saveSession(server, alice, session(), localStorage, now);
    expect(loadSession(server, alice, localStorage, now)).toEqual(session());
    expect(loadSession(server, bob, localStorage, now)).toBeUndefined();
    expect(loadSession(other, alice, localStorage, now)).toBeUndefined();
    // A renewal moves the expiry.
    saveSession(server, alice, session(now + 2 * 86_400), localStorage, now);
    expect(loadSession(server, alice, localStorage, now)?.expires).toBe(now + 2 * 86_400);
  });

  it('does not reuse a key at or near its expiry', () => {
    saveSession(server, alice, session(now + SESSION_MARGIN_SECONDS + 10), localStorage, now);
    expect(loadSession(server, alice, localStorage, now)).toBeDefined();
    expect(loadSession(server, alice, localStorage, now + 11)).toBeUndefined();
    expect(loadSession(server, alice, localStorage, now + SESSION_MARGIN_SECONDS + 10)).toBeUndefined();
  });

  it('prunes expired entries when it writes', () => {
    saveSession(server, alice, session(now + 60), localStorage, now);
    saveSession(other, alice, session(), localStorage, now + 61);
    expect(Object.keys(JSON.parse(localStorage.getItem(SESSIONS_KEY)!))).toEqual([`${other}:${alice}`]);
    keepSessionsFor([alice], localStorage, now + 86_401);
    expect(localStorage.getItem(SESSIONS_KEY)).toBeNull();
  });

  it('forgets a key on logout and the keys of removed accounts', () => {
    saveSession(server, alice, session(), localStorage, now);
    saveSession(other, alice, session(), localStorage, now);
    saveSession(server, bob, session(), localStorage, now);
    forgetSession(server, alice, localStorage, now);
    expect(loadSession(server, alice, localStorage, now)).toBeUndefined();
    expect(loadSession(other, alice, localStorage, now)).toBeDefined();
    keepSessionsFor([bob], localStorage, now);
    expect(loadSession(other, alice, localStorage, now)).toBeUndefined();
    expect(loadSession(server, bob, localStorage, now)).toBeDefined();
  });

  it('ignores malformed storage', () => {
    localStorage.setItem(SESSIONS_KEY, 'not json');
    expect(loadSession(server, alice, localStorage, now)).toBeUndefined();
    localStorage.setItem(
      SESSIONS_KEY,
      JSON.stringify({ [`${server}:${alice}`]: { secret: 'nope', expires: now + 9999, support: 'optional' } }),
    );
    expect(loadSession(server, alice, localStorage, now)).toBeUndefined();
  });
});
