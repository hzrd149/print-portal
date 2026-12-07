// Above every app page for a guest (an invite account): what the invite still
// allows, from jobs_stats (refetched after each print) or the login answer.
import { TicketIcon, TicketXIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useServer } from '@/hooks/useServers';
import { useTool } from '@/hooks/useTool';
import { describeInvite, inviteState } from '@/lib/invite';

const ENDED = {
  expired: 'This invite has expired',
  ended: 'The owner ended this invite',
  'used up': 'This invite has no prints left',
} as const;

export function GuestBanner() {
  const { account, status } = useServer();
  const guest = !!account?.invite;
  const stats = useTool('jobs_stats', { days: 1 }, { enabled: guest && status === 'ready' });
  if (!account || !guest) return null;
  const limits = stats.data?.invite ?? {
    expires: account.expires ?? null,
    max_jobs: account.max_jobs ?? null,
    jobs_left: account.jobs_left ?? null,
  };
  const state = inviteState({ ...limits, enabled: account.enabled });
  if (state !== 'active')
    return (
      <Alert variant="warning">
        <TicketXIcon />
        <AlertTitle>{ENDED[state]}</AlertTitle>
        <AlertDescription>Ask the owner for a new invite. Your past jobs stay listed here.</AlertDescription>
      </Alert>
    );
  return (
    <Alert variant="info" role="status">
      <TicketIcon />
      <AlertTitle>Guest access</AlertTitle>
      <AlertDescription>{describeInvite(limits)}</AlertDescription>
    </Alert>
  );
}
