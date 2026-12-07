import { CopyIcon, LogOutIcon, SettingsIcon, UserRoundPlusIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useAccountManager, useActiveAccount } from 'applesauce-react/hooks';
import { signOut } from '@print-portal/client/nostr';
import { UserAvatar } from '@/components/nostr/UserAvatar';
import { UserName } from '@/components/nostr/UserName';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useProfile } from '@/hooks/useProfile';
import { useServer } from '@/hooks/useServers';
import { useSignIn } from '@/hooks/useSignIn';
import { cn } from '@/lib/utils';

/** Avatar button with the signed-in account: switch account, settings, sign out. */
export function AccountMenu({ showName, className }: { showName?: boolean; className?: string }) {
  const account = useActiveAccount();
  if (!account) return null;
  return <AccountMenuFor pubkey={account.pubkey} showName={showName} className={className} />;
}

function AccountMenuFor({ pubkey, showName, className }: { pubkey: string; showName?: boolean; className?: string }) {
  const navigate = useNavigate();
  const accounts = useAccountManager();
  const profile = useProfile(pubkey);
  const { openSignIn } = useSignIn();
  const { isAdmin, isOwner } = useServer();
  const role = isOwner ? 'Owner' : isAdmin ? 'Admin' : undefined;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            className={cn(
              showName ? 'h-auto w-full justify-start gap-2.5 px-2 py-1.5' : 'size-9 rounded-full p-0',
              className,
            )}
            aria-label={`Account: ${profile.name}`}
          />
        }
      >
        <UserAvatar pubkey={pubkey} />
        {showName && (
          <span className="flex min-w-0 flex-1 flex-col text-left">
            <UserName pubkey={pubkey} className="text-sm font-medium" />
            {role && <span className="text-xs font-normal text-muted-foreground">{role} on this server</span>}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-2.5 py-2">
            <UserAvatar pubkey={pubkey} size="lg" />
            <UserName pubkey={pubkey} showNip05 className="text-sm text-foreground" />
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => {
            void navigator.clipboard.writeText(profile.npub).then(() => toast.success('npub copied'));
          }}
        >
          <CopyIcon />
          Copy npub
        </DropdownMenuItem>
        <DropdownMenuItem onClick={openSignIn}>
          <UserRoundPlusIcon />
          Switch or add account
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void navigate('/app/settings')}>
          <SettingsIcon />
          Settings
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => signOut(accounts)}>
          <LogOutIcon />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
