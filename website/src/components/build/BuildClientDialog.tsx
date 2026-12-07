// "Build your own client": hands an AI app builder a prompt and the Print
// Portal guide, filled with a server address or left generic.
import { useId, useState, type ReactNode } from 'react';
import {
  ArrowUpRightIcon,
  ClipboardCopyIcon,
  FileTextIcon,
  ScrollTextIcon,
  ShieldAlertIcon,
  SparklesIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { errorText } from '@print-portal/client/jobs';
import { CopyField } from '@/components/app/CopyField';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { replitUrl } from '@/build/builders';
import { GUIDE_SOURCE, hostedGuideUrl } from '@/build/guide';
import { PUBLIC_SITE, SHAKESPEARE_URL, fullContext, inlinePrompt, linkedPrompt, replitPrompt } from '@/build/prompts';
import { copyText } from '@/lib/clipboard';
import { parseServerInput } from '@/lib/servers';
import { cn } from '@/lib/utils';
import { serverAddress } from '../../../../napplet/src/address';

export const SHAKESPEARE_TOAST = 'Prompt copied — paste it into Shakespeare';

const openTab = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');

/** A pasted server address as an nprofile, or why it is not one. */
function readAddress(input: string): { nprofile?: string; problem?: string } {
  if (!input.trim()) return {};
  try {
    return { nprofile: serverAddress(parseServerInput(input)) };
  } catch (err) {
    const text = errorText(err);
    return { problem: /[.!?]$/.test(text) ? text : `${text}.` };
  }
}

export interface BuildClientDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** The server to build for, as an nprofile. Without one the dialog takes a pasted address, or none. */
  nprofile?: string;
  /** The server's display name, for the title. */
  serverName?: string;
}

/** The "Build your own client" dialog: Replit, Shakespeare or any AI assistant, with the prompt ready. */
export function BuildClientDialog({ open, onOpenChange, nprofile, serverName }: BuildClientDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Build your own client{serverName ? ` for ${serverName}` : ''}</DialogTitle>
          <DialogDescription>
            Hand an AI app builder a ready prompt and the Print Portal guide, and it writes a print app that talks to
            the server directly over Nostr.
          </DialogDescription>
        </DialogHeader>
        <BuildClientBody nprofile={nprofile} />
      </DialogContent>
    </Dialog>
  );
}

