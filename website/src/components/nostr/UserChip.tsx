import { cn } from '@/lib/utils';
import { UserAvatar } from './UserAvatar';
import { UserName } from './UserName';

export interface UserChipProps {
  pubkey: string;
  size?: 'sm' | 'default' | 'lg';
  showNip05?: boolean;
  className?: string;
}

/** Avatar plus name: the standard way to show a person in lists and tables. */
export function UserChip({ pubkey, size = 'sm', showNip05, className }: UserChipProps) {
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)}>
      <UserAvatar pubkey={pubkey} size={size} />
      <UserName pubkey={pubkey} showNip05={showNip05} className="min-w-0" />
    </span>
  );
}
