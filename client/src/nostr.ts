// Nostr plumbing for print portal clients, all through applesauce: a relay
// pool, an event store with loaders, an account manager, the sign-in flows, and
// lazy lookups of a user's profile (kind 0) and Blossom server list (kind 10063).
// Nothing here is a module singleton: `createNostr()` builds a context and every
// helper takes it, so each app owns its own pool, store and accounts.
import { AccountManager } from 'applesauce-accounts';
import {
  ExtensionAccount,
  NostrConnectAccount,
  PrivateKeyAccount,
  registerCommonAccountTypes,
} from 'applesauce-accounts/accounts';
import { castUser } from 'applesauce-common/casts';
import { EventStore } from 'applesauce-core';
import { getDisplayName, getProfilePicture } from 'applesauce-core/helpers';
import { createEventLoaderForStore } from 'applesauce-loaders/loaders';
import { RelayPool } from 'applesauce-relay';
import { NostrConnectSigner } from 'applesauce-signers';
import type { ProofSigner } from './cvm.js';
import { parseNip05, resolveNip05Bunker } from './nip05.js';

/** Relays that index profiles and server lists, used when the user's own are unknown. */
export const LOOKUP_RELAYS = ['wss://purplepag.es', 'wss://index.hzrd149.com', 'wss://relay.damus.io', 'wss://nos.lol'];
/** Where a NIP-46 signer and the client meet for a nostrconnect:// login. */
export const SIGNER_RELAYS = ['wss://bucket.coracle.social'];
/** Used when the user has published no Blossom server list. */
export const FALLBACK_BLOSSOM = ['https://blossom.primal.net'];

/** The applesauce objects every helper here works on. */
export interface NostrContext {
  pool: RelayPool;
  eventStore: EventStore;
  accounts: AccountManager;
}

export interface CreateNostrOptions {
  /** Relays to look up profiles and server lists on; defaults to `LOOKUP_RELAYS`. */
  lookupRelays?: string[];
}

/**
 * A relay pool, an event store that loads missing events through it, and an
 * account manager that knows the common account types. Also makes the pool the
 * one NIP-46 signers use (`NostrConnectSigner.pool` is a static).
 */
export function createNostr(options: CreateNostrOptions = {}): NostrContext {
  const lookupRelays = options.lookupRelays ?? LOOKUP_RELAYS;
  const pool = new RelayPool();
  const eventStore = new EventStore();
  createEventLoaderForStore(eventStore, pool, { lookupRelays, extraRelays: lookupRelays });
  NostrConnectSigner.pool = pool;
  const accounts = new AccountManager();
  registerCommonAccountTypes(accounts);
  return { pool, eventStore, accounts };
}

