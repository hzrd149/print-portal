// Choose an account by name: a searchable list of the server's accounts with
// their profiles, plus any pasted npub, nprofile or hex key.
import { useState } from 'react';
import { CheckIcon, ChevronsUpDownIcon, UserIcon, XIcon } from 'lucide-react';
import { UserAvatar } from '@/components/nostr/UserAvatar';
import { UserChip } from '@/components/nostr/UserChip';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Nip05Badge } from '@/components/nostr/Nip05Badge';
import { displayNip05, useNip05, useProfile } from '@/hooks/useProfile';
import { cn } from '@/lib/utils';
import { parseAccountInput } from './account-input';

export interface AccountPickerProps {
  /** Keys to offer (the server's accounts). */
  accounts: string[];
  value: string | undefined;
  onChange(pubkey: string | undefined): void;
  /** Button text when nothing is chosen. */
  placeholder?: string;
  /** What the picker filters by, for screen readers ("Owner"). */
  label?: string;
  /** False when `accounts` is cut short; the list then says a key can be pasted. */
  complete?: boolean;
  className?: string;
}

function AccountOption({
  pubkey,
  selected,
  onSelect,
  forceMount,
}: {
  pubkey: string;
  selected: boolean;
  onSelect(): void;
  forceMount?: boolean;
}) {
  const profile = useProfile(pubkey);
  // A NIP-05 address finds someone only once it checks out.
  const verified = useNip05(pubkey, profile.nip05) === 'verified' && profile.nip05;
  return (
    <CommandItem
      value={pubkey}
      keywords={[profile.name, verified ? displayNip05(verified) : '', profile.npub]}
      onSelect={onSelect}
      forceMount={forceMount}
    >
      <UserAvatar pubkey={pubkey} size="sm" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{profile.name}</span>
        {verified && <Nip05Badge pubkey={pubkey} nip05={verified} showAddress />}
      </span>
      {selected && <CheckIcon aria-hidden />}
    </CommandItem>
  );
}

export function AccountPicker({
  accounts,
  value,
  onChange,
  placeholder = 'Anyone',
  label = 'Owner',
  complete = true,
  className,
}: AccountPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const typed = parseAccountInput(query);
  const pasted = typed.kind === 'pubkey' && !accounts.includes(typed.pubkey) ? typed.pubkey : undefined;
  const choose = (pubkey: string | undefined) => {
    onChange(pubkey);
    setOpen(false);
    setQuery('');
  };
  return (
    <div className={cn('flex min-w-0 items-center gap-1', className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              size="sm"
              className="min-w-0 flex-1 justify-between gap-2 font-normal"
              aria-label={value ? `${label} filter` : `${label} filter: ${placeholder}`}
            />
          }
        >
          {value ? (
            <UserChip pubkey={value} size="sm" className="[&_[data-slot=avatar]]:size-5" />
          ) : (
            <span className="flex items-center gap-2 text-muted-foreground">
              <UserIcon className="size-4" aria-hidden />
              {placeholder}
            </span>
          )}
          <ChevronsUpDownIcon className="size-4 opacity-50" aria-hidden />
        </PopoverTrigger>
        <PopoverContent className="w-80 p-0" align="start">
          <Command label={`Choose ${label.toLowerCase()}`}>
            <CommandInput placeholder="Name, NIP-05 or npub…" value={query} onValueChange={setQuery} />
            <CommandList>
              <CommandEmpty>No account matches.</CommandEmpty>
              {pasted && (
                <CommandGroup heading="Pasted key" forceMount>
                  <AccountOption pubkey={pasted} selected={false} onSelect={() => choose(pasted)} forceMount />
                </CommandGroup>
              )}
              <CommandGroup heading="Accounts">
                {accounts.map((pubkey) => (
                  <AccountOption
                    key={pubkey}
                    pubkey={pubkey}
                    selected={pubkey === value}
                    onSelect={() => choose(pubkey)}
                  />
                ))}
              </CommandGroup>
            </CommandList>
            {!complete && (
              <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                Showing the first {accounts.length} accounts. Paste an npub or hex key to pick someone else.
              </p>
            )}
          </Command>
        </PopoverContent>
      </Popover>
      {value && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => onChange(undefined)}
          aria-label={`Clear ${label.toLowerCase()} filter`}
        >
          <XIcon />
        </Button>
      )}
    </div>
  );
}
