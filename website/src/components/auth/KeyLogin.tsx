import { useState } from 'react';
import { EyeIcon, EyeOffIcon, KeyRoundIcon, SparklesIcon, TriangleAlertIcon } from 'lucide-react';
import { useAccountManager } from 'applesauce-react/hooks';
import { generateAccount, loginPrivateKey } from '@print-portal/client/nostr';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useLoginAction } from './useLoginAction';

/** Paste an nsec (or make a new key). The key is saved in this browser. */
export function KeyLogin({ onDone }: { onDone: () => void }) {
  const accounts = useAccountManager();
  const [value, setValue] = useState('');
  const [shown, setShown] = useState(false);
  const { busy, error, run } = useLoginAction(onDone);

  const submit = () => {
    if (value.trim()) void run('Signing in…', () => loginPrivateKey(accounts, value));
  };

  return (
    <div className="flex flex-col gap-4">
      <Alert variant="warning">
        <TriangleAlertIcon />
        <AlertTitle>Your key is stored in this browser</AlertTitle>
        <AlertDescription>
          Anyone with access to this browser profile can use it. Prefer an extension or a signer app, and only use a key
          here on a device you trust.
        </AlertDescription>
      </Alert>
      <div className="flex flex-col gap-2">
        <Label htmlFor="nsec-input">Private key</Label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Input
              id="nsec-input"
              type={shown ? 'text' : 'password'}
              placeholder="nsec1…"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className="pr-9"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              className="absolute top-0.5 right-0.5"
              aria-label={shown ? 'Hide key' : 'Show key'}
              aria-pressed={shown}
              onClick={() => setShown(!shown)}
            >
              {shown ? <EyeOffIcon /> : <EyeIcon />}
            </Button>
          </div>
          <Button onClick={submit} disabled={!!busy || !value.trim()}>
            <KeyRoundIcon />
            Sign in
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="rounded-xl border border-dashed p-3 text-sm">
        <p className="text-muted-foreground">
          New to Nostr? Make a fresh key. It cannot print until a server owner adds its npub.
        </p>
        <Button
          variant="link"
          className="h-auto px-0"
          disabled={!!busy}
          onClick={() => void run('Creating a key…', () => generateAccount(accounts))}
        >
          <SparklesIcon />
          Create a new key
        </Button>
      </div>
    </div>
  );
}
