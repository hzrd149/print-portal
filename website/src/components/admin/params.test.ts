import { describe, expect, it, vi } from 'vitest';
import { npubEncode } from 'nostr-tools/nip19';
import { cleanNip05 } from '@/hooks/useProfile';
import { keyParam, pageOffset, targetParam } from './params';
import { allAccountKeys, ACCOUNT_PAGE } from './useAccountKeys';

const KEY = 'a'.repeat(64);

describe('address bar parameters', () => {
  it('turns any offset into a whole, non-negative number', () => {
    expect(pageOffset('100')).toBe(100);
    expect(pageOffset('12.7')).toBe(12);
    expect(pageOffset('-5')).toBe(0);
    expect(pageOffset('abc')).toBe(0);
    expect(pageOffset('Infinity')).toBe(0);
    expect(pageOffset(null)).toBe(0);
    expect(pageOffset('1e12')).toBe(1_000_000);
  });

  it('keeps an owner key only when it decodes, as hex', () => {
    expect(keyParam(KEY.toUpperCase())).toBe(KEY);
    expect(keyParam(npubEncode(KEY))).toBe(KEY);
    expect(keyParam(`nostr:${npubEncode(KEY)}`)).toBe(KEY);
    expect(keyParam('bob')).toBeUndefined();
    expect(keyParam(null)).toBeUndefined();
  });

  it('keeps an audit target that is a key or a job id', () => {
    expect(targetParam(npubEncode(KEY))).toBe(KEY);
    expect(targetParam('0b6c1f0e-4f8e-4b1e-9d55-1f0b8c3c2a11')).toBe('0b6c1f0e-4f8e-4b1e-9d55-1f0b8c3c2a11');
    expect(targetParam('<script>')).toBeUndefined();
  });
});

describe('account keys for the pickers', () => {
  const page = (offset: number, count: number) => ({
    printers: [],
    users: Array.from({ length: count }, (_, i) => ({
      pubkey: (offset + i).toString(16).padStart(64, '0'),
      admin: 0,
      owner: 0,
      enabled: 1,
      printers: '',
    })),
  });

  it('pages until a short page', async () => {
    const call = vi.fn(async (offset: number) => page(offset, offset < 2 * ACCOUNT_PAGE ? ACCOUNT_PAGE : 7));
    const { keys, complete } = await allAccountKeys(call);
    expect(call.mock.calls.map(([o]) => o)).toEqual([0, 50, 100]);
    expect(keys).toHaveLength(107);
    expect(complete).toBe(true);
  });

  it('stops at the cap and says the list is cut short', async () => {
    const call = vi.fn(async (offset: number) => page(offset, ACCOUNT_PAGE));
    const { keys, complete } = await allAccountKeys(call, 120);
    expect(keys).toHaveLength(120);
    expect(complete).toBe(false);
  });
});

describe('NIP-05 claims', () => {
  it('strips control and format characters, and drops what is not an address', () => {
    expect(cleanNip05('Bob@Example.com')).toBe('bob@example.com');
    expect(cleanNip05('bob​@exa‮mple.com')).toBe('bob@example.com');
    expect(cleanNip05('not an address')).toBeUndefined();
    expect(cleanNip05(42)).toBeUndefined();
  });
});
