// Mounted once in the signed-in app: keeps an eye on the user's unfinished
// jobs on every connected server and says so when one finishes, fails or is
// cancelled (a toast, plus a browser notification when the user opted in).
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useActiveAccount } from 'applesauce-react/hooks';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useLibraryVersion } from '@/hooks/useLibrary';
import { useServerStatuses } from '@/hooks/useServers';
import { toolQueryOptions } from '@/hooks/useTool';
import { library } from '@/lib/library';
import type { Job } from '../../../../napplet/src/protocol';
import { fallbackName, finishedMessage, jobRef, type JobFinished } from './job-model';
import { shouldNotify } from './notify';
import { pollInterval, useDocumentVisible } from './useDocumentVisible';
import { watchJobCache, type ActiveJob } from './watch';

/** Jobs older than this are not polled in the background (an `unknown` job can stay unknown). */
const WATCH_FOR_MS = 24 * 3600_000;
/** How often the first page of each server's jobs is refreshed while the tab is visible. */
const LIST_INTERVAL = 60_000;

export function JobWatcher() {
  const user = useActiveAccount()?.pubkey;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const visible = useDocumentVisible();
  const handles = useServerStatuses().filter((h) => h.client && h.user === user);
  const [active, setActive] = useState<ActiveJob[]>([]);
  const navigateRef = useRef(navigate);
  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);

  useEffect(() => {
    if (!user) return;
    return watchJobCache(qc, user, {
      onFinish: (event) => void announce(event, (path) => navigateRef.current(path)),
      onActive: (jobs) => setActive(jobs.filter((a) => Date.now() - a.job.created < WATCH_FOR_MS)),
    });
  }, [qc, user]);

  // The newest page of each connected server, so jobs sent from anywhere are seen.
  useQueries({
    queries: handles.map((h) => ({
      ...toolQueryOptions<{ jobs: Job[] }>(h, 'jobs_list', { offset: 0 }),
      refetchInterval: visible ? LIST_INTERVAL : false,
    })),
  });

  // A new local record means a job was just sent: look at the lists again.
  const libraryVersion = useLibraryVersion();
  useEffect(() => {
    if (!user || libraryVersion === 0) return;
    void qc.invalidateQueries({
      predicate: (q) => q.queryKey[0] === 'tool' && q.queryKey[2] === user && q.queryKey[3] === 'jobs_list',
    });
  }, [qc, user, libraryVersion]);

  useQueries({
    queries: active.flatMap((a) => {
      const h = handles.find((x) => x.server?.pubkey === a.server);
      return h
        ? [
            {
              ...toolQueryOptions<Job>(h, 'jobs_get', { id: a.job.id }),
              refetchInterval: pollInterval(visible),
              refetchIntervalInBackground: true,
            },
          ]
        : [];
    }),
  });
  return null;
}

async function announce({ server, job }: JobFinished, go: (path: string) => void) {
  const record = await library.get(server, job.id).catch(() => undefined);
  const name = record?.name || fallbackName(job.id);
  const { title, body, tone } = finishedMessage(name, job);
  const path = `/app/jobs?job=${encodeURIComponent(jobRef(server, job.id))}`;
  const action = { label: 'View', onClick: () => go(path) };
  if (tone === 'success') toast.success(title, { description: body, action });
  else if (tone === 'destructive') toast.error(title, { description: body, action });
  else toast(title, { description: body, action });
  if (!shouldNotify()) return;
  try {
    const n = new Notification(title, { body, tag: jobRef(server, job.id), icon: notificationIcon() });
    n.onclick = () => {
      window.focus();
      go(path);
      n.close();
    };
  } catch {
    // Some mobile browsers only allow notifications from a service worker.
  }
}

function notificationIcon() {
  return `${import.meta.env.BASE_URL}icon-256.png`;
}
