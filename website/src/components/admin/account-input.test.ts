import { describe, expect, it } from 'vitest';
import { nprofileEncode, npubEncode } from 'nostr-tools/nip19';
import { matchesQuery, parseAccountInput, resolveNip05 } from './account-input';
import { accountProtections, canEditGrants } from './policy';

const key = 'ab'.repeat(32);

describe('parseAccountInput', () => {
  it('accepts a key in every common form', () => {
    for (const text of [
      key,
      key.toUpperCase(),
      npubEncode(key),
      `nostr:${npubEncode(key)}`,
      nprofileEncode({ pubkey: key, relays: ['wss://relay.example.com'] }),
      `  ${npubEncode(key)}\n`,
    ])
      expect(parseAccountInput(text)).toEqual({ kind: 'pubkey', pubkey: key });
  });

  it('flags broken keys instead of searching for them', () => {
    expect(parseAccountInput(npubEncode(key).slice(0, -3)).kind).toBe('invalid');
    expect(parseAccountInput(key.slice(0, 60)).kind).toBe('invalid');
  });

  it('recognizes NIP-05 addresses', () => {
    expect(parseAccountInput('Bob@Example.com')).toEqual({
      kind: 'nip05',
      name: 'bob',
      domain: 'example.com',
      address: 'bob@example.com',
    });
    expect(parseAccountInput('example.com')).toMatchObject({ kind: 'nip05', name: '_', address: 'example.com' });
    expect(parseAccountInput('bob@').kind).toBe('invalid');
  });

  it('treats anything else as a name search', () => {
    expect(parseAccountInput('')).toEqual({ kind: 'empty' });
    expect(parseAccountInput('  Alice Liddell ')).toEqual({ kind: 'search', query: 'Alice Liddell' });
    expect(parseAccountInput('npc')).toEqual({ kind: 'search', query: 'npc' });
  });
});

describe('resolveNip05', () => {
  const reply = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

  it('returns the listed key, lower-cased', async () => {
    const calls: string[] = [];
    const fetcher = (async (url: string) => {
      calls.push(url);
      return { ok: true, json: async () => ({ names: { bob: key.toUpperCase() } }) };
    }) as unknown as typeof fetch;
    expect(await resolveNip05({ name: 'bob', domain: 'example.com' }, fetcher)).toBe(key);
    expect(calls).toEqual(['https://example.com/.well-known/nostr.json?name=bob']);
  });

  it('explains what went wrong', async () => {
    const at = { name: 'bob', domain: 'example.com' };
    await expect(resolveNip05(at, reply({ names: {} }))).rejects.toThrow('lists no key for "bob"');
    await expect(resolveNip05(at, reply({ names: { bob: 'nope' } }))).rejects.toThrow('lists no key');
    await expect(resolveNip05(at, reply(null, false))).rejects.toThrow('has no NIP-05 directory');
    await expect(
      resolveNip05(at, (async () => Promise.reject(Error('offline'))) as unknown as typeof fetch),
    ).rejects.toThrow('Could not reach example.com');
  });
});

describe('matchesQuery', () => {
  it('matches every word, ignoring case and accents', () => {
    expect(matchesQuery('ali lid', 'Alice Liddell')).toBe(true);
    expect(matchesQuery('zoe', 'Zoë')).toBe(true);
    expect(matchesQuery('bob', 'Alice', 'bob@example.com')).toBe(true);
    expect(matchesQuery('carol', 'Alice')).toBe(false);
  });
});

describe('owner protections', () => {
  it('never lets the owner be disabled, demoted or removed', () => {
    expect(accountProtections({ owner: 1 })).toEqual({ canDisable: false, canDemote: false, canRemove: false });
    expect(accountProtections({ owner: 0 })).toEqual({ canDisable: true, canDemote: true, canRemove: true });
  });

  it("lets only the owner change the owner's grants", () => {
    expect(canEditGrants({ owner: 1 }, false)).toBe(false);
    expect(canEditGrants({ owner: 1 }, true)).toBe(true);
    expect(canEditGrants({ owner: 0 }, false)).toBe(true);
  });
});
