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
import { describeSendProblem, uploadLost } from './problems';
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
  printer?: string;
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
  client: Pick<PrintClient, 'upload' | 'submit'>;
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
  readonly queue: TaskQueue<SendTask>;

  constructor(private readonly library?: Pick<Library, 'record'>) {
    this.queue = new TaskQueue<SendTask>(
      (task) => this.run(task),
      (key) => this.limits.get(key) ?? 1,
    );
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = () => this.state;

  private set(change: Partial<TrayState>) {
    this.state = { ...this.state, ...change };
    for (const l of this.listeners) l();
  }

  private patch(id: string, change: Partial<TrayItem>) {
    this.set({ items: this.state.items.map((it) => (it.doc.id === id ? { ...it, ...change } : it)) });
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
      items = items.filter((_, k) => k !== j);
    }
    this.set({ items });
    return fresh;
  }

  /** Remove a document that is not being sent. */
  remove(id: string) {
    const it = this.item(id);
    if (!it || it.status === 'sending') return false;
    if (it.status === 'queued') this.queue.cancel(id);
    this.set({ items: this.state.items.filter((x) => x.doc.id !== id) });
    return true;
  }

  /** Drop every sent document from the tray. */
  clearDone() {
    this.set({ items: this.state.items.filter((it) => it.status !== 'done') });
  }

  /** Drop everything that is not queued or sending. */
  clear() {
    this.set({ items: this.state.items.filter((it) => it.status === 'queued' || it.status === 'sending') });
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
      let options: PrintOptions;
      try {
        const problem = docProblem(it.doc, target.formats, target.maxBlobBytes);
        if (problem) throw Error(problem);
        options = checkOptions(mergeOptions(this.state.batch, it.overrides), target.caps ?? NO_CAPABILITIES);
      } catch (e) {
        const problem = describeSendProblem(e);
        this.patch(it.doc.id, { status: 'failed', problem, progress: undefined });
        target.onFailed?.(it, problem);
        continue;
      }
      this.patch(it.doc.id, {
        status: 'queued',
        problem: undefined,
        progress: { label: 'Waiting for a free slot', share: null },
        server: target.server,
        printer: target.printer,
      });
      this.queue.push({ id: it.doc.id, key: target.server, target, options });
      queued++;
    }
    return queued;
  }

  /** Take a queued document out of the queue; it stays in the tray. */
  cancel(id: string) {
    if (!this.queue.cancel(id)) return false;
    this.patch(id, { status: 'staged', progress: undefined });
    return true;
  }

  private async run({ id, target, options }: SendTask) {
    const start = this.item(id);
    if (!start) return;
    let doc = start.doc;
    const progress = (p: Progress) => this.patch(id, { progress: p });
    this.patch(id, { status: 'sending', progress: { label: 'Starting', share: 0 } });
    const meta = { id: doc.id, digest: doc.digest, size: doc.bytes.length };
    const large = isLarge(doc);
    try {
      if (!doc.uploaded) {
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
      const job = await target.client.submit(doc.id, target.printer, options, large);
      const current = this.item(id);
      await this.library
        ?.record(
          {
            server: target.server,
            user: target.user,
            job: job.id,
            name: doc.name,
            size: doc.bytes.length,
            format: doc.format.mime,
            printer: target.printer,
            options,
            created: Date.now(),
          },
          doc.bytes,
        )
        .catch((e: unknown) => console.warn('Could not remember the job locally', e));
      this.patch(id, { status: 'done', job, progress: undefined, problem: undefined });
      if (current) target.onDone?.({ ...current, status: 'done', job }, job);
    } catch (e) {
      const problem = describeSendProblem(e);
      if (uploadLost(problem)) doc = { ...doc, uploaded: false };
      this.patch(id, { doc, status: 'failed', problem, progress: undefined });
      const current = this.item(id);
      if (current) target.onFailed?.(current, problem);
    }
  }
}
