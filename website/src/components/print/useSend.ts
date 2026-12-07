import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { jobMessage } from '@/components/jobs/job-text';
import { INVALIDATES, toolKey } from '@/hooks/useTool';
import { uploadLarge } from '@/lib/print/blossom';
import { jobLink } from '@/lib/print/format';
import { tray } from '@/lib/print/store';
import type { PrintSetup } from './hooks';

/**
 * Send waiting documents (all of them, or `ids`) to the chosen printer, with
 * toasts, and refresh the jobs and usage queries as each one lands.
 */
export function useSend({ handle, printer, caps, formats, maxBlobBytes, maxPending }: PrintSetup) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const ready = !!(handle.client && handle.server && handle.user && printer);

  const send = (ids?: string[]) => {
    const { client, server, user } = handle;
    if (!client || !server || !user || !printer) return 0;
    const pubkey = server.pubkey;
    return tray.send(
      {
        server: pubkey,
        user,
        client,
        printer,
        caps,
        formats,
        maxBlobBytes,
        maxPending,
        uploadBlob: (doc, onProgress) => uploadLarge(doc, user, onProgress),
        onDone: (item, job) => {
          for (const tool of INVALIDATES.jobs_submit ?? [])
            void queryClient.invalidateQueries({ queryKey: toolKey(pubkey, user, tool) });
          const unconfirmed = job.status === 'unknown' || job.status === 'rejected';
          (unconfirmed ? toast.warning : toast.success)(
            unconfirmed ? `${item.doc.name}: ${jobMessage(job)}` : `${item.doc.name} is on its way to ${printer}`,
            {
              id: `sent-${item.doc.id}`,
              action: { label: 'View job', onClick: () => void navigate(jobLink(pubkey, job.id)) },
            },
          );
        },
        onFailed: (item, problem) =>
          toast.error(problem.title, { id: `failed-${item.doc.id}`, description: `${item.doc.name}: ${problem.hint}` }),
      },
      ids,
    );
  };

  return { send, ready };
}
