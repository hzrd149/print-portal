// Printing on a Print Portal server: connect and sign in, choose a printer
// (its margins then drive the design's no-print zone), then either one duplex
// job or a guided manual flip: side 1, turn the sheet over, side 2.
import { useEffect, useId, useRef, useState } from 'react';
import { identity } from '@napplet/sdk';
import { LogOutIcon, PlugIcon, PrinterIcon, RotateCwIcon } from 'lucide-react';
import { sha256Hex } from '@print-portal/client/blob';
import { errorText, isTerminal } from '@print-portal/client/jobs';
import type { LoginStep } from '@print-portal/client/client';
import { SUBMIT_SETTLE_MS, type PrintProgress, type PrintState } from '@print-portal/client/print';
import { MAX_COPIES } from '@print-portal/client/print-options';
import type { Job } from '@print-portal/client/protocol';
import { Button } from '@/components/ui/button';
import { JobStatusBadge } from '@/components/jobs/JobStatusBadge';
import { layoutFor } from '../folds/index.ts';
import type { MetricsProvider } from '../layout.ts';
import { DEFAULT_MARGIN } from '../margins.ts';
import { letterPdf, PAGE_ORDER, sidePdf } from '../pdf.ts';
import {
  connectServer,
  loadRecentServers,
  planLetterJob,
  queueMargins,
  refreshPrinters,
  rememberServer,
  saveRecentServers,
  sendPdf,
  watchLetterJob,
  type PrintServerSession,
  type RecentServer,
} from '../print-target.ts';
import { CheckBox, Input, NativeSelect } from './kit';
import { FlipGuide } from './FlipGuide';
import { useEditor } from './store';
import { TipButton } from './TipButton';

const LOGIN: Record<LoginStep, string> = {
  contact: 'Reaching the print server…',
  sign: 'Approve the sign-in in your shell…',
  verify: 'The server is checking your sign-in…',
};

function progressText(p: PrintProgress): string {
  const share = p.share === null ? '' : ` ${Math.round(p.share * 100)}%`;
  switch (p.stage) {
    case 'checking':
      return 'Checking with the server…';
    case 'encrypting':
      return 'Encrypting the letter…';
    case 'uploading':
      return `Sending the letter…${share}`;
    case 'registering':
      return 'Registering the upload…';
    case 'submitting':
      return 'Queuing the job…';
  }
}

const COLOR_LABELS: Record<string, string> = { color: 'Colour', monochrome: 'Black and white', auto: 'Automatic' };

/** `idle` → (duplex) `sending` → `done`; manual: `sending` side 1 → `flip` → `sending` side 2 → `done`. */
type Stage = { step: 'idle' } | { step: 'flip' } | { step: 'done' };

/**
 * What a pass's last unfinished attempt left, so a retry never prints twice.
 * Kept across refreshes and printer changes: only a job the server confirms,
 * a check that finds none after `SUBMIT_SETTLE_MS`, or the person's explicit
 * "Forget it" lets it go.
 */
interface Attempt {
  /** The client's retry state (its id is the upload and job id). */
  state: PrintState;
  /** SHA-256 of the PDF it carries: an edit since then makes another document. */
  digest: string;
  /** The server it went to (`PrintServerSession.address`). */
  server: string;
  /** What it printed: `Side 1`, `Side 2` or `The letter`. */
  label: string;
  /** Its submit got no answer and the letter has been edited since: the old version may still print. */
  stale?: boolean;
}

/** A submit that got no answer, which the server may still commit. */
const unanswered = (
  a: Attempt | undefined,
): a is Attempt & { state: PrintState & { attempt: NonNullable<PrintState['attempt']> } } => !!a?.state.attempt;

/** The job the server holds under `id`, or null when it has none. */
async function findJob(s: PrintServerSession, id: string): Promise<Job | null> {
  try {
    return await s.client.job(id);
  } catch (e) {
    if (/Job unavailable/i.test(errorText(e))) return null;
    throw e;
  }
}

