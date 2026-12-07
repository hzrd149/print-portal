// The bridge between the website's state and the VR scene. React hooks
// (`useVrBridge`) read the shared state (the print tray, the active server's
// printers and jobs, the connection and the signer) and push a `VrState`
// snapshot in with `update()`. The scene reads the bridge's fields, listens
// with `onChange` and `onCue`, and calls its actions, which go to the same
// functions the 2D app calls (`VrActions`). The bridge itself only holds what
// belongs to the scene: which document sits in the printer, the selected job,
// the job cards thrown off the conveyor and the status line. No React, no
// three.js.
import { isTerminal } from '@print-portal/client/jobs';
import { jobMessage } from '@/components/jobs/job-text';
import type { StagedDoc } from '@print-portal/client/documents';
import type { Format } from '@print-portal/client/formats';
import type { PrintCapabilities, PrintOptions } from '@print-portal/client/print-options';
import type { Account, Job } from '@print-portal/client/protocol';
import type { Problem } from '@/lib/errors';
import { itemProblem, type ItemStatus, type Progress, type TrayState } from '@/lib/print/tray';

export type Tone = 'info' | 'ok' | 'warn' | 'error';

export interface Busy {
  label: string;
  /** 0–1, or null while the step has no measurable progress. */
  progress: number | null;
}

/** Things the scene animates once, beyond redrawing the state. */
export type Cue =
  | { type: 'printed'; job: Job }
  | { type: 'failed'; message: string }
  | { type: 'cancelled'; job: Job }
  | { type: 'job-changed'; job: Job; before: string }
  | { type: 'shredded-doc'; id: string };

/**
 * A tray document as the scene sees it. Its `id` is the content digest: the
 * tray may give a document a new id when it goes to another server or account,
 * but its digest stays, and the tray holds each waiting digest only once.
 */
export interface VrDoc {
  id: string;
  /** The tray item's current document id, for tray actions. */
  trayId: string;
  /** The staged document itself (its bytes draw the preview). */
  staged: StagedDoc;
  name: string;
  format: Format;
  size: number;
  status: ItemStatus;
  progress?: Progress;
  /** Why it cannot print on the chosen printer with the batch settings, or ''. */
  problem: string;
  /** The last send failure, as the tray recorded it. */
  failure?: Problem;
  job?: Job;
  /** A page-shaped preview, once drawn. */
  thumb?: HTMLCanvasElement;
}

export interface VrConnection {
  ready: boolean;
  /** A short status, such as "Waiting for your signer…". */
  label: string;
  problem?: Problem;
}

/** Everything the scene shows that lives outside it. */
export interface VrState {
  connection: VrConnection;
  /** The user's account on the active server, once signed in. */
  account?: Account;
  /** The signed-in user's display name. */
  name: string;
  printers: string[];
  printer: string;
  caps: PrintCapabilities | null;
  /** The batch settings every staged document prints with. */
  options: PrintOptions;
  /** Every tray document, sent ones included. */
  docs: VrDoc[];
  /** The newest jobs on the active server, newest first. */
  jobs: Job[];
  /** Whether the signer has a request waiting for the user (a login proof, a file host upload). */
  signing: boolean;
}

/** What the scene can change, routed to the same functions the 2D app uses. */
export interface VrActions {
  setPrinter(name: string): void;
  setOptions(options: PrintOptions): void;
  /** Stage files into the tray. */
  stage(files: File[]): Promise<{ added: number; skipped: number; errors: string[] }>;
  /** Remove a document from the tray; false while it is being sent. */
  remove(trayId: string): boolean;
  /** Queue a document for the chosen printer; returns how many were queued. */
  send(trayId: string): number;
  cancelJob(id: string): Promise<Job>;
  refreshJobs(): Promise<unknown>;
}

export interface BridgeOptions {
  /** Draw a document's preview; omitted in tests, where documents need none. */
  thumb?(doc: StagedDoc): Promise<HTMLCanvasElement>;
}