function BuildClientBody({ nprofile: given }: { nprofile?: string }) {
  const id = useId();
  const [pasted, setPasted] = useState('');
  const [leaveOut, setLeaveOut] = useState(false);
  const [inline, setInline] = useState(false);

  const read = given ? { nprofile: given } : readAddress(pasted);
  const address = leaveOut ? undefined : read.nprofile;
  // This site's own copy, for the person reading; prompts name the public site's.
  const guideUrl = hostedGuideUrl();
  const prompt = inline ? inlinePrompt(address) : linkedPrompt(address);
  const replit = replitUrl(replitPrompt(GUIDE_SOURCE, address), PUBLIC_SITE);

  const openShakespeare = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      toast.error('The browser blocked the clipboard', {
        description: 'Use “Copy prompt” below, or select the preview and copy it by hand.',
      });
      return;
    }
    toast.success(SHAKESPEARE_TOAST, {
      // A fallback for when the browser blocks the new tab.
      action: { label: 'Open Shakespeare', onClick: () => openTab(SHAKESPEARE_URL) },
    });
    openTab(SHAKESPEARE_URL);
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <section aria-labelledby={`${id}-server`} className="flex min-w-0 flex-col gap-3">
        <h3 id={`${id}-server`} className="sr-only">
          Server
        </h3>
        {given ? (
          <CopyField label="Server address" value={given} />
        ) : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-address`}>Server address (optional)</Label>
            <Input
              id={`${id}-address`}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              placeholder="nprofile1… or a share link"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={read.problem ? true : undefined}
              aria-describedby={`${id}-address-hint`}
              className="font-mono text-sm"
            />
            <p
              id={`${id}-address-hint`}
              className={cn('text-xs', read.problem ? 'font-medium text-destructive' : 'text-muted-foreground')}
            >
              {read.problem ?? 'Paste a server to build an app for it, or leave this empty: the app will ask for one.'}
            </p>
          </div>
        )}
        {read.nprofile && (
          <Label className="flex items-center justify-between gap-3 font-normal">
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">Leave the server address out</span>
              <span className="text-xs text-muted-foreground">
                The prompt keeps a placeholder instead, and the app asks for the address when it starts.
              </span>
            </span>
            <Switch checked={leaveOut} onCheckedChange={setLeaveOut} />
          </Label>
        )}
      </section>

      <Alert variant="info" role="note">
        <ShieldAlertIcon aria-hidden />
        <AlertTitle>The prompt goes to a third-party AI service</AlertTitle>
        <AlertDescription>
          {address
            ? 'It includes this server’s address (its public key and relays), which the builder and its AI provider will see. The address lets no one print: only accounts on the allowlist can sign in. Your keys and documents are never included.'
            : 'It contains no server address, keys or documents: only the public Print Portal guide.'}
        </AlertDescription>
      </Alert>

      <section aria-labelledby={`${id}-builders`} className="flex flex-col gap-3">
        <h3 id={`${id}-builders`} className="text-base font-semibold">
          Pick a builder
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <BuilderCard
            name="Replit"
            tint="bg-yellow/30 text-yellow-foreground dark:text-yellow"
            body="Opens Replit Agent with the whole guide already in the prompt."
            caveat="Needs a Replit account, and Agent is a paid plan after the trial. Apps in a personal workspace are public by default."
          >
            <a
              href={replit}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(buttonVariants(), 'h-auto min-h-8 w-full py-1.5 whitespace-normal')}
            >
              Open in Replit
              <ArrowUpRightIcon aria-hidden />
            </a>
          </BuilderCard>
          <BuilderCard
            name="Shakespeare"
            tint="bg-magenta/15 text-magenta"
            body="A Nostr-native AI builder in the browser. Paste the prompt into its chat."
            caveat="Bring your own AI provider key or buy Shakespeare credits. Projects stay in your browser."
          >
            <Button className="h-auto min-h-8 w-full py-1.5 whitespace-normal" onClick={() => void openShakespeare()}>
              Copy prompt &amp; open Shakespeare
              <ArrowUpRightIcon aria-hidden />
            </Button>
          </BuilderCard>
        </div>
      </section>

      <section aria-labelledby={`${id}-other`} className="flex flex-col gap-3">
        <div>
          <h3 id={`${id}-other`} className="text-base font-semibold">
            Any other AI assistant
          </h3>
          <p className="text-sm text-muted-foreground">
            Copy the short prompt, or the full guide for assistants that cannot open links.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button variant="outline" onClick={() => void copyText(prompt, 'Prompt')}>
            <ClipboardCopyIcon aria-hidden />
            Copy prompt
          </Button>
          <Button variant="outline" onClick={() => void copyText(fullContext(GUIDE_SOURCE, address), 'Full context')}>
            <ScrollTextIcon aria-hidden />
            Copy full context
          </Button>
          <a href={guideUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: 'ghost' })}>
            <FileTextIcon aria-hidden />
            Open the guide (context.md)
            <ArrowUpRightIcon aria-hidden />
          </a>
        </div>
        <Label className="flex items-center justify-between gap-3 font-normal">
          <span className="flex flex-col gap-0.5">
            <span className="font-medium">Put the essentials in the prompt</span>
            <span className="text-xs text-muted-foreground">
              A longer prompt with no link to this site, for builders that cannot open links.
            </span>
          </span>
          <Switch checked={inline} onCheckedChange={setInline} />
        </Label>
        <details className="group rounded-xl border bg-muted/40">
          <summary className="cursor-pointer rounded-xl px-3 py-2 text-sm font-medium outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50">
            Preview the prompt
          </summary>
          <pre className="max-h-64 overflow-auto border-t px-3 py-2 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
            {prompt}
          </pre>
        </details>
      </section>
    </div>
  );
}

function BuilderCard({
  name,
  tint,
  body,
  caveat,
  children,
}: {
  name: string;
  tint: string;
  body: string;
  caveat: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4">
      <div className="flex items-start gap-3">
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', tint)} aria-hidden>
          <SparklesIcon className="size-4.5" />
        </span>
        <div className="min-w-0">
          <h4 className="font-semibold">{name}</h4>
          <p className="text-sm text-muted-foreground">{body}</p>
        </div>
      </div>
      {children}
      <p className="text-xs text-muted-foreground">{caveat}</p>
    </div>
  );
}
