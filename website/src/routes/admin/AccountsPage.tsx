import { useState } from 'react';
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
import { useServer } from '@/hooks/useServers';
import { useTool, useToolMutation } from '@/hooks/useTool';
import { serverNprofile } from '@/lib/servers';
import { cn } from '@/lib/utils';

export function AccountsPage() {
  const server = useServer();
  const [offset, setOffset] = useState(0);
  const [adding, setAdding] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<string>();
  const list = useTool('admin_users_list', { offset }, { placeholderData: (previous) => previous });
  const add = useToolMutation('admin_users_add');
  const update = useToolMutation('admin_users_update');
  const setRole = useToolMutation('admin_users_set_role');
  const grant = useToolMutation('admin_printers_grant');
  const remove = useToolMutation('admin_users_remove');
  const invite = useToolMutation('admin_invites_create');

  const data = list.data;
  const queues = data?.queues ?? [];
  const editingAccount = data?.users.find((u) => u.pubkey === editing);

  /** Your own role changed: sign in again. (Grant changes refetch printers_list on their own.) */
  const afterOwnChange = (pubkey: string) => {
    if (pubkey === server.user) server.reconnect();
  };

  return (
    <Page>
      <PageHeader
        title="Accounts"
        description="Who may sign in to this server, their quota, role and printers."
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

      {data && !data.users.length && (
        <EmptyState
          icon={UsersIcon}
          title={offset ? 'No more accounts' : 'Nobody here yet'}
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

      {data && data.users.length > 0 && (
        <ul
          className={cn('paper flex flex-col divide-y overflow-hidden', list.isPlaceholderData && 'opacity-60')}
          aria-label="Accounts"
        >
          {data.users.map((account) => (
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
        <Pager offset={offset} count={data.users.length} noun="Accounts" busy={list.isFetching} onChange={setOffset} />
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
          onCreate={(args) => invite.mutateAsync(args)}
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
