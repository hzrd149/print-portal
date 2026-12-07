import {
  ChartColumnIcon,
  ListChecksIcon,
  Loader2Icon,
  PrinterIcon,
  RotateCwIcon,
  SearchXIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import { useSearchParams } from 'react-router';
import { EmptyState } from '@/components/app/EmptyState';
import { LinkButton } from '@/components/app/LinkButton';
import { Page, PageHeader } from '@/components/app/PageHeader';
import { filterJobs, hasFilters, readFilters, writeFilters, type JobFilters } from '@/components/jobs/job-model';
import { JobDetailSheet } from '@/components/jobs/JobDetailSheet';
import { JobFiltersBar } from '@/components/jobs/JobFiltersBar';
import { JobList } from '@/components/jobs/JobList';
import { NotifyToggle } from '@/components/jobs/NotifyToggle';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAllJobs } from './useAllJobs';

export function JobsPage() {
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const selected = params.get('job');
  const { rows, servers, loading, fetching, more, loadMore, refetch } = useAllJobs();

  const setFilters = (change: Partial<JobFilters>) => setParams(writeFilters(params, change), { replace: true });
  const open = (key: string) => {
    const next = new URLSearchParams(params);
    next.set('job', key);
    setParams(next);
  };
  const close = () => {
    const next = new URLSearchParams(params);
    next.delete('job');
    setParams(next, { replace: true });
  };

  const printers = [...new Set(rows.map((r) => r.job.printer))].sort();
  const shown = filterJobs(rows, filters);
  const failing = servers.filter((s) => s.problem);
  const multiServer = servers.length > 1;
  const selectedRow = rows.find((r) => r.key === selected);

  return (
    <Page>
      <PageHeader
        title="Jobs"
        description={multiServer ? 'Everything you sent, on every server.' : 'Everything you sent to this server.'}
        actions={
          <>
            <NotifyToggle />
            <LinkButton to="/app/usage" variant="outline" size="sm">
              <ChartColumnIcon />
              Usage
            </LinkButton>
            <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={fetching}>
              {fetching ? <Loader2Icon className="animate-spin" /> : <RotateCwIcon />}
              Refresh
            </Button>
          </>
        }
      />

      {failing.map((s) => (
        <Alert key={s.pubkey} variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>
            Couldn't load jobs from {s.name}: {s.problem!.title.replace(/^./, (c) => c.toLowerCase())}
          </AlertTitle>
          <AlertDescription>{s.problem!.hint}</AlertDescription>
        </Alert>
      ))}

      {(rows.length > 0 || hasFilters(filters)) && (
        <JobFiltersBar
          filters={filters}
          onChange={setFilters}
          printers={printers}
          servers={servers.map((s) => ({ pubkey: s.pubkey, name: s.name }))}
        />
      )}

      {loading && rows.length === 0 ? (
        <JobsSkeleton />
      ) : rows.length === 0 ? (
        failing.length === servers.length ? null : (
          <EmptyState
            icon={ListChecksIcon}
            title="No print jobs yet"
            action={
              <LinkButton to="/app">
                <PrinterIcon />
                Print something
              </LinkButton>
            }
          >
            When you print a document, it shows up here with its progress from upload to the paper tray.
          </EmptyState>
        )
      ) : shown.length === 0 ? (
        <EmptyState
          icon={SearchXIcon}
          title="No jobs match"
          action={
            <Button
              variant="outline"
              onClick={() =>
                setFilters({
                  q: '',
                  status: undefined,
                  printer: undefined,
                  server: undefined,
                  from: undefined,
                  to: undefined,
                })
              }
            >
              Clear filters
            </Button>
          }
        >
          Try another search or fewer filters{more ? ', or load older jobs' : ''}.
        </EmptyState>
      ) : (
        <>
          <p className="sr-only" aria-live="polite">
            {shown.length} {shown.length === 1 ? 'job' : 'jobs'} shown
          </p>
          <JobList rows={shown} onOpen={open} showServer={multiServer} />
        </>
      )}

      {more && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={loadMore} disabled={fetching}>
            {fetching && <Loader2Icon className="animate-spin" />}
            Load older jobs
          </Button>
        </div>
      )}

      <JobDetailSheet selected={selected} initial={selectedRow?.job} onClose={close} />
    </Page>
  );
}

function JobsSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-label="Loading jobs" role="status">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="paper flex items-center gap-3 p-3">
          <Skeleton className="size-10 rounded-xl" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}
