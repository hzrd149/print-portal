// Profile names of other users through optional NAP-COMMON. Lookups are lazy,
// deduplicated and cached for the session; without `common` every key falls
// back to its abbreviated form.
import { useSyncExternalStore } from 'react';
import { common } from '@napplet/sdk';
import { HEX64 } from '@print-portal/client/address';
import { runtimeHasDomain } from './domain-availability.js';
import { profileName, shortKey } from './names.js';

const names = new Map<string, string>();
const requested = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

function store(pubkey: string, name: string) {
  names.set(pubkey, name);
  version++;
  for (const listener of listeners) listener();
}

async function load(pubkey: string) {
  try {
    const result = await common.getProfile(pubkey);
    store(pubkey, result.ok ? profileName(result.profile) : '');
  } catch {
    store(pubkey, '');
  }
}

/** The profile name of a hex pubkey once loaded, or '' (starting a lookup on first use). */
function nameOf(pubkey: string): string {
  const key = pubkey.toLowerCase();
  if (!requested.has(key) && HEX64.test(key) && runtimeHasDomain('common')) {
    requested.add(key);
    // Defer so a render never updates the store it reads.
    queueMicrotask(() => void load(key));
  }
  return names.get(key) ?? '';
}

export interface Names {
  /** The profile name once loaded, or ''. */
  nameOf(pubkey: string): string;
  /** A profile name, or the abbreviated key while unknown. */
  label(pubkey: string): string;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => version;
const lookups = new Map<number, Names>();

/**
 * Profile names for rendering. The returned object changes whenever a name
 * arrives, so memoized renders (the React Compiler's) that call it rerun.
 */
export function useNames(): Names {
  const current = useSyncExternalStore(subscribe, snapshot);
  let lookup = lookups.get(current);
  if (!lookup) {
    lookups.clear();
    lookup = { nameOf, label: (pubkey) => nameOf(pubkey) || shortKey(pubkey) };
    lookups.set(current, lookup);
  }
  return lookup;
}