export function ServerPrint({ metrics }: { metrics: MetricsProvider | null }) {
  const { letter, setTarget } = useEditor();
  const fold = layoutFor(letter);
  const [user, setUser] = useState('');
  const [recent, setRecent] = useState<RecentServer[]>([]);
  const [address, setAddress] = useState('');
  const addressId = useId();
  const [session, setSession] = useState<PrintServerSession | null>(null);
  const [printer, setPrinter] = useState('');
  const [copies, setCopies] = useState(1);
  const [color, setColor] = useState('');
  const [turnBack, setTurnBack] = useState(false);
  const [stage, setStage] = useState<Stage>({ step: 'idle' });
  const [jobs, setJobs] = useState<(Job | null)[]>([]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  /** What each pass's last attempt left (see `Attempt`); rendered, so a pending one can warn. */
  const [attempts, setAttempts] = useState<(Attempt | undefined)[]>([]);
  const attemptsRef = useRef<(Attempt | undefined)[]>([]);
  /** One job watcher per pass. */
  const watchers = useRef<(AbortController | undefined)[]>([]);

  useEffect(() => {
    let live = true;
    identity
      .getPublicKey()
      .then(async (pubkey) => {
        if (!live || !pubkey) return;
        setUser(pubkey);
        const list = await loadRecentServers(pubkey);
        if (!live) return;
        setRecent(list);
        if (list[0]) setAddress((a) => a || list[0]!.address);
      })
      .catch(() => {});
    return () => {
      live = false;
      stopWatching();
    };
  }, []);

  function stopWatching() {
    for (const w of watchers.current) w?.abort();
    watchers.current = [];
  }

  function putAttempt(pass: number, attempt: Attempt | undefined) {
    attemptsRef.current = Object.assign([...attemptsRef.current], { [pass]: attempt });
    setAttempts(attemptsRef.current);
  }

  async function act(fn: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
      setStatus('');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function keepRecent(next: RecentServer[]) {
    setRecent(next);
    if (user) void saveRecentServers(user, next);
  }

  /**
   * Pick a queue (also after a refresh, with fresh capabilities). Another queue
   * starts the passes over, but never forgets an unfinished attempt: an
   * unanswered one may still print, and the warning below says so.
   */
  function choose(s: PrintServerSession, name: string) {
    const changed = name !== printer;
    setPrinter(name);
    const caps = s.printers.options[name] ?? null;
    setTarget(name ? { label: name, caps } : null);
    setColor((c) => (caps?.color.supported.includes(c) ? c : (caps?.color.default ?? '')));
    setCopies((n) => Math.min(n, Math.max(1, Math.min(caps?.copies ?? 1, MAX_COPIES))));
    if (changed) {
      stopWatching();
      setStage({ step: 'idle' });
      setJobs([]);
    }
  }

  async function connect(to: string) {
    setStatus(LOGIN.contact);
    const s = await connectServer(to.trim(), (step) => setStatus(LOGIN[step]));
    setSession(s);
    const remembered = recent.find((r) => r.address === s.address)?.printer;
    const first = s.printers.printers.includes(remembered ?? '') ? remembered! : (s.printers.printers[0] ?? '');
    choose(s, first);
    keepRecent(rememberServer(recent, s.address, Date.now(), first || undefined));
    setStatus(
      s.printers.printers.length
        ? ''
        : 'Signed in, but you may not print on any printer here yet. Ask the server owner.',
    );
  }

  function disconnect() {
    stopWatching();
    setSession(null);
    setPrinter('');
    setTarget(null);
    setStage({ step: 'idle' });
    setJobs([]);
    setStatus('');
  }

  function follow(s: PrintServerSession, job: Job, pass: number) {
    watchers.current[pass]?.abort();
    watchers.current[pass] = undefined;
    setJobs((list) => Object.assign([...list], { [pass]: job }));
    if (isTerminal(job)) return;
    const abort = new AbortController();
    watchers.current[pass] = abort;
    void (async () => {
      try {
        for await (const next of watchLetterJob(s, job.id, { signal: abort.signal })) {
          if (abort.signal.aborted) break;
          setJobs((list) => Object.assign([...list], { [pass]: next }));
        }
      } catch {
        // The badge keeps the last known status.
      }
    })();
  }

  /** A pass's job is on the server: follow it and, for this printer's passes, move on to the next step. */
  function landed(s: PrintServerSession, job: Job, pass: number, advance: boolean) {
    putAttempt(pass, undefined);
    follow(s, job, pass);
    if (advance) setStage(manual && pass === 0 ? { step: 'flip' } : { step: 'done' });
  }

  /** Ask the server whether an unanswered attempt became a job after all. */
  async function checkEarlier(pass: number) {
    const a = attemptsRef.current[pass];
    if (!session || !a?.state.attempt) return;
    setStatus('Checking with the server…');
    const job = await findJob(session, a.state.id);
    if (job) {
      // Only an attempt at this printer's current pass moves the steps on.
      const label = manual ? `Side ${pass + 1}` : 'The letter';
      landed(session, job, pass, !a.stale && a.label === label && job.printer === printer);
      setStatus(`${a.label}${a.stale ? ', from before your edit,' : ''} reached ${job.printer} after all.`);
    } else if (Date.now() - (a.state.attempt.at ?? 0) >= SUBMIT_SETTLE_MS) {
      putAttempt(pass, undefined);
      setStatus(`${a.label} never reached the server: you can print again.`);
    } else {
      setStatus(`The server has no job from it yet, but it may still arrive for a few minutes.`);
    }
  }

  const caps = session?.printers.options[printer] ?? null;
  const plan = planLetterJob(caps, fold.flip, { paper: letter.paper, copies, color: color || undefined });
  const manual = plan.plan.mode === 'manual';

  async function send(pass: number) {
    if (!session) return;
    const p = plan.passes[pass]!;
    const label = manual ? `Side ${pass + 1}` : 'The letter';
    setStatus('Preparing the PDF…');
    const back = plan.plan.mode === 'duplex' ? plan.plan.backRotation : turnBack ? 180 : 0;
    const pdf =
      manual && plan.splitPages
        ? await sidePdf(letter, fold, PAGE_ORDER[pass]!, {
            metrics: metrics ?? undefined,
            rotation: pass === 1 ? back : 0,
          })
        : await letterPdf(letter, fold, { metrics: metrics ?? undefined, backRotation: back });
    const digest = await sha256Hex(new Uint8Array(pdf));
    let earlier = attemptsRef.current[pass];
    if (earlier && earlier.server !== session.address) {
      // Its id means nothing on this server; an unanswered one stays in the warning.
      if (unanswered(earlier))
        throw Error(`${earlier.label} sent to another server may still print. Reconnect to it to check, or forget it.`);
      earlier = undefined;
    } else if (earlier && earlier.digest !== digest) {
      // The letter (or the pass's page layout) changed since: never send the old upload for it.
      if (unanswered(earlier)) {
        setStatus('Checking the earlier attempt…');
        const job = await findJob(session, earlier.state.id);
        if (job) {
          landed(session, job, pass, false);
          setStatus(
            `${earlier.label}, from before your edit, reached ${job.printer} after all. Print again to send this version.`,
          );
          return;
        }
        if (Date.now() - (earlier.state.attempt.at ?? 0) < SUBMIT_SETTLE_MS) {
          putAttempt(pass, { ...earlier, stale: true });
          throw Error(
            `${earlier.label}, from before your edit, got no answer and may still print. Check it in a few minutes, or forget it to print this version as a new job.`,
          );
        }
      }
      earlier = undefined;
    }
    putAttempt(pass, earlier && { ...earlier, stale: false });
    const job = await sendPdf(session, pdf, printer, p.options, {
      onProgress: (progress) => setStatus(progressText(progress)),
      state: earlier?.state,
      onState: (state) => putAttempt(pass, { state, digest, server: session.address, label }),
    });
    // An earlier unanswered submit to another printer may turn out to have landed: show it, stay on this step.
    setStatus(job.printer === printer ? '' : `${label} reached ${job.printer} on an earlier attempt after all.`);
    landed(session, job, pass, job.printer === printer);
    keepRecent(rememberServer(recent, session.address, Date.now(), printer));
  }

  /** Forget an unanswered attempt on the person's word: the next print is a new job. */
  function forget(pass: number) {
    putAttempt(pass, undefined);
    setError('');
    setStatus('Forgotten: printing again sends a new job.');
  }

  /** Unanswered attempts that the current printer, server or letter no longer match: they may still print. */
  const pending = attempts.flatMap((a, pass) =>
    unanswered(a) && (a.stale || a.server !== session?.address || a.state.attempt.printer !== printer)
      ? [{ pass, a }]
      : [],
  );

  const margins = queueMargins(caps);
  const unknown = Object.values(margins).some((v) => v === null);
  const maxCopies = Math.max(1, Math.min(caps?.copies ?? 1, MAX_COPIES));

  if (!session)
    return (
      <fieldset disabled={busy} className="grid gap-2">
        <div className="grid gap-1">
          <label htmlFor={addressId} className="text-xs text-muted-foreground">
            Server address (nprofile or hex key)
          </label>
          <div className="flex gap-1">
            <Input
              id={addressId}
              value={address}
              placeholder="nprofile1…"
              spellCheck={false}
              onChange={(e) => setAddress(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && address.trim() && void act(() => connect(address))}
            />
            <Button size="sm" disabled={!address.trim()} onClick={() => void act(() => connect(address))}>
              <PlugIcon aria-hidden />
              Connect
            </Button>
          </div>
        </div>
        {recent.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-xs text-muted-foreground">Recent:</span>
            {recent.map((r) => (
              <Button
                key={r.pubkey}
                variant="outline"
                size="xs"
                className="max-w-40"
                title={r.address}
                onClick={() => {
                  setAddress(r.address);
                  void act(() => connect(r.address));
                }}
              >
                <span className="truncate">
                  {r.printer ? `${r.printer} · ` : ''}
                  {r.address.slice(0, 14)}…
                </span>
              </Button>
            ))}
          </div>
        )}
        <Feedback status={status} error={error} />
      </fieldset>
    );

  return (
    <fieldset disabled={busy} className="grid gap-2">
      <div className="flex items-end gap-1">
        <label className="grid min-w-0 flex-1 gap-1">
          <span className="text-xs text-muted-foreground">Printer</span>
          <NativeSelect value={printer} onChange={(e) => choose(session, e.target.value)}>
            {!session.printers.printers.length && <option value="">No printers for you yet</option>}
            {session.printers.printers.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <TipButton
          variant="ghost"
          size="icon-sm"
          tip="Ask the server for its printers again"
          onClick={() =>
            void act(async () => {
              const s = await refreshPrinters(session);
              setSession(s);
              choose(s, s.printers.printers.includes(printer) ? printer : (s.printers.printers[0] ?? ''));
            })
          }
        >
          <RotateCwIcon aria-hidden />
        </TipButton>
        <TipButton variant="ghost" size="icon-sm" tip="Disconnect" onClick={disconnect}>
          <LogOutIcon aria-hidden />
        </TipButton>
      </div>

      {pending.map(({ pass, a }) => (
        <div
          key={pass}
          role="alert"
          className="grid gap-1 rounded-md border border-warning p-2 text-xs text-warning-foreground dark:text-warning"
        >
          <p className="m-0">
            {a.label}
            {a.stale ? ', from before your last edit,' : ''} sent to {a.state.attempt.printer}
            {a.server === session.address ? '' : ' on another server'} got no answer, so it may still print.
          </p>
          <div className="flex flex-wrap gap-1">
            {a.server === session.address && (
              <Button size="xs" variant="outline" onClick={() => void act(() => checkEarlier(pass))}>
                Check it
              </Button>
            )}
            <Button size="xs" variant="ghost" onClick={() => forget(pass)}>
              Forget it (it may print twice)
            </Button>
          </div>
        </div>
      ))}

      {printer && (
        <>
          <p className="m-0 text-xs text-muted-foreground">
            Margins:{' '}
            {(['top', 'bottom', 'left', 'right'] as const)
              .map((edge) => `${edge} ${margins[edge] === null ? '?' : `${margins[edge]} mm`}`)
              .join(' · ')}
            {unknown && <> — unknown margins, assuming {DEFAULT_MARGIN} mm</>}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1">
              <span className="text-xs text-muted-foreground">Copies</span>
              <Input
                type="number"
                min={1}
                max={maxCopies}
                className="w-20"
                value={copies}
                disabled={maxCopies === 1}
                onChange={(e) => setCopies(Math.max(1, Math.min(maxCopies, Math.round(Number(e.target.value)) || 1)))}
              />
            </label>
            {caps && caps.color.supported.length > 1 && (
              <label className="grid gap-1">
                <span className="text-xs text-muted-foreground">Colour</span>
                <NativeSelect className="w-40" value={color} onChange={(e) => setColor(e.target.value)}>
                  {caps.color.supported.map((c) => (
                    <option key={c} value={c}>
                      {COLOR_LABELS[c] ?? c}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            )}
          </div>
          <p className="m-0 text-xs text-muted-foreground">
            {manual
              ? 'This printer cannot print both sides itself: you will print side 1, turn the sheet over, then print side 2.'
              : 'This printer prints both sides in one go.'}
          </p>
          {plan.warnings.length > 0 && (
            <ul className="m-0 grid list-disc gap-0.5 pl-5 text-xs text-warning-foreground dark:text-warning">
              {plan.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}

          {stage.step === 'flip' ? (
            <div className="grid gap-2 rounded-md border border-dashed p-2">
              <FlipGuide layout={fold} />
              <label className="flex items-center gap-2 text-xs">
                <CheckBox checked={turnBack} onChange={(e) => setTurnBack(e.target.checked)} />
                My printer feeds it back the other way round: turn side 2 half round
              </label>
              <div className="flex flex-wrap gap-1">
                <Button size="sm" onClick={() => void act(() => send(1))}>
                  <PrinterIcon aria-hidden />
                  I've turned the sheet over — print side 2
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setStage({ step: 'idle' })}>
                  Start again
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1">
              <Button size="sm" onClick={() => void act(() => send(0))}>
                <PrinterIcon aria-hidden />
                {manual ? 'Print side 1' : stage.step === 'done' ? 'Print again' : 'Print'}
              </Button>
            </div>
          )}
          {jobs.some(Boolean) && (
            <ul className="m-0 grid list-none gap-1 p-0">
              {jobs.map(
                (job, i) =>
                  job && (
                    <li key={i} className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-muted-foreground">{manual ? `Side ${i + 1}` : 'Letter'}</span>
                      <JobStatusBadge status={job.status} />
                      {job.reason && <span className="text-muted-foreground">{job.reason}</span>}
                    </li>
                  ),
              )}
            </ul>
          )}
        </>
      )}
      <Feedback status={status} error={error} />
    </fieldset>
  );
}

function Feedback({ status, error }: { status: string; error: string }) {
  if (error)
    return (
      <p role="alert" className="m-0 text-sm text-destructive">
        {error}
      </p>
    );
  if (status)
    return (
      <p aria-live="polite" className="m-0 text-sm text-muted-foreground">
        {status}
      </p>
    );
  return null;
}
