// The batch tray: staged documents, the settings they print with, and the
// queue that uploads and submits them. It lives outside React, so a batch keeps
// sending while the user looks at another page. Each document keeps its id
// from staging to submit, so a retry resumes its upload (the server returns
// the chunks it already holds) and never prints twice.
import type { PrintClient } from '@print-portal/client/cvm';
import { docProblem, isLarge, type StagedDoc } from '@print-portal/client/documents';
import type { BlobRef } from '../../../../napplet/src/blob';
import {
  checkOptions,
  NO_CAPABILITIES,
  type PrintCapabilities,
  type PrintOptions,
} from '../../../../napplet/src/print-options';
import { CHUNK_BYTES, type Job } from '../../../../napplet/src/protocol';
import type { Problem } from '@/lib/errors';
import type { Library } from '@/lib/library';
import { mergeOptions } from './options';
import { errorText } from '@print-portal/client/jobs';
import { describeSendProblem, uploadLimit, uploadLost } from './problems';
import { TaskQueue } from './queue';

/** The most documents the tray holds; staging more drops the oldest finished ones first. */
export const TRAY_LIMIT = 30;

export type ItemStatus = 'staged' | 'queued' | 'sending' | 'done' | 'failed';
export type ItemSource = 'file' | 'paste' | 'note' | 'share' | 'reprint';

export interface Progress {
  label: string;
  /** 0–1, or null while the step cannot be measured. */
  share: number | null;
  /** A detail such as "3 of 12 chunks". */
  detail?: string;
}

export interface TrayItem {
  doc: StagedDoc;
  source: ItemSource;
  /** Settings for this document only, on top of the batch settings. */
  overrides: PrintOptions;
  status: ItemStatus;
  progress?: Progress;
  problem?: Problem;
  /** The submitted job, once done. */
  job?: Job;
  /** The server (hex pubkey) it went to, once sent. */
  server?: string;
  /** The signed-in user (hex) it was sent as. */
  user?: string;
  printer?: string;
  /**
   * The last `jobs_submit` that did not answer clearly (a timeout, a dropped
   * relay): the server may have committed the job anyway, so a retry asks
   * `jobs_get` first.
   */
  attempt?: { printer: string; options: PrintOptions };
}

export interface TrayState {
  items: TrayItem[];
  /** Settings every document prints with unless it overrides them. */
  batch: PrintOptions;
  /** The chosen queue name. */
  printer?: string;
}

/** Where and how a batch is sent. */
export interface SendTarget {
  /** Print server pubkey (hex). */
  server: string;
  /** The signed-in user (hex). */
  user: string;
  client: Pick<PrintClient, 'upload' | 'submit' | 'job'>;
  printer: string;
  caps: PrintCapabilities | null;
  /** Formats the printer takes (`printers_list().formats[printer]`). */
  formats?: string[];
  maxBlobBytes: number;
  /** Uploads the server lets one user hold at once. */
  maxPending: number;
  /** Encrypt and upload a large document to a file host. */
  uploadBlob(doc: StagedDoc, onProgress: (share: number, note: string) => void): Promise<BlobRef>;
  onDone?(item: TrayItem, job: Job): void;
  onFailed?(item: TrayItem, problem: Problem): void;
}

interface SendTask {
  id: string;
  key: string;
  target: SendTarget;
  options: PrintOptions;
}

/** How long a document waits before asking again when the server holds too many uploads. */
export const UPLOAD_LIMIT_WAIT = 20_000;

export interface TrayOptions {
  /** Records each sent job in the local library. */
  library?: Pick<Library, 'record'>;
  /** Called when a document leaves the tray (to free its parsed PDF). */
  release?(id: string): void;
  /** How long to wait after `Upload limit reached`, in milliseconds. */
  limitWait?: number;
}

/** The job's stored settings, or {} when they do not parse. */
function jobOptions(job: Job): PrintOptions {
  try {
    const parsed: unknown = JSON.parse(job.options || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as PrintOptions) : {};
  } catch {
    return {};
  }
}

