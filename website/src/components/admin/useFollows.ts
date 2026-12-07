// The signed-in owner's follows (kind 3) with whatever kind-0 profiles the
// event store holds, for searching people by name. Profiles of follows are
// only requested while `active` (the add-account palette is open).
import { useEffect } from 'react';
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
  nip05?: string;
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
    const name = profileName(content);
    if (!name) continue;
    const nip05 = typeof content?.nip05 === 'string' ? content.nip05 : undefined;
    named.set(event.pubkey, { pubkey: event.pubkey, name, nip05 });
  }

  return {
    /** Whether the contact list has loaded (it may never, for a new key). */
    loaded: contacts !== undefined,
    follows,
    /** Follows whose name or NIP-05 matches `query`, named ones first, at most `limit`. */
    search(query: string, limit = 30): FollowEntry[] {
      const out: FollowEntry[] = [];
      for (const entry of named.values()) {
        if (out.length >= limit) break;
        if (!query || matchesQuery(query, entry.name, entry.nip05)) out.push(entry);
      }
      return out;
    },
    /** How many follows have a name so far. */
    namedCount: named.size,
  };
}
