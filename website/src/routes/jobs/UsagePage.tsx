import { ChartColumnIcon, ListChecksIcon, PrinterIcon, TriangleAlertIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { EmptyState } from '@/components/app/EmptyState';
import { LinkButton } from '@/components/app/LinkButton';
import { Page, PageHeader } from '@/components/app/PageHeader';
import { JobStatusBadge } from '@/components/jobs/JobStatusBadge';
import { statusInfo } from '@/components/jobs/job-model';
import { breakdown, bucketDays, nextUtcMidnight, readWindow, USAGE_WINDOWS } from '@/components/jobs/usage';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useServer } from '@/hooks/useServers';
import { useTool } from '@/hooks/useTool';
import { describeProblem } from '@/lib/errors';
import { serverLabel } from '@/lib/servers';
import { cn } from '@/lib/utils';
import type { JobStats } from '../../../../napplet/src/protocol';

const chartConfig = {
  jobs: { label: 'Jobs', color: 'var(--chart-1)' },
  copies: { label: 'Copies', color: 'var(--chart-2)' },
} satisfies ChartConfig;

const TONE_BAR: Record<string, string> = {
  success: 'bg-success',
  info: 'bg-cyan',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
  secondary: 'bg-muted-foreground/50',
};

export function UsagePage() {
  const [params, setParams] = useSearchParams();
  const days = readWindow(params.get('days'));
  const { server, status, problem, user } = useServer();
  // Keep the previous window's numbers while a new window loads, but never another server's or account's.
  const stats = useTool<JobStats>(
    'jobs_stats',
    { days },
    {
      placeholderData: (prev, prevQuery) =>
        prevQuery?.queryKey[1] === server?.pubkey && prevQuery?.queryKey[2] === user ? prev : undefined,
    },
  );
  const error = stats.error ? describeProblem(stats.error) : status === 'error' ? problem : undefined;
  const data = stats.data;
  const windowJobs = data?.days.reduce((n, d) => n + d.jobs, 0) ?? 0;
  const windowCopies = data?.days.reduce((n, d) => n + d.copies, 0) ?? 0;

  return (
    <Page>
      <PageHeader
        title="Usage"
        description={
          server
            ? `Today's quota and your printing on ${serverLabel(server)}.`
            : "Today's quota and your printing over time."
        }
        actions={
          <ToggleGroup
            variant="outline"
            size="sm"
            value={[String(days)]}
            onValueChange={(values) => {
              const next = values.find((v) => v !== String(days));
              if (!next) return;
              const p = new URLSearchParams(params);
              p.set('days', next);
              setParams(p, { replace: true });
            }}
            aria-label="Time window"
          >
            {USAGE_WINDOWS.map((w) => (
              <ToggleGroupItem key={w} value={String(w)} aria-label={`Last ${w} days`} className="px-3">
                {w === 365 ? '1 year' : `${w} days`}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        }
      />

      {error && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>{error.title}</AlertTitle>
          <AlertDescription>
            {/Unknown tool|not found/i.test(error.detail)
              ? 'This print server is too old to report usage.'
              : error.hint}
          </AlertDescription>
        </Alert>
      )}

      {!data ? (
        error ? null : (
          <UsageSkeleton />
        )
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <QuotaCard stats={data} />
            <Card className="md:col-span-2">
              <CardHeader>
                <CardTitle className="text-lg">In the last {days === 365 ? 'year' : `${days} days`}</CardTitle>
                <CardDescription>Rejected jobs don't count.</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-4">
                <Stat label="Jobs" value={windowJobs} className="text-primary" />
                <Stat label="Copies" value={windowCopies} className="text-magenta" />
              </CardContent>
            </Card>
          </div>

          {windowJobs === 0 && Object.keys(data.by_status).length === 0 ? (
            <EmptyState
              icon={ChartColumnIcon}
              title="Nothing printed in this window"
              action={
                <LinkButton to="/app">
                  <PrinterIcon />
                  Print something
                </LinkButton>
              }
            >
              Your jobs and copies per day will show up here as a chart once you print.
            </EmptyState>
          ) : (
            <>
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Jobs and copies</CardTitle>
                  <CardDescription>
                    {days <= 30 ? 'Per day' : days <= 90 ? 'Per week' : 'Per month'}, in UTC days.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <UsageChart stats={data} />
                </CardContent>
              </Card>
              <div className="grid gap-4 md:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <ListChecksIcon className="size-5 text-primary" aria-hidden />
                      By status
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <Breakdown
                      rows={breakdown(data.by_status)}
                      label={(key) => <JobStatusBadge status={key} />}
                      bar={(key) => TONE_BAR[statusInfo(key).tone]}
                      name={(key) => statusInfo(key).label}
                    />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-lg">
                      <PrinterIcon className="size-5 text-primary" aria-hidden />
                      By printer
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <Breakdown
                      rows={breakdown(data.by_printer)}
                      label={(key) => <span className="truncate font-medium">{key}</span>}
                      bar={() => 'bg-primary'}
                      name={(key) => key}
                    />
                  </CardContent>
                </Card>
              </div>
            </>
          )}
        </>
      )}
    </Page>
  );
}

function QuotaCard({ stats }: { stats: JobStats }) {
  const { today, daily_jobs, remaining } = stats;
  const share = daily_jobs > 0 ? Math.min(1, today / daily_jobs) : 1;
  const tone = remaining === 0 ? 'bg-destructive' : share >= 0.8 ? 'bg-warning' : 'bg-success';
  const reset = new Date(nextUtcMidnight()).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Today</CardTitle>
        <CardDescription>
          {daily_jobs === 0
            ? 'Your account has no daily jobs.'
            : remaining === 0
              ? `You've used today's quota. It resets at ${reset}.`
              : `${remaining} ${remaining === 1 ? 'job' : 'jobs'} left today. Resets at ${reset}.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="font-heading text-4xl font-semibold tabular-nums">
          {today}
          <span className="text-lg font-normal text-muted-foreground"> / {daily_jobs}</span>
        </p>
        <div
          role="meter"
          aria-label="Today's jobs"
          aria-valuemin={0}
          aria-valuemax={daily_jobs}
          aria-valuenow={Math.min(today, daily_jobs)}
          aria-valuetext={`${today} of ${daily_jobs} jobs used`}
          className="h-3 overflow-hidden rounded-full bg-muted"
        >
          <div className={cn('h-full rounded-full transition-[width]', tone)} style={{ width: `${share * 100}%` }} />
        </div>
      </CardContent>
    </Card>
  );
}

function Stat({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <div className="flex flex-col">
      <span className={cn('font-heading text-4xl font-semibold tabular-nums', className)}>{value}</span>
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
  );
}

function UsageChart({ stats }: { stats: JobStats }) {
  const buckets = bucketDays(stats.days);
  return (
    <>
      <ChartContainer config={chartConfig} className="aspect-auto h-64 w-full" aria-hidden>
        <BarChart data={buckets} margin={{ left: -16, right: 4, top: 8 }} barGap={2}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} />
          <ChartTooltip
            cursor={{ fill: 'var(--muted)', opacity: 0.6 }}
            content={
              <ChartTooltipContent
                labelFormatter={(_, payload) => (payload?.[0]?.payload as { title?: string } | undefined)?.title ?? ''}
              />
            }
          />
          <ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="jobs" fill="var(--color-jobs)" radius={[4, 4, 0, 0]} maxBarSize={28} />
          <Bar dataKey="copies" fill="var(--color-copies)" radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ChartContainer>
      <table className="sr-only">
        <caption>Jobs and copies</caption>
        <thead>
          <tr>
            <th>Period</th>
            <th>Jobs</th>
            <th>Copies</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((b) => (
            <tr key={b.start}>
              <td>{b.title}</td>
              <td>{b.jobs}</td>
              <td>{b.copies}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Breakdown({
  rows,
  label,
  bar,
  name,
}: {
  rows: { key: string; count: number; share: number }[];
  label(key: string): ReactNode;
  bar(key: string): string;
  name(key: string): string;
}) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No jobs in this window.</p>;
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.key} className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 text-sm">
            {label(r.key)}
            <span className="tabular-nums text-muted-foreground">
              {r.count} <span className="sr-only">jobs {name(r.key)}</span>· {Math.round(r.share * 100)}%
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className={cn('h-full rounded-full', bar(r.key))}
              style={{ width: `${Math.max(2, r.share * 100)}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function UsageSkeleton() {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Loading usage">
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-44 rounded-2xl" />
        <Skeleton className="h-44 rounded-2xl md:col-span-2" />
      </div>
      <Skeleton className="h-80 rounded-2xl" />
    </div>
  );
}
