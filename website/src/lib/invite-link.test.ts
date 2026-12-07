import { describe, expect, test } from 'vitest';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { serverAddress } from '@print-portal/client/address';
import { describeInvite, hasInviteKey, inviteLink, inviteState, parseInvite, WEB_APP_URL } from './invite-link';

const server = serverAddress({ pubkey: 'ab'.repeat(32), relays: ['wss://relay.example.com'] });

describe('invite links', () => {
  test('carry the key and server only in the fragment and parse back', () => {
    const secret = generateSecretKey();
    const owner = getPublicKey(generateSecretKey());
    const link = inviteLink({ secret, server, by: owner, name: ' Office\u0000 printer ' });
    const url = new URL(link);
    expect(`${url.origin}/`).toBe(WEB_APP_URL);
    expect(url.pathname).toBe('/invite');
    expect(url.search).toBe('');
    expect(url.hash).toMatch(/^#key=nsec1/);
    const parsed = parseInvite(url.hash);
    expect(parsed.secret).toEqual(secret);
    expect(parsed.pubkey).toBe(getPublicKey(secret));
    expect(parsed.server).toEqual({ pubkey: 'ab'.repeat(32), relays: ['wss://relay.example.com'] });
    expect(parsed.by).toBe(owner);
    expect(parsed.name).toBe('Office printer');
    expect(hasInviteKey(url.hash)).toBe(true);
  });

  test('respect a base path', () => {
    const link = inviteLink({ secret: generateSecretKey(), server }, 'https://example.com/portal');
    expect(link.startsWith('https://example.com/portal/invite#key=')).toBe(true);
  });

  test('refuse incomplete or damaged links', () => {
    expect(() => parseInvite('')).toThrow('incomplete');
    expect(() => parseInvite(`#server=${server}`)).toThrow('incomplete');
    expect(() => parseInvite(`#key=npub1xyz&server=${server}`)).toThrow('damaged key');
    const key = new URL(inviteLink({ secret: generateSecretKey(), server })).hash.split('&')[0];
    expect(() => parseInvite(`${key}&server=nprofile1nope`)).toThrow('no valid print server');
  });
});

describe('invite limits', () => {
  const now = Date.UTC(2026, 0, 1, 12);
  test('state follows expiry, the owner and the job cap', () => {
    expect(inviteState({ expires: now + 1, max_jobs: null, jobs_left: null }, now)).toBe('active');
    expect(inviteState({ expires: now, max_jobs: null, jobs_left: null }, now)).toBe('expired');
    expect(inviteState({ expires: null, max_jobs: 2, jobs_left: 0 }, now)).toBe('used up');
    expect(inviteState({ expires: null, max_jobs: 2, jobs_left: 1, enabled: 0 }, now)).toBe('ended');
  });
  test('describes what is left', () => {
    expect(describeInvite({ expires: null, max_jobs: 5, jobs_left: 3 }, now)).toBe('3 of 5 prints left');
    expect(describeInvite({ expires: now + 86_400_000, max_jobs: null, jobs_left: null }, now, 'en-US')).toMatch(
      /^Expires \w+, Jan [23]/,
    );
    expect(describeInvite({ expires: now - 1, max_jobs: 1, jobs_left: 1 }, now)).toBe('Expired');
  });
});
