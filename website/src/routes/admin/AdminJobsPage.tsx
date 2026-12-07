import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRightIcon, FilterXIcon, ListChecksIcon, RotateCwIcon } from 'lucide-react';
import { jobOptionsText } from '@print-portal/client/jobs';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';
import { AccountPicker } from '@/components/admin/AccountPicker';
import { JobStatusBadge, Pager, QueryProblem } from '@/components/admin/common';
import { FilterSelect } from '@/components/admin/FilterSelect';
import { JOB_STATUSES, fullTime, shortId, statusInfo, timeAgo } from '@/components/admin/format';
import { JobDetailSheet } from '@/components/admin/JobDetailSheet';
import type { AdminJob as Job } from '@/components/admin/jobs';
import { toastProblem } from '@/components/admin/notify';
import { keyParam, pageOffset } from '@/components/admin/params';
import { useAccountKeys } from '@/components/admin/useAccountKeys';
import { UserChip } from '@/components/nostr/UserChip';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useProfile } from '@/hooks/useProfile';
import { useServer } from '@/hooks/useServers';
import { toolKey, useTool } from '@/hooks/useTool';
import { cn } from '@/lib/utils';
import type { PrinterAccess, PrinterStats } from '../../../../napplet/src/protocol';

type PrintersPage = { printers: PrinterStats[]; users: PrinterAccess[] };

export function AdminJobsPage() {
  const [params, setParams] = useSearchParams();
  const owner = keyParam(params.get('owner'));
  const printer = params.get('printer') ?? undefined;
  const status = params.get('status') ?? undefined;
  const selected = params.get('job') ?? undefined;
  const offset = pageOffset(params.get('offset'));

  const server = useServer();
  const queryClient = useQueryClient();
  const args = {
    offset,
    ...(owner ? { owner } : {}),
    ...(printer ? { printer } : {}),
    ...(status ? { status } : {}),
  };
  const list = useTool<{ jobs: Job[] }>('admin_jobs_list', args, { placeholderData: (previous) => previous });
  const access = useTool<PrintersPage>('admin_printers_list', { offset: 0 });
  const [checking, setChecking] = useState(false);

  const update = (changes: Record<string, string | undefined>, resetPage = true) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined || value === '') next.delete(key);
      else next.set(key, value);
    }
    if (resetPage) next.delete('offset');
    setParams(next, { replace: true });
  };

  /** Ask CUPS about every unfinished job on this page, then reload the list (as the napplet does). */
  const refresh = async () => {
    const client = server.client;
    if (!client) return;
    setChecking(true);
    try {
      const pending = (list.data?.jobs ?? []).filter((j) => statusInfo(j.status).active);
      await Promise.all(pending.map((j) => client.call('admin_jobs_get', { id: j.id })));
      await queryClient.invalidateQueries({
        queryKey: toolKey(server.server?.pubkey, server.user, 'admin_jobs_list'),
      });
    } catch (e) {
      toastProblem(e, 'Could not check the printer');
    } finally {
      setChecking(false);
    }
  };

  const jobs = list.data?.jobs;
  const filtered = !!(owner || printer || status);
  const queues = access.data?.printers.map((p) => p.name) ?? server.printers?.printers ?? [];
  const accounts = useAccountKeys();

  return (
    <Page>
      <PageHeader
        title="All jobs"
        description="Every job on this server, newest first."
        actions={
          <Button variant="outline" size="sm" onClick={() => void refresh()} disabled={checking || !server.client}>
            <RotateCwIcon className={cn((checking || list.isFetching) && 'animate-spin')} />
            Refresh
          </Button>
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" role="group" aria-label="Filters">
        <AccountPicker
          accounts={accounts.keys}
          complete={accounts.complete}
          value={owner}
          onChange={(pubkey) => update({ owner: pubkey })}
          placeholder="Anyone"
          className="sm:w-64"
        />
        <div className="flex gap-2">
          <FilterSelect
            label="Printer filter"
            allLabel="All printers"
            value={printer}
            options={queues.map((q) => ({ value: q, label: q }))}
            onChange={(value) => update({ printer: value })}
            className="flex-1 sm:flex-none"
          />
          <FilterSelect
            label="Status filter"
            allLabel="Any status"
            value={status}
            options={JOB_STATUSES.map((s) => ({ value: s, label: statusInfo(s).label }))}
            onChange={(value) => update({ status: value })}
            className="flex-1 sm:flex-none"
          />
        </div>
        {filtered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => update({ owner: undefined, printer: undefined, status: undefined })}
          >
            <FilterXIcon />
            Clear filters
          </Button>
        )}
      </div>

      {list.error && !jobs && <QueryProblem error={list.error} onRetry={() => void list.refetch()} />}
      {!jobs && !list.error && (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-16 rounded-2xl" />
          ))}
        </div>
      )}

      {jobs && !jobs.length && (
        <EmptyState
          icon={ListChecksIcon}
          title={filtered ? 'No jobs match' : offset ? 'No more jobs' : 'No jobs yet'}
          action={
            filtered ? (
              <Button
                variant="outline"
                onClick={() => update({ owner: undefined, printer: undefined, status: undefined })}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        >
          {filtered ? 'Try another printer, status or person.' : 'Print jobs from every account appear here.'}
        </EmptyState>
      )}

      {jobs && jobs.length > 0 && (
        <ul className={cn('paper flex flex-col divide-y overflow-hidden', list.isPlaceholderData && 'opacity-60')}>
          {jobs.map((job) => (
            <li key={job.id}>
              <JobRow job={job} onOpen={() => update({ job: job.id }, false)} />
            </li>
          ))}
        </ul>
      )}

      {jobs && (
        <Pager
          offset={offset}
          count={jobs.length}
          noun="Jobs"
          busy={list.isFetching}
          onChange={(next) => update({ offset: next ? String(next) : undefined }, false)}
        />
      )}

      <JobDetailSheet id={selected} onClose={() => update({ job: undefined }, false)} />
    </Page>
  );
}

function JobRow({ job, onOpen }: { job: Job; onOpen(): void }) {
  const settings = jobOptionsText(job);
  const { name } = useProfile(job.owner);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none md:grid-cols-[minmax(0,14rem)_8rem_minmax(0,1fr)_7rem_auto]"
      aria-label={`${name}'s job ${shortId(job.id)} on ${job.printer}, ${statusInfo(job.status).label}, ${timeAgo(job.created)}`}
    >
      <UserChip pubkey={job.owner} />
      <span className="flex items-center justify-end gap-2 md:order-last">
        <JobStatusBadge status={job.status} />
        <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
      </span>
      <span className="truncate text-sm font-medium md:order-none">{job.printer}</span>
      <span className="col-span-2 flex min-w-0 flex-col text-xs text-muted-foreground max-md:order-1 md:col-span-1">
        <span className="truncate">
          <span className="font-mono">{shortId(job.id)}</span>
          {settings && ` · ${settings}`}
        </span>
        {job.reason && <span className="truncate text-warning-foreground dark:text-warning">{job.reason}</span>}
      </span>
      <span className="text-right text-xs text-muted-foreground" title={fullTime(job.created)}>
        {timeAgo(job.created)}
      </span>
    </button>
  );
}
