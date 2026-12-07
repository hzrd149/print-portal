// Invite links on the website: built under this site's own address, and read
// from the fragment of /invite, which is then removed from the address bar and
// history at once. The link format lives in napplet/src/invite.ts.
import { PrivateKeyAccount } from 'applesauce-accounts/accounts';
import type { AccountManager } from 'applesauce-accounts';
import { inviteLink, type InviteLinkInput, type ParsedInvite } from '../../../napplet/src/invite';
import { defaultServerName } from './servers';

export { describeInvite, hasInviteKey, inviteState, parseInvite } from '../../../napplet/src/invite';
export type { InviteState, ParsedInvite } from '../../../napplet/src/invite';

/** This site's root URL (origin plus the deploy base). */
export function siteBase() {
  return new URL(import.meta.env.BASE_URL, location.origin).href;
}

/** An invite link that opens this site. */
export function siteInviteLink(input: InviteLinkInput, base = siteBase()) {
  return inviteLink(input, base);
}

/**
 * Drop the fragment (which holds the guest's secret key) from the current
 * history entry, keeping the path and query. Returns whether there was one.
 */
export function scrubFragment(win: Pick<Window, 'location' | 'history'> = window) {
  if (!win.location.hash) return false;
  const { pathname, search } = win.location;
  win.history.replaceState(win.history.state, '', `${pathname}${search}`);
  return true;
}

/** The label a guest account gets in the account list. */
export const guestLabel = (invite: Pick<ParsedInvite, 'name' | 'server'>) =>
  `Guest (${invite.name || defaultServerName(invite.server.pubkey)})`;

/**
 * Sign in with the invite's key: add it as a key-in-this-browser account
 * labelled as a guest (or reuse it when already added) and make it active.
 */
export function acceptInvite(accounts: AccountManager, invite: ParsedInvite) {
  const existing = accounts.getAccountForPubkey(invite.pubkey);
  if (existing) {
    accounts.setActive(existing);
    return existing;
  }
  const account = PrivateKeyAccount.fromKey(invite.secret);
  account.metadata = { label: guestLabel(invite) };
  accounts.addAccount(account);
  accounts.setActive(account);
  return account;
}
