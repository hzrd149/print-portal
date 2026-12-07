// Create a one-off invite: choose printers and limits, then generate a fresh
// key in this browser, register only its public key with the server, and show
// the link (copy, QR, share) once. The secret key lives only in this dialog's
// state and the link; closing the dialog forgets both.
import { useEffect, useRef, useState } from 'react';
import { Loader2Icon, Share2Icon, ShieldAlertIcon, TicketIcon } from 'lucide-react';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { CopyField } from '@/components/app/CopyField';
import { QrCode } from '@/components/auth/QrCode';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { siteInviteLink } from '@/lib/invite';
import { cn } from '@/lib/utils';
import { INVITE_DAY_PRESETS, INVITE_JOB_PRESETS } from '../../../../napplet/src/invite';
import { MAX_INVITE_DAYS, MAX_INVITE_JOBS } from '../../../../napplet/src/protocol';
import { toastProblem } from './notify';

const DAY_MS = 86_400_000;

export type NewInvite = {
  pubkey: string;
  printers: string[];
  daily_jobs: number;
  expires?: number;
  max_jobs?: number;
};

export interface CreateInviteDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  queues: string[];
  /** The server's nprofile, put in the link. */
  server: string;
  /** The owner's name for the server, put in the link. */
  serverName?: string;
  /** The owner's pubkey, shown to the guest. */
  owner?: string;
  onCreate(invite: NewInvite): Promise<unknown>;
  /** Defaults to this site's root URL. */
  base?: string;
  /** Defaults to Date.now. */
  now?: () => number;
}

type Choice = number | 'custom' | 'none';

function Choices({
  label,
  presets,
  value,
  onChange,
  unit,
  noneLabel,
}: {
  label: string;
  presets: readonly number[];
  value: Choice;
  onChange(value: Choice): void;
  unit: (n: number) => string;
  noneLabel: string;
}) {
  const options: { value: Choice; text: string }[] = [
    ...presets.map((n) => ({ value: n as Choice, text: unit(n) })),
    { value: 'custom', text: 'Custom' },
    { value: 'none', text: noneLabel },
  ];
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <Button
          key={String(o.value)}
          type="button"
          size="sm"
          variant={value === o.value ? 'default' : 'outline'}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.text}
        </Button>
      ))}
    </div>
  );
}

const whole = (text: string, min: number, max: number) => {
  const n = Number(text);
  return text.trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};

