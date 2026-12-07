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

/** What kind of account this is, after the app's own label for it (a guest from an invite link). */
export function accountTypeLabel(account: Pick<IAccount, 'type' | 'metadata'>) {
  const type = TYPE_LABELS[account.type] ?? account.type;
  const label = accountLabel(account);
  return label ? `${label} · ${type}` : type;
}

/** The label the app gave an account (`{ label }` metadata), or undefined. */
export function accountLabel(account: Pick<IAccount, 'metadata'>): string | undefined {
  const label = (account.metadata as { label?: unknown } | undefined)?.label;
  return typeof label === 'string' && label ? label : undefined;
}

/** Forget an account in this browser, closing its remote signer connection. */
export function removeAccount(accounts: AccountManager, account: IAccount) {
  if (accounts.active?.id === account.id) accounts.clearActive();
  accounts.removeAccount(account);
  if (account.signer instanceof NostrConnectSigner) void account.signer.close().catch(() => {});
}
