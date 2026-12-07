// The signed-in user's jobs on every saved server, page by page, merged with
// the local library's filenames.
import { useQueries } from '@tanstack/react-query';
import { useState } from 'react';
import { mergeJobs, type JobRow, type ServerJobs } from '@/components/jobs/job-model';
import { useJobRecords } from '@/hooks/useLibrary';
import { useServerClients, type ServerHandle } from '@/hooks/useServers';
import { toolQueryOptions } from '@/hooks/useTool';
import { describeProblem, type Problem } from '@/lib/errors';
import { serverLabel } from '@/lib/servers';
import type { Job } from '../../../../napplet/src/protocol';

/** `jobs_list` returns this many jobs per page; a shorter page is the last. */
export const PAGE_SIZE = 50;

export interface ServerJobsState {
  handle: ServerHandle;
  pubkey: string;
  name: string;
  /** Still connecting or loading its first page. */
  loading: boolean;
  /** Why this server's jobs could not be shown. */
  problem?: Problem;
  /** Whether an older page may exist. */
  more: boolean;
}

export function useAllJobs() {
  const handles = useServerClients().filter((h) => h.server);
  const user = handles.find((h) => h.user)?.user;
  const [pages, setPages] = useState<Record<string, number>>({});

  const specs = handles.flatMap((h) =>
    Array.from({ length: pages[h.server!.pubkey] ?? 1 }, (_, i) => ({ h, offset: i * PAGE_SIZE })),
  );
  const results = useQueries({
    queries: specs.map(({ h, offset }) => toolQueryOptions<{ jobs: Job[] }>(h, 'jobs_list', { offset })),
  });
  const records = useJobRecords(user);

  const lists: ServerJobs[] = [];
  const servers: ServerJobsState[] = handles.map((h) => {
    const pubkey = h.server!.pubkey;
    const own = specs.map((s, i) => ({ ...s, r: results[i] })).filter((x) => x.h === h);
    const jobs = own.flatMap((x) => x.r.data?.jobs ?? []);
    const name = serverLabel(h.server!);
    lists.push({ server: pubkey, serverName: name, jobs });
    const error = own.find((x) => x.r.error)?.r.error;
    const last = own[own.length - 1]?.r.data;
    const connecting = h.status !== 'ready' && h.status !== 'error';
    return {
      handle: h,
      pubkey,
      name,
      loading: connecting || (h.status === 'ready' && !own[0]?.r.data && !error),
      problem: h.status === 'error' ? h.problem : error ? describeProblem(error) : undefined,
      more: !!last && last.jobs.length >= PAGE_SIZE,
    };
  });

  const rows: JobRow[] = mergeJobs(lists, records.data);
  const fetching = results.some((r) => r.isFetching);

  return {
    user,
    rows,
    servers,
    /** Nothing to show yet because every server is still loading. */
    loading: servers.length > 0 && servers.every((s) => s.loading),
    fetching,
    more: servers.some((s) => s.more),
    loadMore: () =>
      setPages((p) => {
        const next = { ...p };
        for (const s of servers) if (s.more) next[s.pubkey] = (p[s.pubkey] ?? 1) + 1;
        return next;
      }),
    refetch: () => Promise.all(results.filter((_, i) => specs[i].h.client).map((r) => r.refetch())),
  };
}
