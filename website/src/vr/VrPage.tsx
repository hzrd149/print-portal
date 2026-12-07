// /vr: the immersive print station. Full screen, outside the app layout but
// inside the providers, so it shares the accounts, saved servers, connections,
// query cache, print tray, local library and job watcher with the 2D app. A
// small 2D gate signs in and picks a server; the station then runs in WebXR,
// or with mouse and touch where there is no headset.
import '@fontsource/orbitron/700.css';
import '@fontsource/orbitron/900.css';
import '@fontsource/share-tech-mono/400.css';
import './vr.css';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useActiveAccount } from 'applesauce-react/hooks';
import { toast } from 'sonner';
import { ACCEPT, MAX_STAGED, printableName } from '@print-portal/client/documents';
import { errorText } from '@print-portal/client/jobs';
import { JobWatcher } from '@/components/jobs/JobWatcher';
import { usePageDrop } from '@/components/print/useIntake';
import { useServerList } from '@/hooks/useServers';
import { connectTarget } from '@/lib/servers';
import { Audio as Synth } from './audio';
import { makeThumb } from './thumbs';
import { useVrBridge } from './useVrBridge';
import { VrGate } from './VrGate';
import { VrStation, type StationControl } from './VrStation';

export const VR_TITLE = 'Print Portal VR';

/** Whether this browser can open an immersive VR session (without loading three.js). */
async function vrSupported() {
  try {
    return !!(await navigator.xr?.isSessionSupported('immersive-vr'));
  } catch {
    return false;
  }
}

/** `/vr?server=<nprofile>` (and old VR portal links, redirected here) adds the server and makes it active. */
function useServerParam() {
  const location = useLocation();
  const navigate = useNavigate();
  const { add } = useServerList();
  const target = connectTarget(location.search, location.hash);
  const open = useEffectEvent((value: string) => {
    try {
      add(value, '', true);
    } catch (e) {
      toast.error("That server link didn't work", { description: errorText(e) });
    }
    void navigate('/vr', { replace: true });
  });
  useEffect(() => {
    if (target) open(target);
  }, [target]);
}

/** The station keeps its own dark look whatever the site theme is, dialogs and menus included. */
function useDarkTheme() {
  useEffect(() => {
    const root = document.documentElement;
    const was = root.classList.contains('dark');
    root.classList.add('dark');
    return () => void root.classList.toggle('dark', was);
  }, []);
}

export function VrPage() {
  const account = useActiveAccount();
  useServerParam();
  useDarkTheme();
  useEffect(() => {
    document.title = VR_TITLE;
  }, []);

  return (
    <div className="vr-root dark">
      {account ? (
        <VrSession key={account.pubkey} />
      ) : (
        <>
          <Backdrop />
          <VrGate />
        </>
      )}
    </div>
  );
}

function Backdrop({ gone = false }: { gone?: boolean }) {
  return (
    <div className={gone ? 'vr-backdrop gone' : 'vr-backdrop'} aria-hidden>
      <div className="sun" />
      <div className="grid" />
    </div>
  );
}

