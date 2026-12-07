// Edit one account: quota, printers, and removal (never for the owner).
import { useState } from 'react';
import { Loader2Icon, SaveIcon, TicketXIcon, Trash2Icon } from 'lucide-react';
import { UserAvatar } from '@/components/nostr/UserAvatar';
import { UserName } from '@/components/nostr/UserName';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useProfile } from '@/hooks/useProfile';
import { useTool } from '@/hooks/useTool';
import type { Account } from '../../../../napplet/src/protocol';
import { ConfirmDialog } from '@/components/app/ConfirmDialog';
import { CopyField } from '@/components/app/CopyField';
import { toastProblem } from './notify';
import { accountProtections, without } from './policy';
import { grantsOf, plural } from './format';
import { describeInvite, inviteState } from '@/lib/invite';

export interface AccountSheetProps {
  account: Account | undefined;
  queues: string[];
  onClose(): void;
  onSaveQuota(daily_jobs: number): Promise<unknown>;
  onGrant(printer: string, granted: boolean): Promise<unknown>;
  onRemove(): Promise<unknown>;
  /** End an invite early (disables the guest account). */
  onEndInvite?(): Promise<unknown>;
}

function QuotaEditor({ account, onSave }: { account: Account; onSave(n: number): Promise<unknown> }) {
  const [value, setValue] = useState(String(account.daily_jobs));
  const [busy, setBusy] = useState(false);
  const n = Number(value);
  const valid = value.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 10000;
  const changed = valid && n !== account.daily_jobs;
  const save = async () => {
    if (!changed) return;
    setBusy(true);
    try {
      await onSave(n);
    } catch (e) {
      toastProblem(e, 'Could not change the quota');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-2">
      <Label htmlFor="quota">Jobs per day</Label>
      <div className="flex gap-2">
        <Input
          id="quota"
          type="number"
          inputMode="numeric"
          min={0}
          max={10000}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
          aria-invalid={!valid || undefined}
          className="w-32"
        />
        <Button onClick={() => void save()} disabled={!changed || busy}>
          {busy ? <Loader2Icon className="animate-spin" /> : <SaveIcon />}
          Save
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {valid ? 'Counted per UTC day; rejected jobs do not count.' : 'Enter a whole number from 0 to 10000.'}
      </p>
    </div>
  );
}

function GrantList({
  account,
  queues,
  onGrant,
}: {
  account: Account;
  queues: string[];
  onGrant(printer: string, granted: boolean): Promise<unknown>;
}) {
  const held = new Set(grantsOf(account.printers));
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const toggle = async (q: string, granted: boolean) => {
    setPending((p) => ({ ...p, [q]: granted }));
    try {
      await onGrant(q, granted);
    } catch (e) {
      toastProblem(e, granted ? `Could not grant ${q}` : `Could not revoke ${q}`);
    } finally {
      setPending((p) => without(p, q));
    }
  };
  if (!queues.length) return <p className="text-sm text-muted-foreground">This server has no queues.</p>;
  return (
    <div className="flex flex-col gap-1">
      {queues.map((q) => (
        <Label
          key={q}
          className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 font-normal hover:bg-muted"
        >
          <Checkbox
            checked={pending[q] ?? held.has(q)}
            disabled={q in pending}
            onCheckedChange={(on) => void toggle(q, on)}
          />
          {q}
          {q in pending && <Loader2Icon className="ml-auto size-3.5 animate-spin text-muted-foreground" />}
        </Label>
      ))}
    </div>
  );
}

export function AccountSheet({
  account,
  queues,
  onClose,
  onSaveQuota,
  onGrant,
  onRemove,
  onEndInvite,
}: AccountSheetProps) {
  const [removing, setRemoving] = useState(false);
  const [ending, setEnding] = useState(false);
  const profile = useProfile(account?.pubkey ?? '');
  const usage = useTool('admin_users_get', { pubkey: account?.pubkey ?? '' }, { enabled: !!account });
  const guard = account ? accountProtections(account) : undefined;
  return (
    <Sheet open={!!account} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {account && (
          <>
            <SheetHeader>
              <SheetTitle>Edit account</SheetTitle>
              <SheetDescription>
                {usage.data
                  ? `${plural(usage.data.usage.jobs_today, 'job')} today out of ${account.daily_jobs}.`
                  : 'Quota, printers and access.'}
              </SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-6 px-4 pb-6">
              <div className="paper flex items-center gap-3 p-3">
                <UserAvatar pubkey={account.pubkey} size="lg" />
                <UserName pubkey={account.pubkey} showNip05 className="min-w-0 flex-1" />
              </div>
              <CopyField label="npub" value={profile.npub} />
              {!!account.invite && (
                <section className="flex flex-col gap-2 rounded-xl border p-3" aria-labelledby="sheet-invite">
                  <h3 id="sheet-invite" className="text-sm font-medium">
                    Guest invite
                  </h3>
                  <p className="text-sm">{describeInvite(account)}</p>
                  {inviteState(account) === 'active' || inviteState(account) === 'used up' ? (
                    <Button variant="outline" className="self-start" onClick={() => setEnding(true)}>
                      <TicketXIcon />
                      End invite
                    </Button>
                  ) : (
                    <p className="text-xs text-muted-foreground">Create a new invite to let them print again.</p>
                  )}
                </section>
              )}
              <QuotaEditor key={`${account.pubkey}:${account.daily_jobs}`} account={account} onSave={onSaveQuota} />
              <section className="flex flex-col gap-2" aria-labelledby="sheet-printers">
                <h3 id="sheet-printers" className="text-sm font-medium">
                  Printers
                </h3>
                <GrantList account={account} queues={queues} onGrant={onGrant} />
              </section>
              {guard?.canRemove ? (
                <section className="flex flex-col gap-2 rounded-xl border border-destructive/30 p-3">
                  <h3 className="text-sm font-medium">Remove from the server</h3>
                  <p className="text-xs text-muted-foreground">
                    They are signed out at once. Their past jobs stay in the history.
                  </p>
                  <Button variant="destructive" className="self-start" onClick={() => setRemoving(true)}>
                    <Trash2Icon />
                    Remove {profile.name}
                  </Button>
                </section>
              ) : (
                <p className="text-xs text-muted-foreground">
                  This is the server owner, set by the operator. The owner cannot be removed, disabled or demoted.
                </p>
              )}
            </div>
            <ConfirmDialog
              open={removing}
              onOpenChange={setRemoving}
              title={`Remove ${profile.name}?`}
              confirm="Remove"
              destructive
              onConfirm={async () => {
                await onRemove();
                onClose();
              }}
            >
              They lose access to this print server right away. You can add them again later.
            </ConfirmDialog>
            <ConfirmDialog
              open={ending}
              onOpenChange={setEnding}
              title="End this invite?"
              confirm="End invite"
              destructive
              onConfirm={async () => {
                await onEndInvite?.();
              }}
            >
              The guest is signed out and can no longer print. Their past jobs stay in the history.
            </ConfirmDialog>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
