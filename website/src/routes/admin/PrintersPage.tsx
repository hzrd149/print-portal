import { useState } from 'react';
import { ChevronDownIcon, PrinterIcon, RotateCwIcon, Share2Icon, UsersIcon } from 'lucide-react';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';
import { Capabilities } from '@/components/admin/Capabilities';
import { Pager, QueryProblem } from '@/components/admin/common';
import { grantsOf, plural } from '@/components/admin/format';
import { GrantMatrix } from '@/components/admin/GrantMatrix';
import { ShareServerDialog } from '@/components/admin/ShareServerDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useServer } from '@/hooks/useServers';
import { useTool, useToolMutation } from '@/hooks/useTool';
import { cn } from '@/lib/utils';
import type { PrinterAccess, PrinterStats } from '../../../../napplet/src/protocol';

type PrintersList = { printers: PrinterStats[]; users: PrinterAccess[] };

export function PrintersPage() {
  const server = useServer();
  const [offset, setOffset] = useState(0);
  const [sharing, setSharing] = useState(false);
  const list = useTool<PrintersList>('admin_printers_list', { offset }, { placeholderData: (previous) => previous });
  const grant = useToolMutation<object, { printer: string; pubkey: string; granted: boolean }>('admin_printers_grant', {
    invalidates: ['admin_printers_list', 'admin_users_list', 'admin_audit_list'],
  });

  const data = list.data;
  const queues = data?.printers.map((p) => p.name) ?? [];

  const toggle = async (pubkey: string, printer: string, granted: boolean) => {
    await grant.mutateAsync({ printer, pubkey, granted });
    // Your own grants change what you can print to. The grant is saved by now,
    // so a failed reload must not report it as failed.
    if (pubkey === server.user)
      void server.refresh().catch((e: unknown) => console.warn('Could not reload the printer list', e));
  };

  return (
    <Page>
      <PageHeader
        title="Printers"
        description="Queues, what they can do, and who may print to them."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void list.refetch()}
              disabled={list.isFetching}
              aria-label="Refresh"
            >
              <RotateCwIcon className={cn(list.isFetching && 'animate-spin')} />
              <span className="max-sm:sr-only">Refresh</span>
            </Button>
            {server.server && (
              <Button size="sm" onClick={() => setSharing(true)}>
                <Share2Icon />
                Share…
              </Button>
            )}
          </>
        }
      />

      {list.error && !data && <QueryProblem error={list.error} onRetry={() => void list.refetch()} />}
      {!data && !list.error && (
        <div className="grid gap-3 sm:grid-cols-2" aria-busy="true" aria-label="Loading">
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl sm:col-span-2" />
        </div>
      )}

      {data && !queues.length && (
        <EmptyState icon={PrinterIcon} title="No queues configured">
          The server operator lists CUPS queues in <code>PRINTERS</code> or <code>CUPS_PRINTERS</code>.
        </EmptyState>
      )}

      {data && queues.length > 0 && (
        <>
          <section aria-label="Queues" className="grid gap-3 md:grid-cols-2">
            {data.printers.map((queue) => (
              <QueueCard key={queue.name} queue={queue} users={data.users} />
            ))}
          </section>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UsersIcon className="size-4 text-primary" aria-hidden />
                Who may print where
              </CardTitle>
              <CardDescription>
                Switch a queue on to let that account print there. Changes save at once and land in the audit log.
                {!server.isOwner && " Only the server owner changes the owner's printers."}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {data.users.length ? (
                <div className={cn(list.isPlaceholderData && 'opacity-60')}>
                  <GrantMatrix queues={queues} rows={data.users} isOwner={server.isOwner} onToggle={toggle} />
                </div>
              ) : (
                <p className="py-6 text-center text-sm text-muted-foreground">No accounts on this page.</p>
              )}
              <Pager
                offset={offset}
                count={data.users.length}
                noun="Accounts"
                busy={list.isFetching}
                onChange={setOffset}
              />
            </CardContent>
          </Card>
        </>
      )}

      {server.server && <ShareServerDialog server={server.server} open={sharing} onOpenChange={setSharing} />}
    </Page>
  );
}

function QueueCard({ queue, users }: { queue: PrinterStats; users: PrinterAccess[] }) {
  const { printers } = useServer();
  const mine = printers?.printers.includes(queue.name);
  const granted = users.filter((u) => grantsOf(u.printers).includes(queue.name)).length;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex min-w-0 items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <PrinterIcon className="size-4" aria-hidden />
          </span>
          <span className="truncate">{queue.name}</span>
        </CardTitle>
        <CardDescription>
          {plural(queue.active, 'active job')} · {queue.today} today · {granted} of {plural(users.length, 'account')} on
          this page may print
        </CardDescription>
      </CardHeader>
      <CardContent>
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-sm font-medium text-primary [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon className="size-4 transition-transform group-open:rotate-180" aria-hidden />
            What it can do
          </summary>
          <div className="pt-3">
            {mine ? (
              <Capabilities formats={printers?.formats[queue.name]} caps={printers?.options[queue.name]} />
            ) : (
              <p className="text-sm text-muted-foreground">
                The server describes a queue only to accounts that may print there. Grant yourself {queue.name} below to
                see its paper sizes, duplex and color options.
              </p>
            )}
          </div>
        </details>
      </CardContent>
    </Card>
  );
}