/** The signed-in VR view: the station behind the gate, then the station alone. */
function VrSession() {
  const [audio] = useState(() => new Synth());
  const bridge = useVrBridge({ thumb: makeThumb });
  const name = bridge.state.name;
  const [control, setControl] = useState<StationControl>();
  const [error, setError] = useState<string>();
  const [vr, setVr] = useState(false);
  const [inWorld, setInWorld] = useState(false);
  const [visited, setVisited] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [hint, setHint] = useState(true);
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void vrSupported().then(setVr);
  }, []);
  // The soundtrack ends with the VR view.
  useEffect(() => () => audio.stop(), [audio]);

  const stage = async (picked: File[]) => {
    await bridge.stage(picked);
    audio.play(bridge.message.tone === 'error' ? 'error' : 'load');
    if (!inWorld && bridge.message.tone === 'error')
      toast.error("Couldn't add a file", { description: bridge.message.text });
  };
  const dragging = usePageDrop((dropped) => void stage(dropped));

  const enterVR = async () => {
    if (!control) return;
    try {
      // requestSession needs the click's user activation, so nothing is awaited before it.
      const entering = control.enterVR();
      audio.start();
      await entering;
      setPresenting(true);
    } catch (e) {
      bridge.say(errorText(e), 'error');
      setError(errorText(e));
    }
  };

  const enter = (immersive: boolean) => {
    const entering = immersive ? enterVR() : undefined;
    audio.start();
    audio.play('boot');
    setInWorld(true);
    setVisited(true);
    setError(undefined);
    bridge.say(`Welcome, ${name || 'operator'}`, 'ok');
    setTimeout(() => setHint(false), 9000);
    return entering;
  };

  const exit = async () => {
    if (control?.inVR()) await control.exitVR();
    setInWorld(false);
  };

  // Dev builds expose the bridge and a way in without a server, for browser automation.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    Object.assign(window, { portal: { bridge, enter3D: () => enter(false) } });
  });

  // Desktop keys: look around, print, leave.
  useEffect(() => {
    if (!inWorld || presenting) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest('input, textarea, [role="dialog"]')) return;
      if (e.key === 'ArrowLeft') control?.look(-40, 0);
      else if (e.key === 'ArrowRight') control?.look(40, 0);
      else if (e.key === 'ArrowUp') control?.look(0, -30);
      else if (e.key === 'ArrowDown') control?.look(0, 30);
      else if (e.key === 'p' || e.key === 'P') bridge.print();
      else if (e.key === 'Escape') setInWorld(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inWorld, presenting, control, bridge]);

  const pickFolder = (list: FileList | null) => {
    const all = [...(list ?? [])];
    // Skip hidden files and anything the printer cannot take, in a stable order.
    const picked = all
      .filter((f) => printableName(f.name) && !f.webkitRelativePath.split('/').some((part) => part.startsWith('.')))
      .sort((a, b) => a.webkitRelativePath.localeCompare(b.webkitRelativePath));
    if (!picked.length) {
      toast.error('No printable files in that folder', { description: `${all.length} skipped` });
      return;
    }
    void stage(picked.slice(0, MAX_STAGED)).then(() => {
      if (picked.length > MAX_STAGED)
        toast.info(`Added the first ${MAX_STAGED}`, {
          description: `${picked.length - MAX_STAGED} more printable files are left in the folder`,
        });
    });
  };

  return (
    <>
      <Backdrop gone={!!control} />
      <VrStation
        bridge={bridge}
        audio={audio}
        name={name}
        vrAvailable={vr}
        onReady={setControl}
        onError={(e) => setError(errorText(e))}
        onExit={() => void exit()}
        onPickFiles={() => files.current?.click()}
        onVrEnd={() => setPresenting(false)}
        onToggleVR={() => void (control?.inVR() ? control.exitVR() : enterVR())}
      />
      {!inWorld && (
        <VrGate
          launch={{
            prepared: !!control,
            vr,
            visited,
            error,
            onEnterVR: () => void enter(true),
            onEnter3D: () => void enter(false),
            onPickFiles: () => files.current?.click(),
            onPickFolder: () => folder.current?.click(),
          }}
        />
      )}
      {inWorld && !presenting && (
        <div className="vr-hud">
          <p className={hint ? 'vr-hint' : 'vr-hint gone'}>
            Drag to look around · Drag a data shard into the printer · Throw job cards in the shredder
          </p>
          <div className="flex gap-2">
            <button type="button" className="vr-button" onClick={() => setInWorld(false)}>
              MENU
            </button>
            {vr && (
              <button type="button" className="vr-button hot" onClick={() => void enterVR()}>
                ENTER VR
              </button>
            )}
          </div>
        </div>
      )}
      {dragging && (
        <div className="vr-dropping">
          <span>DROP FILES TO STAGE THEM</span>
        </div>
      )}
      <input
        ref={files}
        type="file"
        multiple
        hidden
        accept={ACCEPT}
        onChange={(e) => {
          const picked = [...(e.target.files ?? [])];
          e.target.value = '';
          void stage(picked);
        }}
      />
      <input
        ref={folder}
        type="file"
        multiple
        hidden
        {...{ webkitdirectory: '' }}
        onChange={(e) => {
          pickFolder(e.target.files);
          e.target.value = '';
        }}
      />
      {/* Keyed by account (through VrSession) so a switch never keeps polling the previous account's jobs. */}
      <JobWatcher />
    </>
  );
}
