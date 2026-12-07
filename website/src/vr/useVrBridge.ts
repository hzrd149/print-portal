// The React half of the VR bridge: reads the same state the 2D app shows (the
// print tray, the active server's printers, jobs and connection, the signer)
// and pushes it into one `VrBridge`, whose actions call the same functions
// the print and jobs screens call.
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePrintSetup } from '@/components/print/hooks';
import { useSend } from '@/components/print/useSend';
import { useDocumentVisible } from '@/components/jobs/useDocumentVisible';
import { useProfile } from '@/hooks/useProfile';
import { toolKey, usePrinters, useTool, useToolMutation } from '@/hooks/useTool';
import { statusLabel } from '@/lib/connections';
import { fitOptions } from '@/lib/print/options';
import { stageFiles } from '@/lib/print/stage';
import { tray } from '@/lib/print/store';
import { signing } from '@/lib/signing';
import { buildState, VrBridge, type BridgeOptions } from './bridge';

/** How often the job list is asked again while the VR view is open (the job watcher polls running jobs faster). */
const LIST_INTERVAL = 30_000;

export function useVrBridge(options: BridgeOptions = {}) {
  const [bridge] = useState(() => new VrBridge(options));
  const setup = usePrintSetup();
  const { handle, printer, caps } = setup;
  const { send } = useSend(setup);
  const list = usePrinters().data;
  const visible = useDocumentVisible();
  const jobs = useTool('jobs_list', { offset: 0 }, { refetchInterval: visible ? LIST_INTERVAL : false });
  const cancel = useToolMutation('jobs_cancel');
  const queryClient = useQueryClient();
  const { name } = useProfile(handle.user ?? '');
  const pendingSigner = useSyncExternalStore(signing.subscribe, signing.getSnapshot);

  // Keep the batch settings to what the chosen queue supports, as the print screen does.
  useEffect(() => {
    if (caps) tray.setBatch(fitOptions(tray.getSnapshot().batch, caps));
  }, [caps]);

  const state = buildState({
    tray: setup.state,
    list,
    printer,
    connection: { ready: handle.status === 'ready', label: statusLabel(handle.status), problem: handle.problem },
    account: handle.account,
    name,
    jobs: jobs.data?.jobs,
    signing: pendingSigner,
  });

  useEffect(() => {
    bridge.setActions({
      setPrinter: (name) => tray.setPrinter(name),
      setOptions: (options) => tray.setBatch(options),
      stage: async (files) => {
        const { docs, errors } = await stageFiles(files);
        const added = tray.add(docs, 'file').length;
        return { added, skipped: docs.length - added, errors };
      },
      remove: (id) => tray.remove(id),
      send: (id) => send([id]),
      cancelJob: (id) => cancel.mutateAsync({ id }),
      refreshJobs: () =>
        queryClient.invalidateQueries({ queryKey: toolKey(handle.server?.pubkey, handle.user, 'jobs_list') }),
    });
  });

  useEffect(() => {
    bridge.update(state);
  }, [bridge, state]);

  return bridge;
}
