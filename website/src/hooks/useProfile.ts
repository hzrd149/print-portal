// Kind-0 profiles, loaded reactively from the lookup relays through the event
// store, and NIP-05 checks. Names come from untrusted metadata, so they are
// cleaned with the napplet's `profileName`.
import { useQuery } from '@tanstack/react-query';
import { castUser, type CastRefEventStore } from 'applesauce-common/casts';
import { useEventStore } from 'applesauce-react/hooks';
import { npubEncode } from 'nostr-tools/nip19';
import { parseNip05 } from '@print-portal/client/nip05';
import { HEX64 } from '../../../napplet/src/address';
import { profileName } from '../../../napplet/src/names';
import { useObservableValue } from './useObservableValue';

export interface ProfileInfo {
  pubkey: string;
  npub: string;
  /** The display name, or a short npub when there is none (yet). */
  name: string;
  /** Whether `name` came from the profile rather than the fallback. */
  named: boolean;
  picture?: string;
  /** The claimed NIP-05 address; check it with `useNip05`. */
  nip05?: string;
  about?: string;
  /** False until the kind-0 event arrives (it may never). */
  loaded: boolean;
}

/** `npub1abcd…wxyz`. */
export function shortNpub(pubkey: string) {
  const npub = HEX64.test(pubkey) ? npubEncode(pubkey.toLowerCase()) : pubkey;
  return npub.length > 20 ? `${npub.slice(0, 10)}…${npub.slice(-4)}` : npub;
}

const safeUrl = (url: string | undefined) => (url && /^https:\/\//i.test(url) ? url : undefined);

/**
 * A claimed NIP-05 address from untrusted metadata, with control and format
 * characters (Cc, Cf) and spaces stripped, or undefined when it is not an
 * address. It is still only a claim: show it through `useNip05`.
 */
export function cleanNip05(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const clean = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, '').toLowerCase();
  return clean.length <= 320 && parseNip05(clean) ? clean : undefined;
}

export function useProfile(pubkey: string): ProfileInfo {
  // The provider holds the app's EventStore, which casts accept; the hook types it as the narrower interface.
  const eventStore = useEventStore() as unknown as CastRefEventStore;
  const valid = HEX64.test(pubkey);
  const profile = useObservableValue(
    () => (valid ? castUser(pubkey, eventStore).profile$ : undefined),
    [pubkey, eventStore],
  );
  const metadata = profile?.metadata as Record<string, unknown> | undefined;
  const name = profileName(metadata);
  return {
    pubkey,
    npub: valid ? npubEncode(pubkey) : pubkey,
    name: name || shortNpub(pubkey),
    named: !!name,
    picture: safeUrl(profile?.picture),
    nip05: cleanNip05(profile?.dnsIdentity),
    about: profile?.about,
    loaded: !!profile,
  };
}

export type Nip05Status = 'none' | 'checking' | 'verified' | 'invalid';

/** Whether `nip05` (name@domain) really points at `pubkey`. Cached for an hour. */
export function useNip05(pubkey: string, nip05: string | undefined): Nip05Status {
  const address = nip05 ? parseNip05(nip05) : null;
  const query = useQuery({
    queryKey: ['nip05', address?.name, address?.domain, pubkey],
    enabled: !!address,
    staleTime: 60 * 60 * 1000,
    retry: false,
    queryFn: async ({ signal }) => {
      const { name, domain } = address!;
      const res = await fetch(`https://${domain}/.well-known/nostr.json?name=${encodeURIComponent(name)}`, {
        signal,
        redirect: 'error',
      });
      if (!res.ok) return false;
      const json = (await res.json()) as { names?: Record<string, unknown> };
      const key = json.names?.[name];
      return typeof key === 'string' && key.toLowerCase() === pubkey;
    },
  });
  if (!address) return 'none';
  if (query.isPending) return 'checking';
  return query.data ? 'verified' : 'invalid';
}

/** `_@domain` shows as `domain`. */
export function displayNip05(nip05: string) {
  return nip05.startsWith('_@') ? nip05.slice(2) : nip05;
}
