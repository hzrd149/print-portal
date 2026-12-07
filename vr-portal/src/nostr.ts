// The VR portal's one Nostr context: a relay pool, event store and account
// manager from the client package, with accounts persisted to localStorage, and
// the sign-in helpers bound to it.
import * as nostr from '@print-portal/client/nostr';

export type { Profile } from '@print-portal/client/nostr';

export const { pool, eventStore, accounts } = nostr.createNostr();

export const restoreAccounts = () =>
  nostr.persistAccounts(accounts, { accountsKey: 'vr-portal:accounts', activeKey: 'vr-portal:active-account' });

export const loginExtension = () => nostr.loginExtension(accounts);
export const loginBunker = (uri: string) => nostr.loginBunker(accounts, uri);
export const loginNip05 = (text: string, onLookup?: (relays: string[], guessed: boolean) => void) =>
  nostr.loginNip05(accounts, text, onLookup);
export const startNostrConnect = () => nostr.startNostrConnect(accounts, { name: 'Print Portal VR' });
export const loginPrivateKey = (key: string) => nostr.loginPrivateKey(accounts, key);
export const generateAccount = () => nostr.generateAccount(accounts);
export const signOut = () => nostr.signOut(accounts);
export const activeSigner = () => nostr.activeSigner(accounts);
export const loadProfile = (pubkey: string, timeoutMs?: number) => nostr.loadProfile(eventStore, pubkey, timeoutMs);
export const blossomServers = (pubkey: string, timeoutMs?: number) =>
  nostr.blossomServers(eventStore, pubkey, timeoutMs);
