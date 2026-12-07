// What the owner types into the "add an account" palette: a key in any common
// form, a NIP-05 address to look up, or a name to search among their follows.
import { parseNip05 } from '@print-portal/client/nip05';
import { parsePubkey } from '../../../../napplet/src/address';

export type AccountInput =
  | { kind: 'empty' }
  | { kind: 'pubkey'; pubkey: string }
  | { kind: 'nip05'; name: string; domain: string; address: string }
  | { kind: 'search'; query: string }
  | { kind: 'invalid'; message: string };

const KEY_PREFIX = /^(nostr:)?(npub1|nprofile1)/i;

/** Classify the palette text; never throws. */
export function parseAccountInput(input: string): AccountInput {
  const value = input.trim();
  if (!value) return { kind: 'empty' };
  const bare = value.replace(/^nostr:/i, '');
  if (KEY_PREFIX.test(value) || /^[0-9a-f]{64}$/i.test(bare)) {
    try {
      return { kind: 'pubkey', pubkey: parsePubkey(bare) };
    } catch {
      return { kind: 'invalid', message: 'That key does not decode. Check that it was copied whole.' };
    }
  }
  if (/^[0-9a-f]{40,}$/i.test(bare)) return { kind: 'invalid', message: 'A hex key has exactly 64 characters.' };
  if (value.includes('@') || /^[^\s]+\.[a-z]{2,}$/i.test(value)) {
    const address = parseNip05(value);
    if (address) {
      const shown = address.name === '_' ? address.domain : `${address.name}@${address.domain}`;
      return { kind: 'nip05', ...address, address: shown };
    }
    if (value.includes('@')) return { kind: 'invalid', message: 'That does not look like a name@domain address.' };
  }
  return { kind: 'search', query: value };
}

/** The key a NIP-05 address points at, from the domain's nostr.json. Throws a readable error. */
export async function resolveNip05(
  address: { name: string; domain: string },
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<string> {
  let res: Response;
  try {
    res = await fetcher(`https://${address.domain}/.well-known/nostr.json?name=${encodeURIComponent(address.name)}`, {
      signal,
      redirect: 'error',
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw Error(`Could not reach ${address.domain}`);
  }
  if (!res.ok) throw Error(`${address.domain} has no NIP-05 directory`);
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw Error(`${address.domain} answered with something other than JSON`);
  }
  const key = (json as { names?: Record<string, unknown> } | null)?.names?.[address.name];
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/i.test(key))
    throw Error(`${address.domain} lists no key for "${address.name}"`);
  return key.toLowerCase();
}

/** Whether `name` or `nip05` contains every word of `query` (case and accent insensitive). */
export function matchesQuery(query: string, ...fields: (string | undefined)[]) {
  const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const haystack = fold(fields.filter(Boolean).join(' '));
  return fold(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}
