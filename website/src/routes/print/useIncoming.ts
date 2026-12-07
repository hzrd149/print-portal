// Documents arriving from outside the page: `/app?reprint=<server>:<job>` from
// the jobs list, and `/app?share=<id>` from the service worker's share target.
import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { useActiveAccount } from 'applesauce-react/hooks';
import { useServerList } from '@/hooks/useServers';
import { library } from '@/lib/library';
import { takeShare } from '@/lib/print/shared';
import { loadReprint, parseReprint, stageBytes } from '@/lib/print/stage';
import { tray } from '@/lib/print/store';
import type { StagedDoc } from '@print-portal/client/documents';

/** Each parameter value is handled once, even when effects run twice. */
const handled = new Set<string>();

export function useIncoming(openNote: (text: string) => void) {
  const [params, setParams] = useSearchParams();
  const { servers, active, setActive } = useServerList();
  const user = useActiveAccount()?.pubkey;
  const reprint = params.get('reprint');
  const share = params.get('share');

  useEffect(() => {
    if (!reprint && !share) return;
    setParams(
      (p) => {
        p.delete('reprint');
        p.delete('share');
        return p;
      },
      { replace: true },
    );
  }, [reprint, share, setParams]);

  useEffect(() => {
    if (!reprint || handled.has(`r:${reprint}`)) return;
    handled.add(`r:${reprint}`);
    const target = parseReprint(reprint);
    if (!target) {
      toast.error("That reprint link doesn't look right");
      return;
    }
    if (servers.some((s) => s.pubkey === target.server) && active?.pubkey !== target.server) setActive(target.server);
    loadReprint(library, target.server, target.job, user).then(
      ({ doc, options, record }) => {
        if (!tray.add([doc], 'reprint', options).length) {
          toast.info(`${record.name} is already in the tray`);
          return;
        }
        tray.setPrinter(record.printer);
        toast.success(`${record.name} is back in the tray`, {
          description: 'With the settings it printed with. Check them, then press Print.',
        });
      },
      (e: unknown) =>
        toast.error("Couldn't print that job again", { description: e instanceof Error ? e.message : String(e) }),
    );
  }, [reprint, servers, active, setActive, user]);

  useEffect(() => {
    if (!share || handled.has(`s:${share}`)) return;
    handled.add(`s:${share}`);
    void (async () => {
      const shared = await takeShare(share).catch(() => undefined);
      if (!shared) {
        toast.error("The shared files didn't arrive", { description: 'Try sharing them to Print Portal again.' });
        return;
      }
      const docs: StagedDoc[] = [];
      const errors: string[] = [];
      for (const file of shared.files) {
        try {
          docs.push(await stageBytes(file.name, file.bytes));
        } catch (e) {
          errors.push(e instanceof Error ? e.message : String(e));
        }
      }
      errors.push(...(shared.skipped ?? []));
      const added = tray.add(docs, 'share');
      if (added.length)
        toast.success(
          added.length === 1 ? `${added[0].name} is ready to print` : `${added.length} shared files are ready`,
        );
      else if (docs.length)
        toast.info(docs.length === 1 ? 'That file is already in the tray' : 'Those files are already in the tray');
      const text = shared.text;
      if (text && !docs.length && !errors.length) openNote(text);
      else if (text)
        // Files came with text (a title or link): offer it rather than drop it.
        toast('The share also had some text', {
          description: 'Print it as a note, or leave it out.',
          action: { label: 'Make a note', onClick: () => openNote(text) },
        });
      for (const error of errors) toast.error("Couldn't add a shared file", { description: error });
    })();
  }, [share, openNote]);
}
