// Watches the query cache for the signed-in user's job results (`jobs_list`,
// `jobs_get`), wherever they were fetched, and reports each job once when it
// finishes. A fresher `jobs_get` result is copied into the cached lists so
// every view agrees, and the lists and stats are refetched.
import type { Query, QueryClient } from '@tanstack/react-query';
import { toolKey } from '@/hooks/useTool';
import type { Job } from '../../../../napplet/src/protocol';
import { JobTracker, isTerminal, jobRef, type JobFinished } from './job-model';

/** A job the watcher keeps polling. */
export interface ActiveJob {
  key: string;
  server: string;
  job: Job;
}

export interface WatchHandlers {
  onFinish(event: JobFinished): void;
  /** Called with the not-yet-finished jobs whenever that set changes. */
  onActive?(jobs: ActiveJob[]): void;
}

type ToolKey = [string, string, string, string, Record<string, unknown>?];

function jobsIn(query: Query): { server: string; user: string; name: string; jobs: Job[] } | undefined {
  const [tag, server, user, name] = query.queryKey as ToolKey;
  if (tag !== 'tool' || typeof server !== 'string' || typeof user !== 'string') return undefined;
  const data = query.state.data as { jobs?: Job[] } | Job | undefined;
  if (!data) return undefined;
  if (name === 'jobs_list' && Array.isArray((data as { jobs?: Job[] }).jobs))
    return { server, user, name, jobs: (data as { jobs: Job[] }).jobs };
  if ((name === 'jobs_get' || name === 'jobs_cancel') && typeof (data as Job).id === 'string')
    return { server, user, name, jobs: [data as Job] };
  return undefined;
}

/** Replace `job` in every cached `jobs_list` page of `server` that holds an older copy. */
function patchLists(qc: QueryClient, server: string, user: string, job: Job): boolean {
  let changed = false;
  for (const q of qc.getQueryCache().findAll({ queryKey: toolKey(server, user, 'jobs_list') })) {
    const data = q.state.data as { jobs: Job[] } | undefined;
    const old = data?.jobs.find((j) => j.id === job.id);
    if (!data || !old || (old.status === job.status && old.reason === job.reason)) continue;
    changed = true;
    qc.setQueryData(q.queryKey, { ...data, jobs: data.jobs.map((j) => (j.id === job.id ? job : j)) });
  }
  return changed;
}

/** Start watching; returns the function that stops it. */
export function watchJobCache(qc: QueryClient, user: string, handlers: WatchHandlers): () => void {
  const tracker = new JobTracker();
  const active = new Map<string, ActiveJob>();
  let activeSig = '';

  const publish = () => {
    const sig = [...active.keys()].sort().join(',');
    if (sig === activeSig) return;
    activeSig = sig;
    handlers.onActive?.([...active.values()]);
  };

  const seeQuery = (query: Query) => {
    const found = jobsIn(query);
    if (!found || found.user !== user) return;
    for (const job of found.jobs) {
      const key = jobRef(found.server, job.id);
      const finished = tracker.observe(found.server, job);
      if (isTerminal(job)) active.delete(key);
      else active.set(key, { key, server: found.server, job });
      if (found.name !== 'jobs_list' && patchLists(qc, found.server, user, job)) {
        void qc.invalidateQueries({ queryKey: toolKey(found.server, user, 'jobs_stats') });
        void qc.invalidateQueries({ queryKey: toolKey(found.server, user, 'jobs_list') });
      }
      if (finished) handlers.onFinish(finished);
    }
  };

  const cache = qc.getQueryCache();
  for (const q of cache.getAll()) seeQuery(q);
  publish();
  const unsubscribe = cache.subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'success') {
      seeQuery(event.query);
      publish();
    } else if (event.type === 'added' && event.query.state.data !== undefined) {
      seeQuery(event.query);
      publish();
    }
  });
  return unsubscribe;
}
