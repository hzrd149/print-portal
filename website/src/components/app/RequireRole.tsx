import { LinkButton } from '@/components/app/LinkButton';
import type { ReactNode } from 'react';
import { ShieldIcon } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useServer } from '@/hooks/useServers';
import { EmptyState } from './EmptyState';

/** Render `children` only for admins (or the owner) of the active server. */
export function RequireRole({ role, children }: { role: 'admin' | 'owner'; children: ReactNode }) {
  const { status, isAdmin, isOwner } = useServer();
  if (status !== 'ready' && status !== 'error')
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    );
  const allowed = role === 'owner' ? isOwner : isAdmin;
  if (allowed) return children;
  return (
    <EmptyState
      icon={ShieldIcon}
      title={role === 'owner' ? 'For the server owner' : 'For administrators'}
      action={<LinkButton to="/app">Back to printing</LinkButton>}
    >
      {role === 'owner'
        ? 'Only the owner of this print server manages accounts.'
        : 'Ask the server owner to make you an admin to see this page.'}
    </EmptyState>
  );
}
