import { LinkButton } from '@/components/app/LinkButton';
import { useEffect, useEffectEvent } from 'react';
import { LinkIcon } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import { errorText } from '@print-portal/client/jobs';
import { EmptyState } from '@/components/app/EmptyState';
import { useServerList } from '@/hooks/useServers';
import { connectTarget, parseServerInput } from '@/lib/servers';

function linkProblem(target: string) {
  if (!target) return 'This link does not name a print server.';
  try {
    parseServerInput(target);
  } catch (e) {
    return errorText(e);
  }
}

/** `/connect?server=<nprofile>` or `/connect#server=<nprofile>`: save the server, make it active and open the app. */
export function ConnectPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { add } = useServerList();
  const target = connectTarget(location.search, location.hash);
  const problem = linkProblem(target);

  const open = useEffectEvent((server: string) => {
    add(server, '', true);
    void navigate('/app', { replace: true });
  });

  useEffect(() => {
    if (target && !problem) open(target);
  }, [target, problem]);

  if (!problem) return null;
  return (
    <EmptyState
      icon={LinkIcon}
      title="That link didn't work"
      className="py-20"
      action={<LinkButton to="/app/servers">Add a server by hand</LinkButton>}
    >
      {problem}
    </EmptyState>
  );
}
