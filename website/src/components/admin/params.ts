// Search parameters from the address bar are user input: normalize them before
// they reach a tool call or a query key.
import { parsePubkey } from '../../../../napplet/src/address';

/** The most a page offset may be; far past any real list. */
const MAX_OFFSET = 1_000_000;

/** A whole, non-negative page offset; anything else is 0. */
export function pageOffset(value: string | null) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_OFFSET) : 0;
}

/** A pubkey in any common form as hex, or undefined when it does not decode. */
export function keyParam(value: string | null) {
  if (!value) return undefined;
  try {
    return parsePubkey(value.trim().replace(/^nostr:/i, ''));
  } catch {
    return undefined;
  }
}

/** An audit target: a pubkey (as hex) or a job id; undefined otherwise. */
export function targetParam(value: string | null) {
  if (!value) return undefined;
  return keyParam(value) ?? (/^[0-9a-zA-Z-]{1,64}$/.test(value) ? value : undefined);
}
