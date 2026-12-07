import { useId, useState, type FormEvent } from 'react';
import { ArrowRightIcon, LinkIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { errorText } from '@print-portal/client/jobs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { parseServerInput } from '@/lib/servers';
import { serverAddress } from '../../../../napplet/src/address';
import { cn } from '@/lib/utils';

/**
 * Paste a server nprofile (or npub, hex key, or any share link that carries
 * one) and go straight to `/connect#server=<nprofile>`, which saves the server
 * and opens the app. The input is checked here first, so a typo gets a kind
 * message instead of a broken page.
 */
export function ConnectBox({ className }: { className?: string }) {
  const id = useId();
  const navigate = useNavigate();
  const [value, setValue] = useState('');
  const [problem, setProblem] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) {
      setProblem('Paste the server address your print server owner sent you.');
      return;
    }
    try {
      const server = serverAddress(parseServerInput(value));
      setProblem('');
      void navigate(`/connect#server=${server}`);
    } catch (err) {
      const text = errorText(err);
      setProblem(/[.!?]$/.test(text) ? text : `${text}.`);
    }
  };

  return (
    <form onSubmit={submit} noValidate aria-labelledby={`${id}-title`} className={cn('paper p-5 sm:p-6', className)}>
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-yellow/30 text-yellow-foreground dark:text-yellow">
          <LinkIcon className="size-5" />
        </span>
        <div>
          <h2 id={`${id}-title`} className="text-lg font-semibold">
            Got a server address?
          </h2>
          <p className="text-sm text-muted-foreground">
            Paste the nprofile or share link from your print server's owner to connect.
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <label htmlFor={`${id}-input`} className="sr-only">
          Server address or share link
        </label>
        <Input
          id={`${id}-input`}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (problem) setProblem('');
          }}
          placeholder="nprofile1… or https://…/connect#server=…"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-problem` : undefined}
          className="h-11 font-mono text-sm sm:flex-1"
        />
        <Button type="submit" size="lg" className="h-11 sm:px-5">
          Connect
          <ArrowRightIcon />
        </Button>
      </div>
      {problem && (
        <p id={`${id}-problem`} role="alert" className="mt-2 text-sm font-medium text-destructive">
          {problem}
        </p>
      )}
    </form>
  );
}
