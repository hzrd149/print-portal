// An account's role as a badge: Owner, Admin or Guest (and User when asked).
// Presentational only, so the napplet shows the same badges.
import { CrownIcon, ShieldIcon, TicketIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { Account } from '../../../../napplet/src/protocol';

export function RoleBadge({
  account,
  showUser = false,
}: {
  account: Pick<Account, 'owner' | 'admin' | 'invite'>;
  /** Also badge a plain account as "User" (otherwise it gets none). */
  showUser?: boolean;
}) {
  if (account.owner)
    return (
      <Badge variant="warning">
        <CrownIcon aria-hidden />
        Owner
      </Badge>
    );
  if (account.admin)
    return (
      <Badge variant="info">
        <ShieldIcon aria-hidden />
        Admin
      </Badge>
    );
  if (account.invite)
    return (
      <Badge variant="secondary">
        <TicketIcon aria-hidden />
        Guest
      </Badge>
    );
  return showUser ? <Badge variant="outline">User</Badge> : null;
}
