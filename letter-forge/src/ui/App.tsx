import { useEffect, useState } from 'react';
import { CircleCheckIcon, CircleMinusIcon, CircleXIcon, TriangleAlertIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { runtimeHasDomain } from '../domain-availability.ts';
import { installFontFaces } from '../fonts.ts';
import type { Letter } from '../model.ts';
import { OPTIONAL_NAPS, REQUIRED_NAPS, type Nap } from '../naps.ts';
import { Drafts } from './Drafts';
import { LetterScreen } from './LetterScreen';
import { StatusLine } from './StatusLine';
import { EditorProvider } from './store';

// Injected domains are fixed for the load, so one check at startup suffices.
const shell = Boolean((window as Window & { napplet?: unknown }).napplet);
const required = REQUIRED_NAPS.map((nap) => ({ ...nap, present: runtimeHasDomain(nap.domain) }));
const optional = OPTIONAL_NAPS.map((nap) => ({ ...nap, present: runtimeHasDomain(nap.domain) }));
const missing = required.filter((nap) => !nap.present);
const names = new Intl.ListFormat('en', { type: 'conjunction' }).format(missing.map((nap) => nap.name));

let fontsInstalled = false;

function NapList({
  title,
  list,
  isRequired,
}: {
  title: string;
  list: (Nap & { present: boolean })[];
  isRequired: boolean;
}) {
  return (
    <Card size="sm" role="group" aria-labelledby={`naps-${title}`}>
      <CardHeader>
        <CardTitle id={`naps-${title}`}>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="m-0 grid list-none gap-2.5 p-0">
          {list.map((nap) => (
            <li key={nap.domain} className="grid grid-cols-[1rem_minmax(0,1fr)] gap-2 break-words">
              {nap.present ? (
                <CircleCheckIcon className="mt-0.5 size-4 text-success" aria-hidden />
              ) : isRequired ? (
                <CircleXIcon className="mt-0.5 size-4 text-destructive" aria-hidden />
              ) : (
                <CircleMinusIcon className="mt-0.5 size-4 text-muted-foreground" aria-hidden />
              )}
              <span className="grid min-w-0 gap-0.5">
                <span className="flex flex-wrap items-center gap-1.5">
                  <b className={cn('font-medium', isRequired && !nap.present && 'text-destructive')}>{nap.name}</b>
                  <Badge variant={nap.present ? 'success' : isRequired ? 'destructive' : 'secondary'}>
                    {nap.present ? 'available' : isRequired ? 'missing' : 'not available'}
                  </Badge>
                </span>
                <span className="text-xs text-muted-foreground">{nap.use}</span>
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function Unsupported() {
  return (
    <div className="flex h-full flex-col">
      <div className="@container min-h-0 flex-1 overflow-auto p-2" data-select="text">
        <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
          <div className="grid gap-1.5 @2xl:col-span-2">
            <p className="flex items-center gap-2 font-heading text-base font-medium text-destructive" role="alert">
              <TriangleAlertIcon className="size-4 shrink-0" aria-hidden />
              {shell ? 'This shell cannot keep your letters.' : 'Letter Forge must run inside a napplet shell.'}
            </p>
            <p className="text-muted-foreground">
              {shell
                ? `It does not offer ${names}, which Letter Forge needs to keep your drafts. Open it in a shell that supports ${missing.length === 1 ? 'this API' : 'these APIs'}, or ask the shell's developers to add ${missing.length === 1 ? 'it' : 'them'}.`
                : 'It is a napplet: a sandboxed Nostr app that a shell loads and gives storage, your account and a printer. On its own, as a plain web page, it cannot keep your letters. Open it from a napplet shell.'}
            </p>
          </div>
          <NapList title="Required" list={required} isRequired />
          <NapList title="Optional" list={optional} isRequired={false} />
        </div>
      </div>
      <StatusLine fields={['Unsupported shell']} />
    </div>
  );
}

/** The drafts on the desk, or the open letter. */
function Desk() {
  const [open, setOpen] = useState<{ letter: Letter; notice?: string } | null>(null);
  if (open)
    return (
      <EditorProvider key={open.letter.id} initial={open.letter}>
        <LetterScreen notice={open.notice} onClose={() => setOpen(null)} />
      </EditorProvider>
    );
  return <Drafts onOpen={(letter, notice) => setOpen({ letter, notice })} />;
}

export function App() {
  useEffect(() => {
    // The built-in faces, once: the editor, the canvas and the handwriting accents use them.
    if (fontsInstalled) return;
    fontsInstalled = true;
    void installFontFaces();
  }, []);

  return (
    <TooltipProvider delay={400}>
      <div className="app-body h-full">{missing.length ? <Unsupported /> : <Desk />}</div>
      <p className="too-small">Needs at least 320 × 400 to write and print. Enlarge this pane.</p>
    </TooltipProvider>
  );
}