function InviteForm({
  queues,
  onCreated,
  onCreate,
  link,
  now,
}: {
  queues: string[];
  onCreate(invite: NewInvite): Promise<unknown>;
  onCreated(link: string): void;
  link(secret: Uint8Array): string;
  now: () => number;
}) {
  const [printers, setPrinters] = useState<string[]>(queues.length === 1 ? queues : []);
  const [days, setDays] = useState<Choice>(7);
  const [customDays, setCustomDays] = useState('14');
  const [jobs, setJobs] = useState<Choice>(5);
  const [customJobs, setCustomJobs] = useState('10');
  const [daily, setDaily] = useState('10');
  const [busy, setBusy] = useState(false);

  const dayCount = days === 'none' ? null : days === 'custom' ? whole(customDays, 1, MAX_INVITE_DAYS) : days;
  const jobCount = jobs === 'none' ? null : jobs === 'custom' ? whole(customJobs, 1, MAX_INVITE_JOBS) : jobs;
  const dailyJobs = whole(daily, 0, 10000);
  const problem = !printers.length
    ? 'Choose at least one printer.'
    : dayCount === undefined
      ? `Enter a number of days from 1 to ${MAX_INVITE_DAYS}.`
      : jobCount === undefined
        ? `Enter a number of prints from 1 to ${MAX_INVITE_JOBS}.`
        : dayCount === null && jobCount === null
          ? 'An invite needs an expiry, a print limit or both.'
          : dailyJobs === undefined
            ? 'Enter a daily limit from 0 to 10000.'
            : undefined;

  // Closing the dialog unmounts this form; a create that finishes later must not
  // put its link into the next opening.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const create = async () => {
    if (problem) return;
    setBusy(true);
    try {
      // The secret never leaves this browser except inside the link.
      const secret = generateSecretKey();
      await onCreate({
        pubkey: getPublicKey(secret),
        printers: queues.filter((q) => printers.includes(q)),
        daily_jobs: dailyJobs!,
        ...(dayCount ? { expires: now() + dayCount * DAY_MS } : {}),
        ...(jobCount ? { max_jobs: jobCount } : {}),
      });
      if (mounted.current) onCreated(link(secret));
    } catch (e) {
      toastProblem(e, 'Could not create the invite');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <fieldset className="grid min-w-0 gap-2">
        <legend className="mb-2 text-sm font-medium">Printers</legend>
        {queues.length ? (
          <div className="flex flex-wrap gap-2">
            {queues.map((q) => (
              <Label
                key={q}
                className="flex max-w-full cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 font-normal break-all has-data-checked:border-primary/50 has-data-checked:bg-primary/8"
              >
                <Checkbox
                  checked={printers.includes(q)}
                  onCheckedChange={(on) => setPrinters((list) => (on ? [...list, q] : list.filter((p) => p !== q)))}
                />
                {q}
              </Label>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">This server has no queues yet.</p>
        )}
      </fieldset>

      <div className="grid gap-2">
        <span className="text-sm font-medium">Expires after</span>
        <Choices
          label="Expires after"
          presets={INVITE_DAY_PRESETS}
          value={days}
          onChange={setDays}
          unit={(n) => (n === 1 ? '1 day' : `${n} days`)}
          noneLabel="No expiry"
        />
        {days === 'custom' && (
          <div className="flex items-center gap-2">
            <Input
              aria-label="Days until it expires"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_INVITE_DAYS}
              value={customDays}
              onChange={(e) => setCustomDays(e.target.value)}
              className="w-24"
            />
            <span className="text-sm text-muted-foreground">days (up to {MAX_INVITE_DAYS})</span>
          </div>
        )}
      </div>

      <div className="grid gap-2">
        <span className="text-sm font-medium">Prints allowed in all</span>
        <Choices
          label="Prints allowed in all"
          presets={INVITE_JOB_PRESETS}
          value={jobs}
          onChange={setJobs}
          unit={(n) => (n === 1 ? '1 print' : `${n} prints`)}
          noneLabel="No limit"
        />
        {jobs === 'custom' && (
          <div className="flex items-center gap-2">
            <Input
              aria-label="Prints allowed"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_INVITE_JOBS}
              value={customJobs}
              onChange={(e) => setCustomJobs(e.target.value)}
              className="w-24"
            />
            <span className="text-sm text-muted-foreground">prints (up to {MAX_INVITE_JOBS})</span>
          </div>
        )}
      </div>

      <div className="grid gap-2">
        <Label htmlFor="invite-daily">Jobs per day</Label>
        <Input
          id="invite-daily"
          type="number"
          inputMode="numeric"
          min={0}
          max={10000}
          value={daily}
          onChange={(e) => setDaily(e.target.value)}
          className="w-32"
        />
      </div>

      {problem && <p className="text-xs text-destructive">{problem}</p>}

      <DialogFooter>
        <Button onClick={() => void create()} disabled={!!problem || busy}>
          {busy ? <Loader2Icon className="animate-spin" /> : <TicketIcon />}
          Create invite
        </Button>
      </DialogFooter>
    </div>
  );
}

function InviteResult({ link, onDone }: { link: string; onDone(): void }) {
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const share = async () => {
    try {
      await navigator.share({ title: 'Print Portal invite', text: 'You are invited to print.', url: link });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toastProblem(e, 'Could not share the link');
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Alert variant="warning">
        <ShieldAlertIcon />
        <AlertTitle>This link works like a password</AlertTitle>
        <AlertDescription>
          Anyone who has it can print as the guest until the invite ends. It is shown only this once: Print Portal does
          not keep the key, so copy or share it now.
        </AlertDescription>
      </Alert>
      <CopyField label="Invite link" value={link} />
      <QrCode value={link} label="QR code of the invite link" className="mx-auto w-full max-w-56" />
      <DialogFooter>
        {canShare && (
          <Button variant="outline" onClick={() => void share()}>
            <Share2Icon />
            Share…
          </Button>
        )}
        <Button onClick={onDone}>Done</Button>
      </DialogFooter>
    </div>
  );
}

export function CreateInviteDialog({
  open,
  onOpenChange,
  queues,
  server,
  serverName,
  owner,
  onCreate,
  base,
  now = Date.now,
}: CreateInviteDialogProps) {
  // The link (with the guest's secret) lives only here, and is dropped on close.
  const [link, setLink] = useState<string>();
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setLink(undefined);
  }
  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) setLink(undefined);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className={cn('overflow-x-hidden sm:max-w-lg [&>*]:min-w-0')}>
        <DialogHeader>
          <DialogTitle>{link ? 'Your invite link' : 'Create an invite'}</DialogTitle>
          <DialogDescription>
            {link
              ? 'Send it to the person you invite. Opening it signs them in and connects them to this server.'
              : 'A one-off guest account for someone without a Nostr account. Opening the link signs them in to print right away.'}
          </DialogDescription>
        </DialogHeader>
        {link ? (
          <InviteResult link={link} onDone={() => close(false)} />
        ) : (
          <InviteForm
            queues={queues}
            now={now}
            onCreate={onCreate}
            onCreated={setLink}
            link={(secret) => siteInviteLink({ secret, server, by: owner, name: serverName }, base)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
