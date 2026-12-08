// The signed-in user's npub (NAP-IDENTITY) and profile name and picture
// (NAP-COMMON), read once per session and shared by the palette and the
// inspector.
import { common, identity } from '@napplet/sdk';
import { npubEncode } from 'nostr-tools/nip19';
import { useEffect, useState } from 'react';
import { runtimeHasDomain } from '../../domain-availability.ts';

export interface Me {
  npub: string;
  name?: string;
  picture?: string;
}

let cached: Me | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<(me: Me) => void>();

function publish(me: Me) {
  cached = me;
  for (const l of listeners) l(me);
}

function load(): Promise<void> {
  loading ??= (async () => {
    const key = await identity.getPublicKey();
    const npub = key.startsWith('npub1') ? key : npubEncode(key);
    publish({ npub });
    if (!runtimeHasDomain('common')) return;
    const result = await common.getProfile(key);
    const profile = result.ok ? result.profile : null;
    const name = (profile?.displayName || profile?.name || '').trim().slice(0, 80);
    publish({ npub, name: name || undefined, picture: profile?.picture || undefined });
  })().catch((e: unknown) => console.warn('Could not read your Nostr profile', e));
  return loading;
}

/** The user, once known; null without NAP-IDENTITY or until it answers. */
export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(cached);
  useEffect(() => {
    if (!runtimeHasDomain('identity')) return;
    listeners.add(setMe);
    if (cached) setMe(cached);
    void load();
    return () => {
      listeners.delete(setMe);
    };
  }, []);
  return me;
}
