import { CheckIcon, Trash2Icon } from 'lucide-react';
import { useAccountManager, useAccounts, useActiveAccount } from 'applesauce-react/hooks';
import { UserAvatar } from '@/components/nostr/UserAvatar';
import { UserName } from '@/components/nostr/UserName';
import { Button } from '@/components/ui/button';
import { accountTypeLabel, removeAccount } from '@/lib/accounts';
import { cn } from '@/lib/utils';

/** Accounts saved in this browser: pick one to switch, or forget it. */
export function AccountList({ onPick }: { onPick?: () => void }) {
  const manager = useAccountManager();
  const accounts = useAccounts();
  const active = useActiveAccount();
  if (!accounts.length) return null;
  return (
    <ul className="flex flex-col gap-1.5" aria-label="Saved accounts">
      {accounts.map((account) => {
        const current = account.id === active?.id;
        return (
          <li key={account.id} className="flex items-center gap-1">
            <button
              type="button"
              aria-current={current || undefined}
              onClick={() => {
                manager.setActive(account);
                onPick?.();
              }}
              className={cn(
                'flex min-w-0 flex-1 items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
                current && 'border-primary/50 bg-accent/60',
              )}
            >
              <UserAvatar pubkey={account.pubkey} />
              <span className="flex min-w-0 flex-1 flex-col">
                <UserName pubkey={account.pubkey} className="text-sm font-medium" />
                <span className="text-xs text-muted-foreground">{accountTypeLabel(account)}</span>
              </span>
              {current && <CheckIcon className="size-4 text-primary" aria-label="Active" />}
            </button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Forget this account"
              title="Forget this account"
              onClick={() => removeAccount(manager, account)}
            >
              <Trash2Icon />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
