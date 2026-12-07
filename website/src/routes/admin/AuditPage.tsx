import { useSearchParams } from 'react-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import { EyeOffIcon, FilterXIcon, Loader2Icon, RotateCwIcon, ScrollTextIcon } from 'lucide-react';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';
import { AccountPicker } from '@/components/admin/AccountPicker';
import { keyParam, targetParam } from '@/components/admin/params';
import { useAccountKeys } from '@/components/admin/useAccountKeys';
import { AuditSentence } from '@/components/admin/AuditSentence';
import { AUDIT_ACTIONS, describeAudit } from '@/components/admin/audit';
import { QueryProblem } from '@/components/admin/common';
import { PAGE_SIZE } from '@/components/admin/policy';
import { FilterSelect } from '@/components/admin/FilterSelect';
import { fullTime, timeAgo } from '@/components/admin/format';
import { UserAvatar } from '@/components/nostr/UserAvatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useServer } from '@/hooks/useServers';
import { toolKey } from '@/hooks/useTool';
import { cn } from '@/lib/utils';
import type { AuditEntry } from '../../../../napplet/src/protocol';

/** "Today", "Yesterday" or a date, for grouping rows. */
function dayHeading(ms: number, now = new Date()) {
  const day = new Date(ms);
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((start(now) - start(day)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return day.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: day.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

export function AuditPage() {
  const [params, setParams] = useSearchParams();
  const actor = keyParam(params.get('actor'));
  const target = targetParam(params.get('target'));
  const action = params.get('action') ?? undefined;
  const server = useServer();
  const client = server.client;
  const filters = { ...(actor ? { actor } : {}), ...(target ? { target } : {}), ...(action ? { action } : {}) };

  const log = useInfiniteQuery({
    queryKey: [...toolKey(server.server?.pubkey ?? '', server.user ?? '', 'admin_audit_list', filters), 'pages'],
    enabled: !!client,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      if (!client) throw Error('Not signed in to this server');
      return (await client.call<{ entries: AuditEntry[] }>('admin_audit_list', { offset: pageParam, ...filters }))
        .entries;
    },
    getNextPageParam: (last, pages) => (last.length >= PAGE_SIZE ? pages.length * PAGE_SIZE : undefined),
  });
  const accounts = useAccountKeys();

  const update = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  };
  const filtered = !!(actor || target || action);
  const clear = () => update({ actor: undefined, target: undefined, action: undefined });

  const entries = log.data?.pages.flat();
  const groups: { day: string; rows: AuditEntry[] }[] = [];
  for (const entry of entries ?? []) {
    const day = dayHeading(entry.created);
    const last = groups.at(-1);
    if (last?.day === day) last.rows.push(entry);
    else groups.push({ day, rows: [entry] });
  }
  const actions = AUDIT_ACTIONS.filter((a) => server.isOwner || !a.ownerOnly);

  return (
    <Page>
      <PageHeader
        title="Audit log"
        description="Who changed what on this server, and when."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void log.refetch()}
            disabled={log.isFetching}
            aria-label="Refresh"
          >
            <RotateCwIcon className={cn(log.isFetching && 'animate-spin')} />
            <span className="max-sm:sr-only">Refresh</span>
          </Button>
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" role="group" aria-label="Filters">
        <AccountPicker
          accounts={accounts.keys}
          complete={accounts.complete}
          value={actor}
          onChange={(pubkey) => update({ actor: pubkey })}
          label="Changed by"
          placeholder="By anyone"
          className="sm:w-56"
        />
        <AccountPicker
          accounts={accounts.keys}
          complete={accounts.complete}
          value={target && /^[0-9a-f]{64}$/.test(target) ? target : undefined}
          onChange={(pubkey) => update({ target: pubkey })}
          label="Affected account"
          placeholder={target && !/^[0-9a-f]{64}$/.test(target) ? `Job ${target.slice(0, 8)}` : 'To anyone'}
          className="sm:w-56"
        />
        <FilterSelect
          label="Action filter"
          allLabel="Every action"
          value={action}
          options={actions.map(({ value, label }) => ({ value, label }))}
          onChange={(value) => update({ action: value })}
        />
        {filtered && (
          <Button variant="ghost" size="sm" onClick={clear}>
            <FilterXIcon />
            Clear filters
          </Button>
        )}
      </div>

      {!server.isOwner && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <EyeOffIcon className="size-3.5" aria-hidden />
          Account changes and removals carry quotas and keys, so only the server owner sees them here.
        </p>
      )}

      {log.error && !entries && <QueryProblem error={log.error} onRetry={() => void log.refetch()} />}
      {!entries && !log.error && (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-12 rounded-xl" />
          ))}
        </div>
      )}

      {entries && !entries.length && (
        <EmptyState
          icon={ScrollTextIcon}
          title={filtered ? 'Nothing matches' : 'Nothing has changed yet'}
          action={
            filtered ? (
              <Button variant="outline" onClick={clear}>
                Clear filters
              </Button>
            ) : undefined
          }
        >
          {filtered
            ? 'No change fits these filters.'
            : 'Grants, cancellations and account changes by admins appear here.'}
        </EmptyState>
      )}

      {groups.map((group) => (
        <section key={group.day} aria-label={group.day} className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-muted-foreground">{group.day}</h2>
          <ol className="paper flex flex-col divide-y">
            {group.rows.map((entry) => (
              <li key={entry.id} className="flex items-start gap-3 px-4 py-3">
                <UserAvatar pubkey={entry.actor} size="sm" className="mt-0.5" />
                <p className="min-w-0 flex-1 text-sm leading-relaxed break-words">
                  <AuditSentence tokens={describeAudit(entry)} />
                </p>
                <time
                  dateTime={new Date(entry.created).toISOString()}
                  title={fullTime(entry.created)}
                  className="shrink-0 pt-0.5 text-xs text-muted-foreground"
                >
                  {timeAgo(entry.created)}
                </time>
              </li>
            ))}
          </ol>
        </section>
      ))}

      {log.hasNextPage && (
        <Button
          variant="outline"
          className="self-center"
          onClick={() => void log.fetchNextPage()}
          disabled={log.isFetchingNextPage}
        >
          {log.isFetchingNextPage && <Loader2Icon className="animate-spin" />}
          Load more
        </Button>
      )}
      {entries && entries.length > 0 && !log.hasNextPage && (
        <p className="text-center text-xs text-muted-foreground">That is the whole log.</p>
      )}
    </Page>
  );
}