const NO_ACTIONS: VrActions = {
  setPrinter() {},
  setOptions() {},
  stage: async () => ({ added: 0, skipped: 0, errors: [] }),
  remove: () => false,
  send: () => 0,
  cancelJob: () => Promise.reject(Error('Not connected')),
  refreshJobs: async () => {},
};

export const EMPTY_STATE: VrState = {
  connection: { ready: false, label: 'Not connected' },
  name: '',
  printers: [],
  printer: '',
  caps: null,
  options: {},
  docs: [],
  jobs: [],
  signing: false,
};

export interface StateInput {
  tray: TrayState;
  /** `printers_list` with its defaults (`usePrinters().data`). */
  list?: {
    printers: string[];
    formats: Record<string, string[]>;
    options: Record<string, PrintCapabilities | null>;
    max_blob_bytes: number;
  };
  /** The queue the tray prints on (the tray's choice, or the first one). */
  printer?: string;
  connection: VrConnection;
  account?: Account;
  name: string;
  jobs?: Job[];
  signing?: boolean;
}

/** The scene's view of the shared state. Pure, so it is unit-tested. */
export function buildState({
  tray,
  list,
  printer = '',
  connection,
  account,
  name,
  jobs,
  signing,
}: StateInput): VrState {
  const caps = (printer && list?.options[printer]) || null;
  const target = {
    caps,
    formats: printer ? list?.formats[printer] : undefined,
    maxBlobBytes: list?.max_blob_bytes ?? 0,
  };
  return {
    connection,
    account,
    name,
    printers: list?.printers ?? [],
    printer,
    caps,
    options: tray.batch,
    docs: tray.items.map((it) => ({
      id: it.doc.digest,
      trayId: it.doc.id,
      staged: it.doc,
      name: it.doc.name,
      format: it.doc.format,
      size: it.doc.bytes.length,
      status: it.status,
      progress: it.progress,
      problem: printer ? itemProblem(it, tray.batch, target) : '',
      failure: it.problem,
      job: it.job,
    })),
    jobs: [...(jobs ?? [])].sort((a, b) => b.created - a.created || a.id.localeCompare(b.id)).slice(0, 50),
    signing: !!signing,
  };
}

export class VrBridge {
  state: VrState = EMPTY_STATE;
  /** The digest of the document in the printer's intake. */
  loaded = '';
  /** Jobs shredded off the conveyor; they stay on the server. */
  hidden = new Set<string>();
  selectedJob = '';
  message: { text: string; tone: Tone } = { text: 'System online', tone: 'info' };

  private actions: VrActions = NO_ACTIONS;
  private listeners = new Set<() => void>();
  private cueListeners = new Set<(cue: Cue) => void>();
  private thumbs = new Map<string, HTMLCanvasElement>();
  private drawing = new Set<string>();
  /** The document the PRINT button sent, and the failure it had before, to spot a new one. */
  /**
   * The send being followed: the document's digest, plus the tray ids of earlier
   * sends of the same bytes that were already done when it started (a reprint
   * shares its digest with them, so they must never be mistaken for it).
   */
  private printing: { id: string; failure?: Problem; earlier: Set<string> } | null = null;

  /** The tray item of the send being followed. */
  private printingDoc() {
    const p = this.printing;
    return p ? this.state.docs.findLast((d) => d.id === p.id && !p.earlier.has(d.trayId)) : undefined;
  }

  constructor(private readonly config: BridgeOptions = {}) {}

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  onCue(fn: (cue: Cue) => void) {
    this.cueListeners.add(fn);
    return () => void this.cueListeners.delete(fn);
  }

  private changed() {
    for (const fn of this.listeners) fn();
  }

  private cue(cue: Cue) {
    for (const fn of this.cueListeners) fn(cue);
  }

  setActions(actions: VrActions) {
    this.actions = actions;
  }

  // What the scene reads.

