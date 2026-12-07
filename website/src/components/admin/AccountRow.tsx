// One allowlisted account: profile, role, quota and printers, with switches
// for enabled and admin that flip at once and roll back on refusal.
import { useId, useState } from 'react';
import { CrownIcon, LockIcon, PrinterIcon, Settings2Icon, ShieldIcon, TicketIcon } from 'lucide-react';
import { UserAvatar } from '@/components/nostr/UserAvatar';
import { UserName } from '@/components/nostr/UserName';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useProfile } from '@/hooks/useProfile';
import { describeInvite } from '@/lib/invite';
import { cn } from '@/lib/utils';
import type { Account } from '../../../../napplet/src/protocol';
import { toastProblem } from './notify';
import { accountProtections, OWNER_LOCK } from './policy';
import { grantsOf, plural } from './format';

export interface AccountRowProps {
  account: Account;
  /** The signed-in user's key, to mark "you". */
  me?: string;
  onSetEnabled(enabled: boolean): Promise<unknown>;
  onSetAdmin(admin: boolean): Promise<unknown>;
  onEdit(): void;
}

function FlagSwitch({
  label,
  checked,
  locked,
  onChange,
}: {
  label: string;
  checked: boolean;
  locked: boolean;
  onChange(next: boolean): Promise<unknown>;
}) {
  const [pending, setPending] = useState<boolean>();
  const reasonId = useId();
  const flip = async (next: boolean) => {
    setPending(next);
    try {
      await onChange(next);
    } catch (e) {
      toastProblem(e);
    } finally {
      setPending(undefined);
    }
  };
  const control = (
    <Switch
      checked={pending ?? checked}
      disabled={locked || pending !== undefined}
      onCheckedChange={(next) => void flip(next)}
      aria-label={label}
      aria-busy={pending !== undefined || undefined}
      aria-describedby={locked ? reasonId : undefined}
    />
  );
  if (!locked) return control;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex items-center gap-1" />}>
        {control}
        <LockIcon className="size-3 text-muted-foreground" aria-hidden />
        <span id={reasonId} className="sr-only">
          {OWNER_LOCK}
        </span>
      </TooltipTrigger>
      <TooltipContent>{OWNER_LOCK}</TooltipContent>
    </Tooltip>
  );
}

export function AccountRow({ account, me, onSetEnabled, onSetAdmin, onEdit }: AccountRowProps) {
  const { name } = useProfile(account.pubkey);
  const grants = grantsOf(account.printers);
  const guard = accountProtections(account);
  return (
    <div
      className={cn(
        'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 px-4 py-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_auto_auto]',
        !account.enabled && 'bg-muted/40',
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <UserAvatar pubkey={account.pubkey} />
        <div className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <UserName pubkey={account.pubkey} className="font-medium" />
            {account.pubkey === me && <span className="text-xs text-muted-foreground">(you)</span>}
          </span>
          <span className="flex flex-wrap items-center gap-1">
            {account.owner ? (
              <Badge variant="warning">
                <CrownIcon />
                Owner
              </Badge>
            ) : account.admin ? (
              <Badge variant="info">
                <ShieldIcon />
                Admin
              </Badge>
            ) : account.invite ? (
              <Badge variant="secondary">
                <TicketIcon />
                Guest
              </Badge>
            ) : null}
            {!account.enabled && <Badge variant="secondary">Disabled</Badge>}
            <span className="text-xs text-muted-foreground">{plural(account.daily_jobs, 'job')} a day</span>
            {!!account.invite && <span className="text-xs text-muted-foreground">· {describeInvite(account)}</span>}
          </span>
        </div>
      </div>

      <Button
        variant="ghost"
        size="icon-sm"
        onClick={onEdit}
        aria-label={`Edit ${name}`}
        className="justify-self-end md:order-last"
      >
        <Settings2Icon />
      </Button>

      <div className="col-span-2 flex min-w-0 flex-wrap items-center gap-1 md:col-span-1">
        {grants.length ? (
          grants.map((q) => (
            <span key={q} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
              <PrinterIcon className="size-3 text-primary" aria-hidden />
              {q}
            </span>
          ))
        ) : (
          <span className="text-xs text-muted-foreground">No printers yet</span>
        )}
      </div>

      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <FlagSwitch
          label={`${name} is enabled`}
          checked={!!account.enabled}
          locked={!guard.canDisable}
          onChange={onSetEnabled}
        />
        Enabled
      </label>
      {account.invite ? (
        <span className="text-xs text-muted-foreground">Guests are never admins</span>
      ) : (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <FlagSwitch
            label={`${name} is an admin`}
            checked={!!account.admin}
            locked={!guard.canDemote}
            onChange={onSetAdmin}
          />
          Admin
        </label>
      )}
    </div>
  );
}
