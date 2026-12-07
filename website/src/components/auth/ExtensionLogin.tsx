import { Loader2Icon, PuzzleIcon } from 'lucide-react';
import { useAccountManager } from 'applesauce-react/hooks';
import { loginExtension } from '@print-portal/client/nostr';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useLoginAction } from './useLoginAction';

export function ExtensionLogin({ onDone }: { onDone: () => void }) {
  const accounts = useAccountManager();
  const { busy, error, run } = useLoginAction(onDone);
  const available = typeof window !== 'undefined' && 'nostr' in window;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Use a NIP-07 extension such as Alby, nos2x or Keys.band. Your key stays in the extension; it only signs the
        login.
      </p>
      {!available && (
        <Alert>
          <PuzzleIcon />
          <AlertDescription>
            No Nostr extension found in this browser. Install one, then reload this page.
          </AlertDescription>
        </Alert>
      )}
      <Button
        size="lg"
        disabled={!!busy || !available}
        onClick={() => void run('Waiting for the extension…', () => loginExtension(accounts))}
      >
        {busy ? <Loader2Icon className="animate-spin" /> : <PuzzleIcon />}
        {busy ?? 'Sign in with extension'}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
