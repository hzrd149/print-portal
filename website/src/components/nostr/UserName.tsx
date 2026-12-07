import { useProfile } from '@/hooks/useProfile';
import { cn } from '@/lib/utils';
import { Nip05Badge } from './Nip05Badge';

export interface UserNameProps {
  pubkey: string;
  /** Show the verified NIP-05 address under the name (else only a check mark). */
  showNip05?: boolean;
  className?: string;
}

/** The display name, or a short npub, with a NIP-05 check mark when it verifies. */
export function UserName({ pubkey, showNip05, className }: UserNameProps) {
  const profile = useProfile(pubkey);
  if (showNip05)
    return (
      <span className={cn('flex min-w-0 flex-col', className)}>
        <span className="truncate font-medium" title={profile.npub}>
          {profile.name}
        </span>
        <Nip05Badge pubkey={pubkey} nip05={profile.nip05} showAddress />
      </span>
    );
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1', className)}>
      <span className="truncate" title={profile.npub}>
        {profile.name}
      </span>
      <Nip05Badge pubkey={pubkey} nip05={profile.nip05} />
    </span>
  );
}