  get account() {
    return this.state.account;
  }
  get printers() {
    return this.state.printers;
  }
  get printer() {
    return this.state.printer;
  }
  get caps() {
    return this.state.caps;
  }
  get options() {
    return this.state.options;
  }
  get jobs() {
    return this.state.jobs;
  }

  /** Documents waiting in the tray (not yet sent), each once its preview is drawn. */
  get docs(): VrDoc[] {
    return this.state.docs
      .filter((d) => d.status !== 'done' && (!this.config.thumb || this.thumbs.has(d.id)))
      .map((d) => ({ ...d, thumb: this.thumbs.get(d.id) }));
  }

  get loadedDoc() {
    return this.docs.find((d) => d.id === this.loaded);
  }

  get visibleJobs() {
    return this.state.jobs.filter((j) => !this.hidden.has(j.id));
  }

  /** The send in progress for the loaded document, or null. */
  get busy(): Busy | null {
    const doc = this.printingDoc();
    if (!doc || (doc.status !== 'queued' && doc.status !== 'sending')) return null;
    return { label: doc.progress?.label ?? 'Waiting', progress: doc.progress?.share ?? null };
  }

  /** Why the loaded document cannot print right now, or ''. */
  get problem() {
    if (!this.state.connection.ready) return '';
    if (!this.printer) return 'No printer access: ask the server owner for a queue';
    return this.loadedDoc?.problem ?? '';
  }

  say(text: string, tone: Tone = 'info') {
    this.message = { text, tone };
    this.changed();
  }

  /** Take a new snapshot of the shared state; called by the React side on every change. */
  update(next: VrState) {
    const before = this.state;
    this.state = next;
    for (const job of next.jobs) {
      const old = before.jobs.find((j) => j.id === job.id);
      if (old && old.status !== job.status) this.cue({ type: 'job-changed', job, before: old.status });
    }
    if (next.signing && !before.signing) this.message = { text: 'Approve the request on your signer…', tone: 'warn' };
    else if (!next.signing && before.signing && this.message.text.startsWith('Approve'))
      this.message = { text: 'Signer answered', tone: 'info' };
    if (before.connection.ready && !next.connection.ready)
      this.message = { text: next.connection.problem?.title ?? next.connection.label, tone: 'warn' };
    else if (!before.connection.ready && next.connection.ready && before !== EMPTY_STATE)
      this.message = { text: 'Uplink restored', tone: 'ok' };
    if (this.loaded && !next.docs.some((d) => d.id === this.loaded && d.status !== 'done') && !this.printing)
      this.loaded = '';
    this.followPrint();
    this.drawThumbs();
    this.changed();
  }

  /** Turn the tray's progress on the document sent from the printer into cues. */
  private followPrint() {
    const printing = this.printing;
    if (!printing) return;
    const doc = this.printingDoc();
    if (!doc) {
      this.printing = null;
      return;
    }
    if (doc.status === 'done' && doc.job) {
      this.printing = null;
      if (this.loaded === doc.id) this.loaded = '';
      this.selectedJob = doc.job.id;
      this.cue({ type: 'printed', job: doc.job });
      const job = this.state.jobs.find((j) => j.id === doc.job!.id) ?? doc.job;
      this.message = {
        text: jobMessage(job),
        tone:
          job.status === 'unknown' || job.status === 'rejected'
            ? 'warn'
            : isTerminal(job) && job.status !== 'completed'
              ? 'error'
              : 'ok',
      };
    } else if (doc.status === 'failed' && doc.failure !== printing.failure) {
      this.printing = null;
      const message = doc.failure ? `${doc.failure.title}. ${doc.failure.hint}` : 'Sending failed';
      this.cue({ type: 'failed', message });
      this.message = { text: message, tone: 'error' };
    } else if (doc.status === 'staged') {
      // Taken back out of the queue from the 2D app.
      this.printing = null;
    }
  }

