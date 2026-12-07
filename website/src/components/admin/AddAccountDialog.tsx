// Add someone to the allowlist: find them (key, NIP-05 or a name among the
// owner's follows), then choose their quota, printers and whether they start
// enabled.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeftIcon, AtSignIcon, KeyRoundIcon, Loader2Icon, SearchIcon, UserPlusIcon } from 'lucide-react';
import { UserAvatar } from '@/components/nostr/UserAvatar';
import { UserName } from '@/components/nostr/UserName';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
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
import { Switch } from '@/components/ui/switch';
import { Nip05Badge } from '@/components/nostr/Nip05Badge';
import { useNip05, useProfile } from '@/hooks/useProfile';
import { describeProblem } from '@/lib/errors';
import { parseAccountInput, resolveNip05 } from './account-input';
import { toastProblem } from './notify';
import { useFollows } from './useFollows';

export type NewAccount = {
  pubkey: string;
  printers: string[];
  daily_jobs: number;
  enabled: boolean;
};

export interface AddAccountDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** The signed-in owner, whose follows are searched. */
  owner?: string;
  /** Configured queues to offer. */
  queues: string[];
  /** Keys already on the allowlist (shown, but not offered again). */
  existing: Set<string>;
  onAdd(account: NewAccount): Promise<unknown>;
  /** NIP-05 lookups; tests pass a fake. */
  fetcher?: typeof fetch;
}

const DEFAULT_DAILY_JOBS = 10;
/** How long a NIP-05 lookup may take, in milliseconds. */
const LOOKUP_TIMEOUT = 10_000;

function PersonItem({
  pubkey,
  existing,
  onSelect,
  hint,
}: {
  pubkey: string;
  existing: boolean;
  onSelect(): void;
  hint?: string;
}) {
  const profile = useProfile(pubkey);
  const verified = useNip05(pubkey, profile.nip05) === 'verified';
  return (
    <CommandItem value={`person:${pubkey}`} onSelect={onSelect} disabled={existing}>
      <UserAvatar pubkey={pubkey} size="sm" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{profile.name}</span>
        {hint ? (
          <span className="truncate text-xs text-muted-foreground">{hint}</span>
        ) : verified ? (
          <Nip05Badge pubkey={pubkey} nip05={profile.nip05} showAddress />
        ) : (
          <span className="truncate text-xs text-muted-foreground">{profile.npub.slice(0, 20)}…</span>
        )}
      </span>
      {existing && <span className="text-xs text-muted-foreground">Already added</span>}
    </CommandItem>
  );
}

function FindPerson({
  owner,
  existing,
  onPick,
  fetcher,
}: {
  owner?: string;
  existing: Set<string>;
  onPick(pubkey: string): void;
  fetcher?: typeof fetch;
}) {
  const [query, setQuery] = useState('');
  const [lookup, setLookup] = useState<{ address: string; busy: boolean; error?: string }>();
  const input = parseAccountInput(query);
  const directory = useFollows(owner, true);
  const searchText =
    input.kind === 'search' ? input.query : input.kind === 'nip05' && !query.includes('@') ? query : '';
  const matches = input.kind === 'empty' || searchText ? directory.search(searchText) : [];
  // The running NIP-05 lookup and the address it is for; a changed query or a
  // closed dialog aborts it, and a late answer for another address is ignored.
  const pending = useRef<{ address: string; controller: AbortController }>(undefined);

  const abortLookup = () => {
    pending.current?.controller.abort();
    pending.current = undefined;
  };
  useEffect(() => abortLookup, []);

  const resolve = async (address: { name: string; domain: string; address: string }) => {
    abortLookup();
    const controller = new AbortController();
    pending.current = { address: address.address, controller };
    setLookup({ address: address.address, busy: true });
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(LOOKUP_TIMEOUT)]);
    // Any edit of the query aborts the lookup, so only the current address's answer counts.
    const stale = () => controller.signal.aborted || pending.current?.address !== address.address;
    try {
      const pubkey = await resolveNip05(address, fetcher, signal);
      if (stale()) return;
      if (existing.has(pubkey)) throw Error(`${address.address} already has an account`);
      setLookup(undefined);
      onPick(pubkey);
    } catch (e) {
      if (stale()) return;
      const error = signal.aborted ? `${address.domain} took too long to answer` : describeProblem(e).detail;
      setLookup({ address: address.address, busy: false, error });
    } finally {
      if (pending.current?.controller === controller) pending.current = undefined;
    }
  };

  return (
    <Command shouldFilter={false} label="Find a person" className="rounded-xl! border bg-transparent">
      <CommandInput
        placeholder="Name, NIP-05, npub or hex key"
        value={query}
        onValueChange={(v) => {
          abortLookup();
          setQuery(v);
          setLookup(undefined);
        }}
        autoFocus
      />
      <CommandList className="max-h-80">
        {input.kind === 'invalid' && (
          <p className="px-3 py-4 text-sm text-destructive" role="alert">
            {input.message}
          </p>
        )}
        {input.kind === 'pubkey' && (
          <CommandGroup heading="Key">
            <PersonItem
              pubkey={input.pubkey}
              existing={existing.has(input.pubkey)}
              onSelect={() => onPick(input.pubkey)}
            />
          </CommandGroup>
        )}
        {input.kind === 'nip05' && (
          <CommandGroup heading="NIP-05 address">
            <CommandItem value={`nip05:${input.address}`} onSelect={() => void resolve(input)} disabled={lookup?.busy}>
              {lookup?.busy ? <Loader2Icon className="animate-spin" /> : <AtSignIcon />}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">Look up {input.address}</span>
                {lookup?.error && <span className="text-xs text-destructive">{lookup.error}</span>}
              </span>
            </CommandItem>
          </CommandGroup>
        )}
        {matches.length > 0 && (
          <CommandGroup heading="People you follow">
            {matches.map((m) => (
              <PersonItem
                key={m.pubkey}
                pubkey={m.pubkey}
                existing={existing.has(m.pubkey)}
                onSelect={() => onPick(m.pubkey)}
              />
            ))}
          </CommandGroup>
        )}
        {(input.kind === 'search' || input.kind === 'empty') && !matches.length && (
          <CommandEmpty className="flex flex-col items-center gap-1 px-4 py-6 text-muted-foreground">
            {input.kind === 'empty' ? (
              directory.follows.length ? (
                <>
                  <SearchIcon className="size-5" aria-hidden />
                  Loading the names of people you follow…
                </>
              ) : (
                <>
                  <KeyRoundIcon className="size-5" aria-hidden />
                  Paste an npub, or type a name to search your follows.
                </>
              )
            ) : (
              <>Nobody you follow matches "{input.query}". Try their npub or NIP-05 address.</>
            )}
          </CommandEmpty>
        )}
      </CommandList>
    </Command>
  );
}

