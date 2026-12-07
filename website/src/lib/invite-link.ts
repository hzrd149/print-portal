// One-off invite links: `<web app>invite#key=<nsec>&server=<nprofile>`, with
// an optional `by` (the inviter's npub) and `name` (the inviter's label for the
// server). The secret rides in the fragment, so it never reaches a web server,
// its logs or a Referer. The link carries no limits: the server is the source
// of truth. Pure, so the website, the napplet and tests share it.
import { decode as decodeNip19, nsecEncode, npubEncode } from 'nostr-tools/nip19';
import { getPublicKey } from 'nostr-tools/pure';
import { parseServerAddress, type ServerRef } from '@print-portal/client/address';
import type { Account } from '@print-portal/client/protocol';

/** The canonical web app that opens invite links. Builds may override it. */
export const WEB_APP_URL = 'https://print-portal.ink/';
/** Longest server label an invite link carries. */
export const MAX_INVITE_NAME = 60;

export interface InviteLinkInput {
  /** The guest's secret key (32 bytes). */
  secret: Uint8Array;
  /** The server's nprofile (or hex pubkey). */
  server: string;
  /** The inviter's hex pubkey, shown to the guest. */
  by?: string;
  /** The inviter's name for the server, shown to the guest. */
  name?: string;
}

const cleanName = (name: string) =>
  name
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim()
    .slice(0, MAX_INVITE_NAME);

/** The invite link under `base` (the web app's root URL). */
export function inviteLink(input: InviteLinkInput, base = WEB_APP_URL): string {
  parseServerAddress(input.server);
  const params = new URLSearchParams({ key: nsecEncode(input.secret), server: input.server });
  if (input.by) params.set('by', npubEncode(input.by));
  const name = input.name && cleanName(input.name);
  if (name) params.set('name', name);
  const url = new URL('invite', base.replace(/\/?$/, '/'));
  return `${url.origin}${url.pathname}#${params.toString()}`;
}

export interface ParsedInvite {
  secret: Uint8Array;
  /** The guest's hex pubkey. */
  pubkey: string;
  server: ServerRef;
  /** The server address as the link gave it. */
  address: string;
  /** The inviter's hex pubkey, as the link claims it (untrusted). */
  by?: string;
  /** The inviter's label for the server (untrusted). */
  name?: string;
}

/** Read an invite from a URL fragment (`#key=…&server=…`). Throws a readable error. */
export function parseInvite(hash: string): ParsedInvite {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const key = params.get('key')?.trim();
  const address = params
    .get('server')
    ?.trim()
    .replace(/^nostr:/, '');
  if (!key || !address) throw Error('This invite link is incomplete. Ask for the whole link again.');
  let secret: Uint8Array;
  try {
    const decoded = decodeNip19(key);
    if (decoded.type !== 'nsec') throw Error();
    secret = decoded.data;
    getPublicKey(secret); // a zero or out-of-range scalar throws here
  } catch {
    throw Error('This invite link has a damaged key. Ask for the whole link again.');
  }
  let server: ServerRef;
  try {
    server = parseServerAddress(address);
  } catch {
    throw Error('This invite link names no valid print server.');
  }
  let by: string | undefined;
  try {
    const decoded = decodeNip19(params.get('by') ?? '');
    if (decoded.type === 'npub') by = decoded.data;
  } catch {
    // Optional and informational.
  }
  const name = cleanName(params.get('name') ?? '') || undefined;
  return { secret, pubkey: getPublicKey(secret), server, address, by, name };
}

/** Whether a fragment looks like an invite (carries a `key`). */
export const hasInviteKey = (hash: string) => new URLSearchParams(hash.replace(/^#/, '')).has('key');

export type InviteState = 'active' | 'expired' | 'used up' | 'ended';
type InviteFields = Pick<Account, 'expires' | 'max_jobs' | 'jobs_left'> & { enabled?: number };

/** Where an invite stands now. */
export function inviteState(invite: InviteFields, now = Date.now()): InviteState {
  if (invite.expires != null && invite.expires <= now) return 'expired';
  if (invite.enabled === 0) return 'ended';
  if (invite.jobs_left === 0) return 'used up';
  return 'active';
}

/** "3 of 5 prints left · expires Fri, Dec 11, 5:00 PM", for guests and the owner alike. */
export function describeInvite(invite: InviteFields, now = Date.now(), locale?: string): string {
  const state = inviteState(invite, now);
  if (state === 'expired') return 'Expired';
  if (state === 'ended') return 'Ended by the owner';
  const parts: string[] = [];
  if (invite.max_jobs != null) {
    const left = invite.jobs_left ?? invite.max_jobs;
    parts.push(`${left} of ${invite.max_jobs} print${invite.max_jobs === 1 ? '' : 's'} left`);
  }
  if (invite.expires != null)
    parts.push(
      `expires ${new Date(invite.expires).toLocaleString(locale, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })}`,
    );
  const text = parts.join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Expiry presets the create-invite screens offer, in days. */
export const INVITE_DAY_PRESETS = [1, 7, 30] as const;
/** Job cap presets the create-invite screens offer. */
export const INVITE_JOB_PRESETS = [1, 5, 20] as const;
