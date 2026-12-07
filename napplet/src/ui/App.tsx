import { useEffect, useState } from 'react';
import { identity } from '@napplet/sdk';
import { CircleCheckIcon, CircleMinusIcon, CircleXIcon, TriangleAlertIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { runtimeHasDomain } from '../domain-availability.js';
import { OPTIONAL_NAPS, REQUIRED_NAPS, type Nap } from '../naps.js';
import { Portal } from './Portal';
import { StatusLine } from './StatusLine';

// Injected domains are fixed for the load, so one check at startup suffices.
const shell = Boolean((window as Window & { napplet?: unknown }).napplet);
const required = REQUIRED_NAPS.map((nap) => ({ ...nap, present: runtimeHasDomain(nap.domain) }));
const optional = OPTIONAL_NAPS.map((nap) => ({ ...nap, present: runtimeHasDomain(nap.domain) }));
const missing = required.filter((nap) => !nap.present);
const names = new Intl.ListFormat('en', { type: 'conjunction' }).format(missing.map((nap) => nap.name));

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

/** The shell check, then the signed-in shell user's portal. */
export function App() {
  const [user, setUser] = useState('');
  const [message, setMessage] = useState('Reading shell identity…');
  useEffect(() => {
    if (missing.length) return;
    let changed = false;
    let live = true;
    function set(value: string) {
      setUser(value);
      setMessage('Sign in to the host app to print.');
    }
    const sub = identity.onChanged((value) => {
      changed = true;
      set(value);
    });
    identity
      .getPublicKey()
      .then((value) => {
        if (live && !changed) set(value);
      })
      .catch(() => {
        if (live) setMessage('Shell identity unavailable.');
      });
    return () => {
      live = false;
      sub.close();
    };
  }, []);

  if (missing.length)
    return (
      <div className="flex h-full flex-col">
        <div className="@container min-h-0 flex-1 overflow-auto p-2" data-select="text">
          <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
            <div className="grid gap-1.5 @2xl:col-span-2">
              <p className="flex items-center gap-2 font-heading text-base font-medium text-destructive" role="alert">
                <TriangleAlertIcon className="size-4 shrink-0" aria-hidden />
                {shell ? 'This shell cannot run Print Portal.' : 'Print Portal must run inside a napplet shell.'}
              </p>
              <p className="text-muted-foreground">
                {shell
                  ? `It does not offer ${names}, which Print Portal needs to sign you in and send documents to a print server. Open it in a shell that supports ${missing.length === 1 ? 'this API' : 'these APIs'}, or ask the shell's developers to add ${missing.length === 1 ? 'it' : 'them'}.`
                  : 'It is a napplet: a sandboxed Nostr app that a shell loads and gives access to your account and relays. On its own, as a plain web page, it cannot sign in or print. Open it from a napplet shell.'}
              </p>
            </div>
            <NapList title="Required" list={required} isRequired />
            <NapList title="Optional" list={optional} isRequired={false} />
          </div>
        </div>
        <StatusLine fields={['Unsupported shell']} />
      </div>
    );
  if (user) return <Portal key={user} user={user} />;
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-auto p-2">
        <p className="text-muted-foreground">{message}</p>
      </div>
      <StatusLine fields={['Not signed in']} />
    </div>
  );
}