function AccountForm({
  pubkey,
  queues,
  onBack,
  onAdd,
}: {
  pubkey: string;
  queues: string[];
  onBack(): void;
  onAdd(account: NewAccount): Promise<unknown>;
}) {
  const profile = useProfile(pubkey);
  const [quota, setQuota] = useState(String(DEFAULT_DAILY_JOBS));
  const [printers, setPrinters] = useState<string[]>(queues.length === 1 ? queues : []);
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const daily = Number(quota);
  const quotaValid = quota.trim() !== '' && Number.isInteger(daily) && daily >= 0 && daily <= 10000;

  const submit = async () => {
    if (!quotaValid) return;
    setBusy(true);
    try {
      await onAdd({ pubkey, printers: queues.filter((q) => printers.includes(q)), daily_jobs: daily, enabled });
    } catch (e) {
      toastProblem(e, `Could not add ${profile.name}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="paper flex min-w-0 items-center gap-3 p-3">
        <UserAvatar pubkey={pubkey} size="lg" />
        <div className="flex min-w-0 flex-1 flex-col">
          <UserName pubkey={pubkey} showNip05 />
          <span className="truncate font-mono text-xs text-muted-foreground" title={profile.npub}>
            {profile.npub}
          </span>
        </div>
        <Button variant="ghost" size="sm" onClick={onBack} className="shrink-0">
          <ArrowLeftIcon />
          Change
        </Button>
      </div>

      <div className="grid gap-2">
        <Label htmlFor="new-quota">Jobs per day</Label>
        <Input
          id="new-quota"
          type="number"
          inputMode="numeric"
          min={0}
          max={10000}
          value={quota}
          onChange={(e) => setQuota(e.target.value)}
          aria-invalid={!quotaValid || undefined}
          aria-describedby="new-quota-hint"
          className="w-32"
        />
        <p id="new-quota-hint" className="text-xs text-muted-foreground">
          {quotaValid ? 'Counted per UTC day. 0 keeps them from printing.' : 'Enter a whole number from 0 to 10000.'}
        </p>
      </div>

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

      <Label className="flex items-center justify-between gap-3 font-normal">
        <span className="flex flex-col">
          <span className="font-medium">Enabled</span>
          <span className="text-xs text-muted-foreground">Turn off to add them now and let them in later.</span>
        </span>
        <Switch checked={enabled} onCheckedChange={setEnabled} />
      </Label>

      <DialogFooter>
        <Button onClick={() => void submit()} disabled={!quotaValid || busy} className="max-w-full min-w-0">
          {busy ? <Loader2Icon className="animate-spin" /> : <UserPlusIcon />}
          <span className="truncate">Add {profile.name}</span>
        </Button>
      </DialogFooter>
    </div>
  );
}

export function AddAccountDialog({
  open,
  onOpenChange,
  owner,
  queues,
  existing,
  onAdd,
  fetcher,
}: AddAccountDialogProps) {
  const [picked, setPicked] = useState<string>();
  // Closed from outside (or here), the next opening starts with the search again.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (!open) setPicked(undefined);
  }
  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) setPicked(undefined);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="overflow-x-hidden sm:max-w-lg [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>{picked ? 'Add this account' : 'Add an account'}</DialogTitle>
          <DialogDescription>
            {picked
              ? 'Choose what they may do. You can change it any time.'
              : 'Find them by name among the people you follow, or paste their npub or NIP-05 address.'}
          </DialogDescription>
        </DialogHeader>
        {picked ? (
          <AccountForm
            key={picked}
            pubkey={picked}
            queues={queues}
            onBack={() => setPicked(undefined)}
            onAdd={async (account) => {
              await onAdd(account);
              close(false);
            }}
          />
        ) : (
          <FindPerson owner={owner} existing={existing} onPick={setPicked} fetcher={fetcher} />
        )}
      </DialogContent>
    </Dialog>
  );
}
