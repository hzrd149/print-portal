import { CircleAlertIcon, Loader2Icon, RotateCwIcon, ShieldXIcon, UserRoundPlusIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useServer } from '@/hooks/useServers';
import { useSignIn } from '@/hooks/useSignIn';
import { serverLabel } from '@/lib/servers';

/** Above every app page: sign-in progress for the active server, or what went wrong and what to try. */
export function ConnectionBanner() {
  const { server, status, problem, reconnect } = useServer();
  const { openSignIn } = useSignIn();
  if (!server) return null;
  const name = serverLabel(server);

  if (status === 'signing')
    return (
      <Alert variant="info" aria-live="polite">
        <Loader2Icon className="animate-spin" />
        <AlertTitle>Approve the login in your signer</AlertTitle>
        <AlertDescription>
          {name} asked for a short "Print Portal login" proof. Your signer may show it as a notification.
        </AlertDescription>
      </Alert>
    );

  if (status !== 'error' || !problem) return null;
  const allowlist = problem.kind === 'allowlist' || problem.kind === 'invite';
  return (
    <Alert variant={allowlist ? 'warning' : 'destructive'} role="alert">
      {allowlist ? <ShieldXIcon /> : <CircleAlertIcon />}
      <AlertTitle>{problem.title}</AlertTitle>
      <AlertDescription>
        <p>{problem.hint}</p>
        {problem.detail !== problem.title && <p className="text-xs opacity-75">{problem.detail}</p>}
      </AlertDescription>
      <div className="col-start-2 mt-2 flex flex-wrap gap-1.5">
        {allowlist && (
          <Button size="sm" variant="outline" onClick={openSignIn}>
            <UserRoundPlusIcon />
            Switch account
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={reconnect}>
          <RotateCwIcon />
          Try again
        </Button>
      </div>
    </Alert>
  );
}
