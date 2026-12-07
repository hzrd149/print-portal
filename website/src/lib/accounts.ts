// Small helpers around applesauce accounts for the UI.
import type { AccountManager } from 'applesauce-accounts';
import type { IAccount } from 'applesauce-accounts';
import { NostrConnectSigner } from 'applesauce-signers';

const TYPE_LABELS: Record<string, string> = {
  extension: 'Browser extension',
  'nostr-connect': 'Remote signer',
  nsec: 'Key in this browser',
  ncryptsec: 'Password-protected key',
  readonly: 'Read only',
};

export function accountTypeLabel(account: Pick<IAccount, 'type'>) {
  return TYPE_LABELS[account.type] ?? account.type;
}

/** Forget an account in this browser, closing its remote signer connection. */
export function removeAccount(accounts: AccountManager, account: IAccount) {
  if (accounts.active?.id === account.id) accounts.clearActive();
  accounts.removeAccount(account);
  if (account.signer instanceof NostrConnectSigner) void account.signer.close().catch(() => {});
}