export interface PersistOptions {
  /** Storage key for the account list. */
  accountsKey: string;
  /** Storage key for the active account id. */
  activeKey: string;
  /** Defaults to `localStorage`. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}

/**
 * Restore saved accounts, then keep saving them on every change. A stored
 * account whose type no longer loads is dropped.
 */
export function persistAccounts(accounts: AccountManager, options: PersistOptions) {
  const storage = options.storage ?? localStorage;
  try {
    accounts.fromJSON(JSON.parse(storage.getItem(options.accountsKey) ?? '[]'), true);
    const active = storage.getItem(options.activeKey);
    const account = active ? accounts.getAccount(active) : undefined;
    if (account) accounts.setActive(account);
  } catch (e) {
    console.warn('Could not restore saved accounts', e);
  }
  const saved = accounts.accounts$.subscribe(() =>
    storage.setItem(options.accountsKey, JSON.stringify(accounts.toJSON(true))),
  );
  const active = accounts.active$.subscribe((account) => {
    if (account) storage.setItem(options.activeKey, account.id);
    else storage.removeItem(options.activeKey);
  });
  return () => {
    saved.unsubscribe();
    active.unsubscribe();
  };
}

type LoginAccount = ExtensionAccount | NostrConnectAccount | PrivateKeyAccount;

/** Add `account` (replacing a stored one of the same type and key) and make it active. */
export function useAccount<T extends LoginAccount>(accounts: AccountManager, account: T): T {
  const existing = accounts.getAccount(account.id) ?? accounts.getAccountForPubkey(account.pubkey);
  if (existing && existing.type === account.type) {
    accounts.replaceAccount(existing, account);
  } else accounts.addAccount(account);
  accounts.setActive(account);
  return account;
}

export async function loginExtension(accounts: AccountManager) {
  if (!('nostr' in window)) throw Error('No Nostr extension found in this browser');
  return useAccount(accounts, await ExtensionAccount.fromExtension());
}

export async function loginBunker(accounts: AccountManager, uri: string) {
  const signer = await NostrConnectSigner.fromBunkerURI(uri.trim());
  return useAccount(accounts, new NostrConnectAccount(await signer.getPublicKey(), signer));
}

/**
 * Sign in through the bunker a NIP-05 address points at. This works with
 * signers that answer as the user's own key (Amber, nsecbunker); `onLookup`
 * hears when the lookup is done and the signer is being asked.
 */
export async function loginNip05(
  accounts: AccountManager,
  text: string,
  onLookup?: (relays: string[], guessed: boolean) => void,
) {
  const address = parseNip05(text);
  if (!address) throw Error('Enter a bunker:// link or a name@domain address');
  const { uri, pubkey, guessed } = await resolveNip05Bunker(address);
  onLookup?.(new URL(uri).searchParams.getAll('relay'), guessed);
  const signer = await NostrConnectSigner.fromBunkerURI(uri);
  const user = await signer.getPublicKey();
  if (user !== pubkey) {
    await signer.close().catch(() => {});
    throw Error(`The signer answered with a different key than ${address.name}@${address.domain}`);
  }
  return useAccount(accounts, new NostrConnectAccount(user, signer));
}

export interface NostrConnectOptions {
  /** The app name the signer shows. */
  name: string;
  /** The app URL the signer shows; defaults to `location.origin`. */
  url?: string;
  /** Defaults to `SIGNER_RELAYS`. */
  relays?: string[];
}

/** Start a nostrconnect:// login: show `uri` as a QR, then await `done`. */
export function startNostrConnect(accounts: AccountManager, options: NostrConnectOptions) {
  const signer = new NostrConnectSigner({ relays: options.relays ?? SIGNER_RELAYS });
  const uri = signer.getNostrConnectURI({ name: options.name, url: options.url ?? location.origin });
  const controller = new AbortController();
  const done = (async () => {
    try {
      await signer.waitForSigner(controller.signal);
    } catch (e) {
      await signer.close().catch(() => {});
      throw e;
    }
    return useAccount(accounts, new NostrConnectAccount(await signer.getPublicKey(), signer));
  })();
  return { uri, done, cancel: () => controller.abort() };
}

export function loginPrivateKey(accounts: AccountManager, key: string) {
  const value = key.trim();
  if (!value) throw Error('Enter an nsec or a hex private key');
  return useAccount(accounts, PrivateKeyAccount.fromKey(value));
}

export function generateAccount(accounts: AccountManager) {
  return useAccount(accounts, PrivateKeyAccount.generateNew());
}

/** Remove the active account, closing its NIP-46 connection. */
export function signOut(accounts: AccountManager) {
  const account = accounts.active;
  if (!account) return;
  accounts.clearActive();
  accounts.removeAccount(account);
  if (account.signer instanceof NostrConnectSigner) void account.signer.close();
}

/** The active account as the login proof signer. */
export function activeSigner(accounts: AccountManager): ProofSigner {
  const account = accounts.active;
  if (!account) throw Error('Sign in first');
  return {
    getPublicKey: async () => account.pubkey,
    signEvent: (template) => account.signEvent(template),
  };
}

export interface Profile {
  name: string;
  picture?: string;
}

/** The user's display name and picture, or a short key when the profile does not load in time. */
export async function loadProfile(eventStore: EventStore, pubkey: string, timeoutMs = 6000): Promise<Profile> {
  const profile = await castUser(pubkey, eventStore).profile$.$first(timeoutMs, undefined);
  const fallback = `${pubkey.slice(0, 8)}…${pubkey.slice(-4)}`;
  if (!profile) return { name: fallback };
  return {
    name: (getDisplayName(profile.metadata, fallback) || fallback).slice(0, 40),
    picture: getProfilePicture(profile.metadata),
  };
}

/** The user's BUD-03 Blossom servers, falling back to a public default. */
export async function blossomServers(eventStore: EventStore, pubkey: string, timeoutMs = 6000): Promise<string[]> {
  const servers = await castUser(pubkey, eventStore).blossomServers$.$first(timeoutMs, undefined);
  const https = (servers ?? []).filter((url) => url.protocol === 'https:').map((url) => url.origin);
  return https.length ? https.slice(0, 3) : FALLBACK_BLOSSOM;
}
