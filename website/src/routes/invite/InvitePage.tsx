// `/invite#key=<nsec>&server=<nprofile>`: a one-off invite. The fragment is
// read once and removed from the address bar and history straight away; one
// click signs in with the guest key, adds the server and opens the app.
import { useState } from 'react';
import { KeyRoundIcon, LinkIcon, Loader2Icon, PrinterIcon, TicketIcon, UserRoundPlusIcon } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import { useAccountManager, useActiveAccount } from 'applesauce-react/hooks';
import { errorText } from '@print-portal/client/jobs';
import { EmptyState } from '@/components/app/EmptyState';
import { LinkButton } from '@/components/app/LinkButton';
import { UserChip } from '@/components/nostr/UserChip';
import { UserName } from '@/components/nostr/UserName';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useServerList } from '@/hooks/useServers';
import { acceptInvite, parseInvite, scrubFragment, type ParsedInvite } from '@/lib/invite';
import { defaultServerName } from '@/lib/servers';

type Read = { invite: ParsedInvite; error?: undefined } | { invite?: undefined; error: string };

function read(hash: string): Read {
  try {
    return { invite: parseInvite(hash) };
  } catch (e) {
    return { error: errorText(e) };
  }
}

export function InvitePage() {
  const location = useLocation();
  const navigate = useNavigate();
  // Read once: the fragment is gone from the address bar after the first render.
  // The key leaves the address bar before anything else runs (profile lookups included).
  const [{ invite, error }] = useState(() => {
    const result = read(location.hash || window.location.hash);
    scrubFragment();
    return result;
  });
  const manager = useAccountManager();
  const active = useActiveAccount();
  const { servers, add } = useServerList();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  if (!invite)
    return (
      <EmptyState
        icon={LinkIcon}
        title="That invite link didn't work"
        className="py-20"
        action={<LinkButton to="/app">Open Print Portal</LinkButton>}
      >
        {error} Links get cut off in some apps; ask whoever sent it to copy it again.
      </EmptyState>
    );

  const saved = servers.find((s) => s.pubkey === invite.server.pubkey);
  const serverName = saved?.name || invite.name || defaultServerName(invite.server.pubkey);
  const other = active && active.pubkey !== invite.pubkey ? active : undefined;
  const already = active?.pubkey === invite.pubkey;

  const start = () => {
    setBusy(true);
    setProblem(undefined);
    try {
      acceptInvite(manager, invite);
      add(invite.server, saved ? '' : (invite.name ?? ''), true);
      void navigate('/app', { replace: true });
    } catch (e) {
      setProblem(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5 px-4 py-12">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="paper flex size-16 items-center justify-center" aria-hidden>
          <TicketIcon className="size-8 text-primary" strokeWidth={1.75} />
        </div>
        <h1 className="text-2xl font-semibold">You're invited to print</h1>
        <p className="text-sm text-muted-foreground">
          This link gives you a guest account on a private print server. No sign-up and no app to install.
        </p>
      </div>

      <div className="paper flex flex-col gap-3 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <PrinterIcon className="size-5 shrink-0 text-primary" aria-hidden />
          <div className="flex min-w-0 flex-col">
            <span className="font-medium">{serverName}</span>
            <span className="truncate font-mono text-xs text-muted-foreground" title={invite.address}>
              {invite.address}
            </span>
          </div>
        </div>
        {invite.by && (
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Shared by</span>
            <UserChip pubkey={invite.by} />
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          The server decides how long the invite lasts and how many prints it allows; you'll see them once you're in.
        </p>
      </div>

      <Alert variant="warning">
        <KeyRoundIcon />
        <AlertTitle>The guest key is kept in this browser</AlertTitle>
        <AlertDescription>
          Anyone using this browser can print with it until the invite ends. Forget the account from the account menu
          when you're done, and don't pass the link on: it works like a password.
        </AlertDescription>
      </Alert>

      {other && (
        <Alert variant="info">
          <UserRoundPlusIcon />
          <AlertTitle>You're signed in already</AlertTitle>
          <AlertDescription>
            <p>
              You're using <UserName pubkey={other.pubkey} className="inline font-medium" />. The guest account is added
              next to it and becomes active; switch back any time from the account menu.
            </p>
          </AlertDescription>
        </Alert>
      )}

      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}

      <div className="flex flex-wrap justify-center gap-2">
        <Button size="lg" onClick={start} disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" /> : <PrinterIcon />}
          {other ? 'Add as another account' : already ? 'Continue printing' : 'Start printing'}
        </Button>
        {other && (
          <LinkButton to="/app" variant="outline" size="lg">
            Not now
          </LinkButton>
        )}
      </div>
    </div>
  );
}
