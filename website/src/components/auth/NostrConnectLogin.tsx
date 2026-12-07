import { useEffect, useEffectEvent, useState } from 'react';
import { CheckIcon, CopyIcon, ExternalLinkIcon, Loader2Icon, LinkIcon } from 'lucide-react';
import { useAccountManager } from 'applesauce-react/hooks';
import { loginBunker, loginNip05, startNostrConnect } from '@print-portal/client/nostr';
import { errorText } from '@print-portal/client/jobs';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { APP_NAME } from '@/lib/nostr';
import { QrCode } from './QrCode';
import { useLoginAction } from './useLoginAction';

/** Scan a nostrconnect:// QR with a signer app, or paste a bunker:// link or a NIP-05 address. */
export function NostrConnectLogin({ onDone }: { onDone: () => void }) {
  return (
    <div className="flex flex-col gap-5">
      <ConnectQr onDone={onDone} />
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <Separator className="flex-1" />
        or
        <Separator className="flex-1" />
      </div>
      <BunkerForm onDone={onDone} />
    </div>
  );
}

function ConnectQr({ onDone }: { onDone: () => void }) {
  const accounts = useAccountManager();
  const [uri, setUri] = useState<string>();
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState(false);
  const connected = useEffectEvent(onDone);

  useEffect(() => {
    const pending = startNostrConnect(accounts, { name: APP_NAME });
    setUri(pending.uri);
    let live = true;
    pending.done.then(
      () => live && connected(),
      (e: unknown) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
      pending.cancel();
    };
  }, [accounts]);

  const copy = async () => {
    if (!uri) return;
    await navigator.clipboard.writeText(uri);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <p className="text-sm text-muted-foreground">
        Scan with a signer app such as Amber, Primal or nsec.app. It asks you to approve the connection.
      </p>
      <div className="paper p-3">
        {uri ? (
          <QrCode value={uri} label="Nostr Connect QR code" className="size-52" />
        ) : (
          <div className="flex size-52 items-center justify-center">
            <Loader2Icon className="animate-spin text-muted-foreground" />
          </div>
        )}
      </div>
      <p className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
        <Loader2Icon className="size-3 animate-spin" aria-hidden /> Waiting for your signer…
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" size="sm" disabled={!uri} onClick={() => void copy()}>
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? 'Copied' : 'Copy link'}
        </Button>
        {uri && (
          <a href={uri} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            <ExternalLinkIcon />
            Open signer app
          </a>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function BunkerForm({ onDone }: { onDone: () => void }) {
  const accounts = useAccountManager();
  const [value, setValue] = useState('');
  const { busy, error, setBusy, run } = useLoginAction(onDone);

  const submit = () => {
    const text = value.trim();
    if (!text) return;
    if (/^bunker:\/\//i.test(text)) return void run('Contacting the bunker…', () => loginBunker(accounts, text));
    void run('Looking up the address…', () =>
      loginNip05(accounts, text, (_relays, guessed) =>
        setBusy(guessed ? 'Asking your signer on its usual relays…' : 'Asking your signer…'),
      ),
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="bunker-input">Bunker link or NIP-05 address</Label>
      <div className="flex gap-2">
        <Input
          id="bunker-input"
          placeholder="bunker://… or name@example.com"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={value}
          disabled={!!busy}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
        <Button onClick={submit} disabled={!!busy || !value.trim()}>
          {busy ? <Loader2Icon className="animate-spin" /> : <LinkIcon />}
          Connect
        </Button>
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {busy ?? 'Paste the bunker:// link from your signer, or the NIP-05 address it signs for.'}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
