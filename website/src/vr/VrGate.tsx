// The 2D gate in front of the VR station: sign in, pick or add a server and
// stage documents with the website's own pieces, then enter VR (or the
// mouse-and-touch 3D view).
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useActiveAccount } from 'applesauce-react/hooks';
import { folderPickSupported } from '@print-portal/client/documents';
import { LinkButton } from '@/components/app/LinkButton';
import { SignInPanel } from '@/components/auth/SignInPanel';
import { UserChip } from '@/components/nostr/UserChip';
import { AddServerForm } from '@/components/servers/AddServerForm';
import { ServerSwitcher } from '@/components/servers/ServerSwitcher';
import { Button } from '@/components/ui/button';
import { useTray } from '@/components/print/hooks';
import { useServer, useServerList } from '@/hooks/useServers';
import { useSignIn } from '@/hooks/useSignIn';
import { statusLabel } from '@/lib/connections';
import { ScanBunkerLogin } from './ScanBunkerLogin';

export interface LaunchState {
  /** The station is built and can take the player. */
  prepared: boolean;
  /** Whether this browser offers immersive VR. */
  vr: boolean;
  /** The player has been in the station already (the buttons say "return"). */
  visited: boolean;
  /** Why the station could not be built, if it failed. */
  error?: string;
  onEnterVR(): void;
  onEnter3D(): void;
  onPickFiles(): void;
  onPickFolder(): void;
}

function Card({ step, title, done, children }: { step: string; title: string; done?: boolean; children: ReactNode }) {
  return (
    <section className={done ? 'vr-card done' : 'vr-card'} aria-label={title}>
      <h2>
        <b>{step}</b>
        {title.toUpperCase()}
      </h2>
      {children}
    </section>
  );
}

export function VrGate({ launch }: { launch?: LaunchState }) {
  const account = useActiveAccount();
  const { openSignIn } = useSignIn();
  const { servers, active } = useServerList();
  const handle = useServer();
  const { items } = useTray();
  const [adding, setAdding] = useState(false);
  const waiting = items.filter((it) => it.status !== 'done');
  const ready = handle.status === 'ready';
  const canEnter = !!launch?.prepared && ready;

  return (
    <div className="vr-gate">
      <h1 className="vr-logo">
        PRINT//PORTAL<small>NEURAL PRINT UPLINK · VR</small>
      </h1>

      <Card step="01" title="Identity" done={!!account}>
        {account ? (
          <div className="flex items-center justify-between gap-3">
            <UserChip pubkey={account.pubkey} size="default" />
            <Button variant="outline" size="sm" onClick={openSignIn}>
              Switch
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <SignInPanel onDone={() => {}} />
            <ScanBunkerLogin />
          </div>
        )}
      </Card>

      {account && (
        <Card step="02" title="Uplink" done={ready}>
          {servers.length === 0 || adding ? (
            <div className="flex flex-col gap-3">
              <AddServerForm idPrefix="vr-server" onAdded={() => setAdding(false)} />
              {servers.length > 0 && (
                <Button variant="ghost" size="sm" className="self-start" onClick={() => setAdding(false)}>
                  Cancel
                </Button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <ServerSwitcher />
              {active && (
                <p className={handle.status === 'error' ? 'vr-status error' : ready ? 'vr-status ok' : 'vr-status'}>
                  {handle.problem ? `${handle.problem.title}. ${handle.problem.hint}` : statusLabel(handle.status)}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {handle.status === 'error' && (
                  <Button variant="outline" size="sm" onClick={handle.reconnect}>
                    Try again
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
                  Add another server
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {account && launch && (
        <Card step="03" title="Payload" done={waiting.length > 0}>
          <p className="vr-note">
            {waiting.length
              ? `${waiting.length} document${waiting.length === 1 ? '' : 's'} in the print tray: ${waiting
                  .slice(0, 3)
                  .map((it) => it.doc.name)
                  .join(', ')}${waiting.length > 3 ? ', …' : ''}`
              : 'The print tray is empty. Add documents here, drop them on this page, or use + LOAD FILE in the station.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" onClick={launch.onPickFiles}>
              Add files
            </Button>
            {folderPickSupported() && (
              <Button variant="outline" onClick={launch.onPickFolder}>
                Add a folder
              </Button>
            )}
            <LinkButton variant="ghost" to="/app">
              Set them up in the 2D app
            </LinkButton>
          </div>
        </Card>
      )}

      {account && launch && (
        <div className="vr-launch">
          {launch.vr && (
            <button type="button" className="vr-button big hot" disabled={!canEnter} onClick={launch.onEnterVR}>
              ENTER VR
            </button>
          )}
          <button type="button" className="vr-button big go" disabled={!canEnter} onClick={launch.onEnter3D}>
            {launch.visited ? 'RETURN TO STATION' : launch.vr ? 'ENTER 3D' : 'JACK IN'}
          </button>
          <p className="vr-note w-full" role="status">
            {launch.error
              ? `The 3D station could not start: ${launch.error}`
              : !launch.prepared
                ? 'Preparing the station…'
                : !active
                  ? 'Add a print server to enter.'
                  : !ready
                    ? `Waiting for the print server: ${statusLabel(handle.status)}`
                    : launch.vr
                      ? 'ENTER VR opens the headset view; ENTER 3D stays on this screen with mouse or touch.'
                      : 'No VR headset found: the station opens on this screen with mouse or touch.'}
          </p>
        </div>
      )}

      <nav className="vr-note flex gap-4" aria-label="Leave VR">
        <Link to="/" className="underline underline-offset-4">
          Print Portal home
        </Link>
        <Link to="/app" className="underline underline-offset-4">
          Open the 2D app
        </Link>
      </nav>
    </div>
  );
}
