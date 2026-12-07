// The signed-in owner's follows (kind 3) with whatever kind-0 profiles the
// event store holds, for searching people by name. Profiles of follows are
// only requested while `active` (the add-account palette is open).
import { useEffect } from 'react';
import { npubEncode } from 'nostr-tools/nip19';
import { merge } from 'rxjs';
import { getProfileContent } from 'applesauce-core/helpers';
import type { EventStore } from 'applesauce-core';
import { useEventStore } from 'applesauce-react/hooks';
import { useObservableValue } from '@/hooks/useObservableValue';
import { HEX64 } from '../../../../napplet/src/address';
import { profileName } from '../../../../napplet/src/names';
import { matchesQuery } from './account-input';

/** At most this many follows have their profiles loaded. */
export const MAX_FOLLOW_PROFILES = 1000;

export interface FollowEntry {
  pubkey: string;
  name: string;
  npub: string;
}

export function useFollows(owner: string | undefined, active: boolean) {
  const eventStore = useEventStore() as unknown as EventStore;
  const contacts = useObservableValue(
    () => (owner && active ? eventStore.contacts(owner) : undefined),
    [owner, active, eventStore],
  );
  const follows = (contacts ?? []).map((p) => p.pubkey.toLowerCase()).filter((k) => HEX64.test(k));
  const key = follows.join(',');

  // Ask the loaders for the follows' profiles while the palette is open; they batch the requests.
  useEffect(() => {
    if (!active || !key) return;
    const keys = key.split(',').slice(0, MAX_FOLLOW_PROFILES);
    const sub = merge(...keys.map((k) => eventStore.profile(k))).subscribe();
    return () => sub.unsubscribe();
  }, [active, key, eventStore]);

  const profiles = useObservableValue(
    () => (active && key ? eventStore.timeline({ kinds: [0], authors: key.split(',') }) : undefined),
    [active, key, eventStore],
  );

  const named = new Map<string, FollowEntry>();
  for (const event of profiles ?? []) {
    const content = getProfileContent(event) as Record<string, unknown> | undefined;
    // NIP-05 is only a claim until checked, so it neither names nor finds anyone here.
    const name = profileName(content && { ...content, nip05: undefined });
    if (!name) continue;
    named.set(event.pubkey, { pubkey: event.pubkey, name, npub: npubEncode(event.pubkey) });
  }

  return {
    /** Whether the contact list has loaded (it may never, for a new key). */
    loaded: contacts !== undefined,
    follows,
    /** Follows whose name or key (npub or hex) matches `query`, at most `limit`. */
    search(query: string, limit = 30): FollowEntry[] {
      const out: FollowEntry[] = [];
      for (const entry of named.values()) {
        if (out.length >= limit) break;
        if (!query || matchesQuery(query, entry.name, entry.npub, entry.pubkey)) out.push(entry);
      }
      return out;
    },
    /** How many follows have a name so far. */
    namedCount: named.size,
  };
}
