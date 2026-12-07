import { useState, type KeyboardEvent } from 'react';
import { PlusIcon } from 'lucide-react';
import { errorText } from '@print-portal/client/jobs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useServerList } from '@/hooks/useServers';
import type { SavedServer } from '@/lib/servers';

export interface AddServerFormProps {
  /** Make the new server the active one (default true). */
  activate?: boolean;
  onAdded?(server: SavedServer): void;
  /** Prefix for the input ids when the form shows twice on a page. */
  idPrefix?: string;
}

/** Add a server by nprofile, npub, hex key or share link, with an optional name. */
export function AddServerForm({ activate = true, onAdded, idPrefix = 'add-server' }: AddServerFormProps) {
  const { add } = useServerList();
  const [address, setAddress] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();

  const submit = () => {
    try {
      const server = add(address, name, activate);
      setAddress('');
      setName('');
      setError(undefined);
      onAdded?.(server);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const onEnter = (e: KeyboardEvent) => e.key === 'Enter' && submit();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-address`}>Server address</Label>
        <Input
          id={`${idPrefix}-address`}
          placeholder="nprofile1…, npub1… or a share link"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={address}
          aria-invalid={!!error || undefined}
          aria-describedby={`${idPrefix}-help`}
          onChange={(e) => setAddress(e.target.value)}
          onKeyDown={onEnter}
        />
        <p id={`${idPrefix}-help`} className={error ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
          {error ?? "Ask the server's operator for its nprofile or a share link."}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-name`}>
          Name <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Input
          id={`${idPrefix}-name`}
          placeholder="Office printer"
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={onEnter}
        />
      </div>
      <Button onClick={submit} disabled={!address.trim()} className="self-start">
        <PlusIcon />
        Add server
      </Button>
    </div>
  );
}
