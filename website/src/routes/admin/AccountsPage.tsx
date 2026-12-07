import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { RotateCwIcon, TicketIcon, UserPlusIcon, UsersIcon } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/app/EmptyState';
import { Page, PageHeader } from '@/components/app/PageHeader';
import { AccountRow } from '@/components/admin/AccountRow';
import { AccountSheet } from '@/components/admin/AccountSheet';
import { AddAccountDialog } from '@/components/admin/AddAccountDialog';
import { CreateInviteDialog } from '@/components/admin/CreateInviteDialog';
import { Pager, QueryProblem } from '@/components/admin/common';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useServer } from '@/hooks/useServers';
import { useTool, useToolMutation } from '@/hooks/useTool';
import { serverNprofile } from '@/lib/servers';
import { cn } from '@/lib/utils';
import type { AccountCounts, AccountKind } from '../../../../napplet/src/protocol';

/** "3 active · 1 expired or used up", or the fallback when the server reports no counts. */
function guestSummary(counts: AccountCounts) {
  const inactive = counts.guests - counts.active_guests;
  if (!counts.guests) return 'No guests yet. Invites you create show up here.';
  return `${counts.active_guests} active${inactive ? ` · ${inactive} expired, ended or used up` : ''}`;
}

export function AccountsPage() {
  const server = useServer();
  const [params, setParams] = useSearchParams();
  const kind: AccountKind = params.get('show') === 'guests' ? 'guests' : 'members';
  const [offset, setOffset] = useState(0);
  const show = (next: AccountKind) => {
    setOffset(0);
    setParams(next === 'guests' ? { show: 'guests' } : {}, { replace: true });
  };
  const [adding, setAdding] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<string>();
  const list = useTool('admin_users_list', { offset, kind }, { placeholderData: (previous) => previous });
  const add = useToolMutation('admin_users_add');
  const update = useToolMutation('admin_users_update');
  const setRole = useToolMutation('admin_users_set_role');
  const grant = useToolMutation('admin_printers_grant');
  const remove = useToolMutation('admin_users_remove');
  const invite = useToolMutation('admin_invites_create');

  const data = list.data;
  const queues = data?.queues ?? [];
  // Servers before 0.3.1 ignore `kind`, so filter the page here too.
  const users = data?.users.filter((u) => (kind === 'guests' ? !!u.invite : !u.invite)) ?? [];
  const counts = data?.counts;
  const editingAccount = data?.users.find((u) => u.pubkey === editing);
  const showingStale = list.isPlaceholderData;

  /** Your own role changed: sign in again. (Grant changes refetch printers_list on their own.) */
  const afterOwnChange = (pubkey: string) => {
    if (pubkey === server.user) server.reconnect();
  };

  return (
    <Page>
      <PageHeader
        title="Accounts"
        description="Who may sign in to this server: permanent members, and guests you invited with a link."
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
            <Button size="sm" variant="outline" onClick={() => setInviting(true)} disabled={!data || !server.server}>
              <TicketIcon />
              <span className="max-sm:sr-only">Create invite</span>
            </Button>
            <Button size="sm" onClick={() => setAdding(true)} disabled={!data}>
              <UserPlusIcon />
              Add account
            </Button>
          </>
        }
      />

      {list.error && !data && <QueryProblem error={list.error} onRetry={() => void list.refetch()} />}
      {!data && !list.error && (
        <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 rounded-2xl" />
          ))}
        </div>
      )}

      {data && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Tabs value={kind} onValueChange={(next) => show(next as AccountKind)}>
            <TabsList aria-label="Account type">
              <TabsTrigger value="members">
                <UsersIcon />
                Members
                {counts && <CountPill value={counts.members} />}
              </TabsTrigger>
              <TabsTrigger value="guests">
                <TicketIcon />
                Guests
                {counts && <CountPill value={counts.guests} highlight={counts.active_guests > 0} />}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {kind === 'guests' && counts && (
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {guestSummary(counts)}
            </p>
          )}
        </div>
      )}

      {data && !users.length && !showingStale && kind === 'members' && (
        <EmptyState
          icon={UsersIcon}
          title={offset ? 'No more members' : 'Nobody here yet'}
          action={
            <Button onClick={() => setAdding(true)}>
              <UserPlusIcon />
              Add account
            </Button>
          }
        >
          Add people by name, npub or NIP-05 address to let them print.
        </EmptyState>
      )}

      {data && !users.length && !showingStale && kind === 'guests' && (
        <EmptyState
          icon={TicketIcon}
          title={offset ? 'No more guests' : 'No guests'}
          action={
            <Button onClick={() => setInviting(true)} disabled={!server.server}>
              <TicketIcon />
              Create invite
            </Button>
          }
        >
          An invite is a one-off guest account with an expiry or a print limit, handed over as a link.
        </EmptyState>
      )}

      {data && users.length > 0 && (
        <ul
          className={cn('paper flex flex-col divide-y overflow-hidden', showingStale && 'opacity-60')}
          aria-label={kind === 'guests' ? 'Guests' : 'Members'}
        >
          {users.map((account) => (
            <li key={account.pubkey}>
              <AccountRow
                account={account}
                me={server.user}
                onEdit={() => setEditing(account.pubkey)}
                onSetEnabled={async (enabled) => {
                  await update.mutateAsync({ pubkey: account.pubkey, enabled });
                  afterOwnChange(account.pubkey);
                }}
                onSetAdmin={async (admin) => {
                  await setRole.mutateAsync({ pubkey: account.pubkey, admin });
                  afterOwnChange(account.pubkey);
                }}
              />
            </li>
          ))}
        </ul>
      )}

      {data && (
        <Pager
          offset={offset}
          count={data.users.length}
          noun={kind === 'guests' ? 'Guests' : 'Members'}
          busy={list.isFetching}
          onChange={setOffset}
        />
      )}

      <AddAccountDialog
        open={adding}
        onOpenChange={setAdding}
        owner={server.user}
        queues={queues}
        existing={new Set(data?.users.map((u) => u.pubkey))}
        onAdd={async (account) => {
          try {
            await add.mutateAsync(account);
          } catch (e) {
            if (/unique|constraint/i.test(String(e))) throw Error('They already have an account on this server');
            throw e;
          }
          toast.success('Account added', { description: 'They can sign in and print now.' });
        }}
      />

      {server.server && (
        <CreateInviteDialog
          open={inviting}
          onOpenChange={setInviting}
          queues={queues}
          server={serverNprofile(server.server)}
          serverName={server.server.name}
          owner={server.user}
          onCreate={async (args) => {
            const result = await invite.mutateAsync(args);
            show('guests');
            return result;
          }}
        />
      )}

      <AccountSheet
        account={editingAccount}
        queues={queues}
        onClose={() => setEditing(undefined)}
        onSaveQuota={async (daily_jobs) => {
          if (!editingAccount) return;
          await update.mutateAsync({ pubkey: editingAccount.pubkey, daily_jobs });
          toast.success('Quota saved');
        }}
        onGrant={async (printer, granted) => {
          if (!editingAccount) return;
          await grant.mutateAsync({ pubkey: editingAccount.pubkey, printer, granted });
        }}
        onRemove={async () => {
          if (!editingAccount) return;
          await remove.mutateAsync({ pubkey: editingAccount.pubkey });
          toast.success('Account removed');
        }}
        onEndInvite={async () => {
          if (!editingAccount) return;
          await update.mutateAsync({ pubkey: editingAccount.pubkey, enabled: false });
          toast.success('Invite ended');
        }}
      />
    </Page>
  );
}

function CountPill({ value, highlight }: { value: number; highlight?: boolean }) {
  return (
    <span
      className={cn(
        'min-w-5 rounded-full px-1.5 text-xs tabular-nums',
        highlight ? 'bg-yellow/30 text-foreground' : 'bg-muted-foreground/15',
      )}
    >
      {value}
    </span>
  );
}
