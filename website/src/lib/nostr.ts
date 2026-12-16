// The website's one Nostr context: relay pool, event store and account manager
// from the shared client package, with accounts saved under print-portal-web:*.
import { createNostr, persistAccounts, type NostrContext } from '@/lib/nostr/accounts';
import { keepSessionsFor } from '@/lib/sessions';

export const ACCOUNTS_KEY = 'print-portal-web:accounts';
export const ACTIVE_ACCOUNT_KEY = 'print-portal-web:active-account';
/** The app name a NIP-46 signer shows when the user scans the nostrconnect QR. */
export const APP_NAME = 'Print Portal';
/** The MCP client name print servers see. */
export const CLIENT_NAME = 'print-portal-web';

let context: NostrContext | undefined;

/** The app-wide context, created and restored from storage on first use. */
export function getNostr(): NostrContext {
  if (!context) {
    context = createNostr();
    persistAccounts(context.accounts, { accountsKey: ACCOUNTS_KEY, activeKey: ACTIVE_ACCOUNT_KEY });
    // Stored session keys (`./sessions`) go with their account, and expired ones on load.
    context.accounts.accounts$.subscribe((accounts) => keepSessionsFor(accounts.map((account) => account.pubkey)));
  }
  return context;
}
