// Who may print where: accounts as rows, queues as switches. A switch flips at
// once and rolls back if the server refuses.
import { useId, useState, type CSSProperties } from 'react';
import { CrownIcon, LockIcon, ShieldIcon } from 'lucide-react';
import { UserChip } from '@/components/nostr/UserChip';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useProfile } from '@/hooks/useProfile';
import type { PrinterAccess } from '../../../../napplet/src/protocol';
import { toastProblem } from './notify';
import { canEditGrants, without } from './policy';
import { grantsOf } from './format';

export interface GrantMatrixProps {
  queues: string[];
  rows: PrinterAccess[];
  /** Whether the signed-in admin is the server owner (only they change the owner's grants). */
  isOwner: boolean;
  /** Grant or revoke; resolve once the change is saved and the rows reloaded. */
  onToggle(pubkey: string, printer: string, granted: boolean): Promise<unknown>;
}

const LOCKED_REASON = "Only the server owner changes the owner's printers";

const cellKey = (pubkey: string, printer: string) => `${pubkey}\n${printer}`;

export function GrantMatrix({ queues, rows, isOwner, onToggle }: GrantMatrixProps) {
  // Switches the admin flipped whose save has not finished: shown instead of the stored grant.
  const [pending, setPending] = useState<Record<string, boolean>>({});

  const toggle = async (row: PrinterAccess, printer: string, granted: boolean) => {
    const key = cellKey(row.pubkey, printer);
    setPending((p) => ({ ...p, [key]: granted }));
    try {
      await onToggle(row.pubkey, printer, granted);
    } catch (e) {
      toastProblem(e, granted ? `Could not grant ${printer}` : `Could not revoke ${printer}`);
    } finally {
      setPending((p) => without(p, key));
    }
  };

  const style = { '--queues': queues.length } as CSSProperties;
  const grid =
    'md:grid md:grid-cols-[minmax(14rem,1fr)_repeat(var(--queues),minmax(5.5rem,7.5rem))] md:items-center md:gap-x-2';

  return (
    <div className="flex flex-col gap-2 md:gap-0" style={style} role="table" aria-label="Printer access">
      <div className={`hidden ${grid} border-b px-3 pb-2 text-xs font-medium text-muted-foreground`} role="row">
        <span role="columnheader">Account</span>
        {queues.map((q) => (
          <span key={q} role="columnheader" className="truncate text-center" title={q}>
            {q}
          </span>
        ))}
      </div>
      {rows.map((row) => {
        const held = new Set(grantsOf(row.printers));
        const editable = canEditGrants(row, isOwner);
        return (
          <div
            key={row.pubkey}
            role="row"
            className={`paper flex flex-col gap-3 p-3 md:rounded-none md:bg-transparent md:shadow-none md:ring-0 ${grid} md:border-b md:py-2.5 md:last:border-b-0`}
          >
            <div role="rowheader" className="flex min-w-0 items-center gap-2">
              <UserChip pubkey={row.pubkey} />
              <RoleBadges row={row} />
            </div>
            <div className="flex flex-wrap gap-2 md:contents">
              {queues.map((q) => {
                const key = cellKey(row.pubkey, q);
                const checked = pending[key] ?? held.has(q);
                return (
                  <div
                    key={q}
                    role="cell"
                    className="flex items-center gap-2 rounded-full bg-muted/60 py-1 pr-1.5 pl-3 md:justify-center md:bg-transparent md:p-0"
                  >
                    <span className="text-xs font-medium md:sr-only">{q}</span>
                    <GrantSwitch
                      pubkey={row.pubkey}
                      queue={q}
                      checked={checked}
                      busy={key in pending}
                      editable={editable}
                      onChange={(granted) => void toggle(row, q, granted)}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function RoleBadges({ row }: { row: PrinterAccess }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      {row.owner ? (
        <Badge variant="warning" title="Server owner">
          <CrownIcon />
          <span className="max-sm:sr-only">Owner</span>
        </Badge>
      ) : row.admin ? (
        <Badge variant="info" title="Administrator">
          <ShieldIcon />
          <span className="max-sm:sr-only">Admin</span>
        </Badge>
      ) : null}
      {!row.enabled && <Badge variant="secondary">Disabled</Badge>}
    </span>
  );
}

function GrantSwitch({
  pubkey,
  queue,
  checked,
  busy,
  editable,
  onChange,
}: {
  pubkey: string;
  queue: string;
  checked: boolean;
  busy: boolean;
  editable: boolean;
  onChange(granted: boolean): void;
}) {
  const { name } = useProfile(pubkey);
  const reasonId = useId();
  const control = (
    <Switch
      checked={checked}
      disabled={!editable || busy}
      onCheckedChange={(next) => onChange(next)}
      aria-label={`${name} may print on ${queue}`}
      aria-busy={busy || undefined}
      aria-describedby={editable ? undefined : reasonId}
    />
  );
  if (editable) return control;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex items-center gap-1" />}>
        {control}
        <LockIcon className="size-3 text-muted-foreground" aria-hidden />
        <span id={reasonId} className="sr-only">
          {LOCKED_REASON}
        </span>
      </TooltipTrigger>
      <TooltipContent>{LOCKED_REASON}</TooltipContent>
    </Tooltip>
  );
}