  private drawThumbs() {
    const draw = this.config.thumb;
    if (!draw) return;
    for (const item of this.state.docs) {
      if (item.status === 'done' || this.thumbs.has(item.id) || this.drawing.has(item.id)) continue;
      this.drawing.add(item.id);
      void draw(item.staged).then((canvas) => {
        this.drawing.delete(item.id);
        this.thumbs.set(item.id, canvas);
        this.changed();
      });
    }
    // Forget previews of documents that left the tray.
    for (const id of this.thumbs.keys()) if (!this.state.docs.some((d) => d.id === id)) this.thumbs.delete(id);
  }

  // The scene's actions.

  /** Put a staged document in the printer's intake, or take it out with ''. */
  load(id: string) {
    if (this.busy) return;
    this.loaded = this.docs.some((d) => d.id === id) ? id : '';
    const doc = this.loadedDoc;
    if (doc) {
      const problem = this.problem;
      this.say(problem || `${doc.name} loaded. Press PRINT.`, problem ? 'warn' : 'info');
    } else this.changed();
  }

  shredDoc(id: string) {
    const doc = this.state.docs.find((d) => d.id === id && d.status !== 'done');
    if (!doc) return;
    if (!this.actions.remove(doc.trayId)) return this.say('That document is being sent', 'warn');
    if (this.loaded === id) this.loaded = '';
    this.cue({ type: 'shredded-doc', id });
    this.say('Document shredded');
  }

  print() {
    if (this.busy) return;
    const doc = this.loadedDoc;
    if (!doc) return this.say('Load a document into the printer first', 'warn');
    if (!this.state.connection.ready)
      return this.say(this.state.connection.problem?.title ?? this.state.connection.label, 'warn');
    const problem = this.problem;
    if (problem) return this.say(problem, 'error');
    const earlier = new Set(this.state.docs.filter((d) => d.id === doc.id && d.status === 'done').map((d) => d.trayId));
    this.printing = { id: doc.id, failure: doc.failure, earlier };
    if (this.actions.send(doc.trayId)) this.say(`Sending ${doc.name} to ${this.printer}`);
    // When nothing was queued the tray marked the document failed; the next update says why.
  }

  setPrinter(name: string) {
    this.actions.setPrinter(name);
  }

  stepPrinter(dir: 1 | -1) {
    const printers = this.printers;
    if (printers.length < 2) return;
    const i = printers.indexOf(this.printer);
    const next = printers[(i + dir + printers.length) % printers.length];
    this.actions.setPrinter(next);
    this.say(`Queue ${next} selected`);
  }

  setOptions(options: PrintOptions) {
    this.actions.setOptions(options);
  }

  async stage(files: File[]) {
    if (!files.length) return;
    const { added, skipped, errors } = await this.actions.stage(files);
    if (errors.length) this.say(errors[0], 'error');
    else if (added) this.say(`${added} document${added === 1 ? '' : 's'} staged`, 'ok');
    else if (skipped) this.say('Already in the tray', 'info');
  }

  selectJob(id: string) {
    this.selectedJob = this.selectedJob === id ? '' : id;
    this.changed();
  }

  /** Shredding a job card cancels the job when it is still running, then hides it. */
  async shredJob(id: string) {
    const job = this.state.jobs.find((j) => j.id === id);
    if (!job) return;
    if (!isTerminal(job)) {
      await this.cancel(id);
      return;
    }
    this.hidden.add(id);
    if (this.selectedJob === id) this.selectedJob = '';
    this.say('Job archived from the conveyor');
  }

  async cancel(id: string) {
    try {
      const job = await this.actions.cancelJob(id);
      this.cue({ type: 'cancelled', job });
      this.say(`Job ${job.status}`, 'warn');
    } catch (e) {
      this.say(e instanceof Error ? e.message : String(e), 'error');
    }
  }

  async refreshJobs() {
    try {
      await this.actions.refreshJobs();
      this.say('Job list refreshed');
    } catch (e) {
      this.say(e instanceof Error ? e.message : String(e), 'error');
    }
  }
}