function sameOptions(a: PrintOptions, b: PrintOptions) {
  const norm = (o: PrintOptions) =>
    JSON.stringify(
      Object.entries(o)
        .filter(([, v]) => v !== undefined)
        .sort(([x], [y]) => x.localeCompare(y)),
    );
  return norm(a) === norm(b);
}

/** Why `item` cannot go to `target` with the `batch` settings, or ''. */
export function itemProblem(
  item: TrayItem,
  batch: PrintOptions,
  target: Pick<SendTarget, 'caps' | 'formats' | 'maxBlobBytes'>,
) {
  const format = docProblem(item.doc, target.formats, target.maxBlobBytes);
  if (format) return format;
  try {
    checkOptions(mergeOptions(batch, item.overrides), target.caps ?? NO_CAPABILITIES);
    return '';
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

export class Tray {
  private state: TrayState = { items: [], batch: {} };
  private listeners = new Set<() => void>();
  private limits = new Map<string, number>();
  /** Documents waiting out `Upload limit reached` before going back in the queue. */
  private waits = new Map<string, ReturnType<typeof setTimeout>>();
  /** The signed-in user the tray belongs to. */
  private user?: string;
  readonly queue: TaskQueue<SendTask>;
  private readonly library?: Pick<Library, 'record'>;
  private readonly release: (id: string) => void;
  private readonly limitWait: number;

  constructor({ library, release = () => {}, limitWait = UPLOAD_LIMIT_WAIT }: TrayOptions = {}) {
    this.library = library;
    this.release = release;
    this.limitWait = limitWait;
    this.queue = new TaskQueue<SendTask>(
      (task) => this.run(task),
      (key) => this.limits.get(key) ?? 1,
      () => this.notify(),
    );
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = () => this.state;

  private set(change: Partial<TrayState>) {
    this.state = { ...this.state, ...change };
    this.notify();
  }

  private notify() {
    for (const l of this.listeners) l();
  }

  private patch(id: string, change: Partial<TrayItem>) {
    this.set({ items: this.state.items.map((it) => (it.doc.id === id ? { ...it, ...change } : it)) });
  }

  /**
   * Hand the tray to the signed-in user (undefined when signed out). Another
   * user starts with an empty tray: staged files, settings and queued sends of
   * the previous account are dropped, so nobody sees or prints them.
   */
  setUser(user: string | undefined) {
    if (user === this.user) return;
    this.user = user;
    for (const it of this.state.items) {
      this.queue.cancel(it.doc.id);
      this.release(it.doc.id);
    }
    for (const timer of this.waits.values()) clearTimeout(timer);
    this.waits.clear();
    if (this.state.items.length || Object.keys(this.state.batch).length || this.state.printer)
      this.set({ items: [], batch: {}, printer: undefined });
  }

  /** Whether a document is queued, sending or waiting for an upload slot. */
  get busy() {
    return this.queue.size > 0 || this.waits.size > 0;
  }

  item(id: string) {
    return this.state.items.find((it) => it.doc.id === id);
  }

  /**
   * Stage documents. A document already waiting in the tray (same bytes) is
   * skipped. Returns the ones added.
   */
  add(docs: StagedDoc[], source: ItemSource = 'file', overrides: PrintOptions = {}): StagedDoc[] {
    const waiting = new Set(this.state.items.filter((it) => it.status !== 'done').map((it) => it.doc.digest));
    const fresh = docs.filter((d) => {
      if (waiting.has(d.digest)) return false;
      waiting.add(d.digest);
      return true;
    });
    let items = [
      ...this.state.items,
      ...fresh.map((doc): TrayItem => ({ doc, source, overrides: { ...overrides }, status: 'staged' })),
    ];
    // Over the limit, drop finished documents first, then the oldest staged ones.
    while (items.length > TRAY_LIMIT) {
      const i = items.findIndex((it) => it.status === 'done');
      const j = i >= 0 ? i : items.findIndex((it) => it.status === 'staged' || it.status === 'failed');
      if (j < 0) break;
      this.release(items[j].doc.id);
      items = items.filter((_, k) => k !== j);
    }
    this.set({ items });
    return fresh;
  }

  /** Remove a document that is not being sent. */
  remove(id: string) {
    const it = this.item(id);
    if (!it || it.status === 'sending') return false;
    if (it.status === 'queued') this.cancel(id);
    this.release(id);
    this.set({ items: this.state.items.filter((x) => x.doc.id !== id) });
    return true;
  }

  /** Drop every sent document from the tray. */
  clearDone() {
    this.drop((it) => it.status === 'done');
  }

  /** Drop everything that is not queued or sending. */
  clear() {
    this.drop((it) => it.status !== 'queued' && it.status !== 'sending');
  }

  private drop(test: (it: TrayItem) => boolean) {
    for (const it of this.state.items) if (test(it)) this.release(it.doc.id);
    this.set({ items: this.state.items.filter((it) => !test(it)) });
  }

  setBatch(batch: PrintOptions) {
    this.set({ batch });
  }

  setPrinter(printer: string | undefined) {
    if (printer !== this.state.printer) this.set({ printer });
  }

  setOverrides(id: string, overrides: PrintOptions) {
    this.patch(id, { overrides });
  }

  /** The settings `id` prints with. */
  options(id: string): PrintOptions {
    const it = this.item(id);
    return it ? mergeOptions(this.state.batch, it.overrides) : this.state.batch;
  }

  /** Why `item` cannot go to `target`, or ''. */
  problemFor(item: TrayItem, target: Pick<SendTarget, 'caps' | 'formats' | 'maxBlobBytes'>) {
    return itemProblem(item, this.state.batch, target);
  }

  /**
   * Queue documents for `target`: every staged or failed one when `ids` is
   * omitted. Documents with a problem are marked failed instead. Returns how
   * many were queued.
   */
  send(target: SendTarget, ids?: string[]) {
    this.limits.set(target.server, Math.max(1, target.maxPending));
    const pick = ids
      ? this.state.items.filter((it) => ids.includes(it.doc.id))
      : this.state.items.filter((it) => it.status === 'staged' || it.status === 'failed');
    let queued = 0;
    for (const it of pick) {
      if (it.status === 'queued' || it.status === 'sending' || it.status === 'done') continue;
      let doc = it.doc;
      if ((it.server && it.server !== target.server) || (it.user && it.user !== target.user)) {
        // Its upload and any unclear submit belong to another server or
        // account: start over under a new id so they never collide.
        this.release(doc.id);
        doc = {
          ...doc,
          id: crypto.randomUUID(),
          uploaded: false,
          blob: it.user === target.user ? doc.blob : undefined,
        };
        this.patch(it.doc.id, { doc, attempt: undefined });
      }
      let options: PrintOptions;
      try {
        const problem = docProblem(doc, target.formats, target.maxBlobBytes);
        if (problem) throw Error(problem);
        options = checkOptions(mergeOptions(this.state.batch, it.overrides), target.caps ?? NO_CAPABILITIES);
      } catch (e) {
        const problem = describeSendProblem(e);
        this.patch(doc.id, { status: 'failed', problem, progress: undefined });
        target.onFailed?.({ ...it, doc }, problem);
        continue;
      }
      this.patch(doc.id, {
        status: 'queued',
        problem: undefined,
        progress: { label: 'Waiting for a free slot', share: null },
        server: target.server,
        user: target.user,
        printer: target.printer,
      });
      this.queue.push({ id: doc.id, key: target.server, target, options });
      queued++;
    }
    return queued;
  }

  /** Take a queued document out of the queue; it stays in the tray. */
  cancel(id: string) {
    const timer = this.waits.get(id);
    if (timer) {
      clearTimeout(timer);
      this.waits.delete(id);
    } else if (!this.queue.cancel(id)) return false;
    this.patch(id, { status: 'staged', progress: undefined });
    return true;
  }

  private async run(task: SendTask) {
    const { target, options } = task;
    const start = this.item(task.id);
    if (!start) return;
    let { id } = task;
    let doc = start.doc;
    const progress = (p: Progress) => this.patch(id, { progress: p });
    this.patch(id, { status: 'sending', progress: { label: 'Starting', share: 0 } });
    const large = isLarge(doc);
    try {
      if (start.attempt) {
        // The last submit may have landed even though no answer came back.
        progress({ label: 'Checking the last attempt', share: null });
        const landed = await this.existing(target, id);
        if (landed) return await this.finish(id, target, doc, landed);
        if (start.attempt.printer !== target.printer || !sameOptions(start.attempt.options, options)) {
          // A late commit of the old attempt would answer `Job conflict` or
          // keep the old settings: send the new settings under a new id.
          const fresh = crypto.randomUUID();
          doc = { ...doc, id: fresh, uploaded: false };
          this.patch(id, { doc, attempt: undefined });
          id = fresh;
        }
      }
      if (!doc.uploaded) {
        const meta = { id: doc.id, digest: doc.digest, size: doc.bytes.length };
        if (large) {
          const blob = doc.blob ?? (await target.uploadBlob(doc, (share, note) => progress({ label: note, share })));
          doc = { ...doc, blob };
          this.patch(id, { doc });
          progress({ label: 'Registering the upload', share: null });
          await target.client.upload(meta, { kind: 'blob', blob });
        } else {
          const chunks = Math.ceil(doc.bytes.length / CHUNK_BYTES);
          progress({ label: 'Uploading', share: 0, detail: `0 of ${chunks} chunks` });
          await target.client.upload(meta, { kind: 'chunks', bytes: doc.bytes }, (share) =>
            progress({
              label: 'Uploading',
              share,
              detail: `${Math.min(chunks, Math.round(share * chunks))} of ${chunks} chunks`,
            }),
          );
        }
        doc = { ...doc, uploaded: true };
        this.patch(id, { doc });
      }
      progress({ label: large ? 'The server is fetching the file' : 'Sending to the printer', share: null });
      this.patch(id, { attempt: { printer: target.printer, options } });
      let job: Job;
      try {
        job = await target.client.submit(doc.id, target.printer, options, large);
      } catch (e) {
        // A plain error from the server means nothing was committed.
        if (answered(e)) this.patch(id, { attempt: undefined });
        throw e;
      }
      await this.finish(id, target, doc, job);
    } catch (e) {
      const problem = describeSendProblem(e);
      if (uploadLost(problem)) doc = { ...doc, uploaded: false };
      if (uploadLimit(problem) && this.item(id)) {
        // Other uploads hold the server's slots; wait for one to free up.
        this.patch(id, {
          doc,
          status: 'queued',
          progress: { label: 'Waiting for the server to free an upload slot', share: null },
        });
        this.waits.set(
          id,
          setTimeout(() => {
            this.waits.delete(id);
            if (this.item(id)?.status === 'queued') this.queue.push({ id, key: target.server, target, options });
          }, this.limitWait),
        );
        return;
      }
      this.patch(id, { doc, status: 'failed', problem, progress: undefined });
      const current = this.item(id);
      if (current) target.onFailed?.(current, problem);
    }
  }

  /** The job the server holds under `id`, or undefined when it has none. */
  private async existing(target: SendTarget, id: string) {
    try {
      return await target.client.job(id);
    } catch (e) {
      if (/Job unavailable/i.test(errorText(e))) return undefined;
      throw e;
    }
  }

  /** Record a job the server confirmed, with the printer and settings it really holds. */
  private async finish(id: string, target: SendTarget, doc: StagedDoc, job: Job) {
    await this.library
      ?.record(
        {
          server: target.server,
          user: target.user,
          job: job.id,
          name: doc.name,
          size: doc.bytes.length,
          format: doc.format.mime,
          printer: job.printer,
          options: jobOptions(job),
          created: Date.now(),
        },
        doc.bytes,
      )
      .catch((e: unknown) => console.warn('Could not remember the job locally', e));
    this.patch(id, {
      status: 'done',
      job,
      printer: job.printer,
      attempt: undefined,
      progress: undefined,
      problem: undefined,
    });
    const current = this.item(id);
    if (current) target.onDone?.(current, job);
  }
}

/** Whether a failed call got a definite answer from the server (not a timeout or a lost connection). */
function answered(e: unknown) {
  return !/timed? ?out|timeout|connect|relay|network|closed|abort/i.test(errorText(e));
}
