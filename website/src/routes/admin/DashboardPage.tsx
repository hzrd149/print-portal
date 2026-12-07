import { useState } from 'react';
import { Link } from 'react-router';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import {
  ArrowRightIcon,
  ListChecksIcon,
  PrinterIcon,
  RotateCwIcon,
  ScrollTextIcon,
  TrophyIcon,
  UsersIcon,
  WrenchIcon,
} from 'lucide-react';
import { LinkButton } from '@/components/app/LinkButton';
import { Page, PageHeader } from '@/components/app/PageHeader';
import { QueryProblem, Stat } from '@/components/admin/common';
import { JOB_STATUSES, plural, statusInfo } from '@/components/admin/format';
import { UserChip } from '@/components/nostr/UserChip';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useServer } from '@/hooks/useServers';
import { useTool } from '@/hooks/useTool';
import { cn } from '@/lib/utils';
import type { AdminStats, PrinterStats } from '../../../../napplet/src/protocol';

const WINDOWS = [7, 30, 90] as const;

const chartConfig = {
  jobs: { label: 'Jobs', color: 'var(--chart-1)' },
  copies: { label: 'Copies', color: 'var(--chart-2)' },
} satisfies ChartConfig;

/** "Dec 7" from a UTC YYYY-MM-DD. */
const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function DashboardPage() {
  const { isOwner } = useServer();
  const [days, setDays] = useState<number>(30);
  const stats = useTool<AdminStats>('admin_stats', { days }, { placeholderData: (previous) => previous });
  const data = stats.data;

  return (
    <Page>
      <PageHeader
        title="Dashboard"
        description="Queues, active jobs and who is printing."
        actions={
          <>
            <ToggleGroup
              variant="outline"
              size="sm"
              value={[String(days)]}
              onValueChange={(values) => {
                const next = Number(values[0]);
                if (next) setDays(next);
              }}
              aria-label="Time window"
            >
              {WINDOWS.map((d) => (
                <ToggleGroupItem key={d} value={String(d)} className="px-3">
                  {d} days
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void stats.refetch()}
              disabled={stats.isFetching}
              aria-label="Refresh"
            >
              <RotateCwIcon className={cn(stats.isFetching && 'animate-spin')} />
              <span className="max-sm:sr-only">Refresh</span>
            </Button>
          </>
        }
      />

      {stats.error && !data && <QueryProblem error={stats.error} onRetry={() => void stats.refetch()} />}
      {!data && !stats.error && <DashboardSkeleton />}

      {data && (
        <>
          <section aria-label="Totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Active jobs" value={data.active} hint="queued, held or printing" accent="cyan" />
            <Stat label="Today" value={data.today} hint="jobs since midnight UTC" accent="magenta" />
            <Stat
              label="Accounts"
              value={data.accounts.total}
              hint={`${data.accounts.enabled} enabled`}
              accent="yellow"
            />
            <Stat label="Admins" value={data.accounts.admins} hint="owner included" accent="key" />
          </section>

          <section aria-labelledby="queues-heading" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 id="queues-heading" className="text-lg font-semibold">
                Queues
              </h2>
              <LinkButton to="/app/admin/printers" variant="ghost" size="sm">
                Manage printers
                <ArrowRightIcon />
              </LinkButton>
            </div>
            {data.printers.length ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.printers.map((p) => (
                  <QueueCard key={p.name} queue={p} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">This server has no queues configured.</p>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader>
                <CardTitle>Jobs per day</CardTitle>
                <CardDescription>
                  {plural(
                    data.days.reduce((n, d) => n + d.jobs, 0),
                    'job',
                  )}{' '}
                  in the last {days} days, rejected ones left out
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ChartContainer config={chartConfig} className="aspect-auto h-56 w-full">
                  <BarChart data={data.days.map((d) => ({ ...d, label: dayLabel(d.day) }))} margin={{ left: -20 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={16} />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} />
                    <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
                    <Bar dataKey="jobs" fill="var(--color-jobs)" radius={[5, 5, 1, 1]} />
                  </BarChart>
                </ChartContainer>
              </CardContent>
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>By status</CardTitle>
                <CardDescription>Every job in the window, rejected ones included</CardDescription>
              </CardHeader>
              <CardContent>
                <StatusBreakdown byStatus={data.by_status} />
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TrophyIcon className="size-4 text-yellow-foreground dark:text-yellow" aria-hidden />
                  Busiest people
                </CardTitle>
                <CardDescription>Who printed most in the last {days} days</CardDescription>
              </CardHeader>
              <CardContent>
                <TopUsers users={data.top_users} />
              </CardContent>
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>More admin tools</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-1">
                <QuickLink
                  to="/app/admin/jobs"
                  icon={ListChecksIcon}
                  title="All jobs"
                  text="Find, inspect and cancel"
                />
                <QuickLink
                  to="/app/admin/printers"
                  icon={WrenchIcon}
                  title="Printers"
                  text="Capabilities, access and sharing"
                />
                {isOwner && (
                  <QuickLink
                    to="/app/admin/accounts"
                    icon={UsersIcon}
                    title="Accounts"
                    text="Who may sign in, quotas and roles"
                  />
                )}
                <QuickLink to="/app/admin/audit" icon={ScrollTextIcon} title="Audit log" text="Who changed what" />
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </Page>
  );
}

/** A rough health word for a queue from its backlog. */
function queueHealth(q: PrinterStats): { label: string; tone: 'success' | 'info' | 'warning' } {
  if (q.active >= 10) return { label: 'Backed up', tone: 'warning' };
  if (q.active > 0) return { label: 'Busy', tone: 'info' };
  return { label: 'Ready', tone: 'success' };
}

function QueueCard({ queue }: { queue: PrinterStats }) {
  const health = queueHealth(queue);
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex min-w-0 items-center gap-2">
          <PrinterIcon className="size-4 shrink-0 text-primary" aria-hidden />
          <span className="truncate">{queue.name}</span>
        </CardTitle>
        <CardAction>
          <Badge variant={health.tone}>{health.label}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-row items-end gap-6">
        <div>
          <div className="font-heading text-2xl font-semibold tabular-nums">{queue.active}</div>
          <div className="text-xs text-muted-foreground">active</div>
        </div>
        <div>
          <div className="font-heading text-2xl font-semibold tabular-nums">{queue.today}</div>
          <div className="text-xs text-muted-foreground">today</div>
        </div>
        <Link
          to={`/app/admin/jobs?printer=${encodeURIComponent(queue.name)}`}
          className="ml-auto text-xs text-primary underline-offset-2 hover:underline"
        >
          Jobs<span className="sr-only"> on {queue.name}</span>
        </Link>
      </CardContent>
    </Card>
  );
}

const TONE_BAR: Record<string, string> = {
  success: 'bg-success',
  info: 'bg-cyan',
  warning: 'bg-yellow',
  destructive: 'bg-destructive',
  secondary: 'bg-muted-foreground/50',
  outline: 'bg-key/60',
};

function StatusBreakdown({ byStatus }: { byStatus: Record<string, number> }) {
  const entries = Object.entries(byStatus)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => {
      const ia = JOB_STATUSES.indexOf(a);
      const ib = JOB_STATUSES.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
  const total = entries.reduce((n, [, c]) => n + c, 0);
  if (!total) return <p className="py-6 text-center text-sm text-muted-foreground">No jobs in this window.</p>;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex h-3 overflow-hidden rounded-full bg-muted" aria-hidden>
        {entries.map(([status, n]) => (
          <span key={status} className={TONE_BAR[statusInfo(status).tone]} style={{ width: `${(n / total) * 100}%` }} />
        ))}
      </div>
      <ul className="flex flex-col gap-1.5 text-sm">
        {entries.map(([status, n]) => (
          <li key={status} className="flex items-center gap-2">
            <span className={cn('size-2.5 rounded-full', TONE_BAR[statusInfo(status).tone])} aria-hidden />
            <Link
              to={`/app/admin/jobs?status=${encodeURIComponent(status)}`}
              className="flex-1 underline-offset-2 hover:underline"
            >
              {statusInfo(status).label}
            </Link>
            <span className="tabular-nums">{n}</span>
            <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">
              {Math.round((n / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TopUsers({ users }: { users: AdminStats['top_users'] }) {
  if (!users.length)
    return <p className="py-6 text-center text-sm text-muted-foreground">Nobody has printed in this window yet.</p>;
  const most = users[0]?.jobs || 1;
  return (
    <ol className="flex flex-col gap-1">
      {users.map((u, i) => (
        <li key={u.pubkey}>
          <Link
            to={`/app/admin/jobs?owner=${u.pubkey}`}
            className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted"
          >
            <span className="text-center font-heading text-sm text-muted-foreground tabular-nums">{i + 1}</span>
            <span className="flex min-w-0 flex-col gap-1">
              <UserChip pubkey={u.pubkey} />
              <span className="ml-8 h-1 rounded-full bg-muted" aria-hidden>
                <span
                  className="block h-full rounded-full bg-magenta/70"
                  style={{ width: `${(u.jobs / most) * 100}%` }}
                />
              </span>
            </span>
            <span className="text-sm font-medium tabular-nums">{plural(u.jobs, 'job')}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

function QuickLink({
  to,
  icon: Icon,
  title,
  text,
}: {
  to: string;
  icon: typeof ListChecksIcon;
  title: string;
  text: string;
}) {
  return (
    <Link to={to} className="group flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-muted">
      <span className="flex size-9 items-center justify-center rounded-lg bg-accent text-accent-foreground">
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{title}</span>
        <span className="truncate text-xs text-muted-foreground">{text}</span>
      </span>
      <ArrowRightIcon className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-32 rounded-2xl" />
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  );
}
