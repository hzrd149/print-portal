// The local job library: what this browser remembers about the jobs it sent.
// Filenames never reach the print server, so the name, size and format of each
// job live here, keyed by server and job id. When the user opts in, the
// document bytes are kept too so a job can be printed again; kept files are
// capped in total size and dropped oldest first. Option presets live here as
// well. Everything is per browser and can be forgotten from Settings.
import type { PrintOptions } from '../../../napplet/src/print-options.js';

/** What this browser knows about one submitted job. */
export interface JobRecord {
  /** Print server pubkey (hex). */
  server: string;
  /** The signed-in user's pubkey (hex) who sent it. */
  user: string;
  /** The job id (the client UUID used for `uploads_begin` and `jobs_submit`). */
  job: string;
  /** The original filename, or a label like "Pasted image" or "Note". */
  name: string;
  size: number;
  /** Sniffed MIME type (`napplet/src/formats.ts`). */
  format: string;
  printer: string;
  options: PrintOptions;
  /** Unix milliseconds when it was submitted. */
  created: number;
  /** True while the document bytes are kept for reprinting. */
  kept: boolean;
}

/** A named set of print options, such as "Duplex black and white". */
export interface Preset {
  id: string;
  name: string;
  options: PrintOptions;
  created: number;
}

export interface LibrarySettings {
  /** Keep document bytes so jobs can be printed again. Off by default. */
  keepFiles: boolean;
  /** Total bytes of kept files; the oldest are dropped past it. */
  maxBytes: number;
}

export const DEFAULT_LIBRARY_SETTINGS: LibrarySettings = { keepFiles: false, maxBytes: 200 * 1024 * 1024 };

const DB_NAME = 'print-portal-web';
const DB_VERSION = 1;
const SETTINGS_KEY = 'print-portal-web:library';

type Store = 'jobs' | 'files' | 'presets';
const key = (server: string, job: string) => `${server}:${job}`;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? Error('Transaction aborted'));
  });
}

export class Library {
  private db?: Promise<IDBDatabase>;
  private listeners = new Set<() => void>();
  private version = 0;

  constructor(
    private readonly factory: IDBFactory = globalThis.indexedDB,
    private readonly storage: Storage = globalThis.localStorage,
  ) {}

  private open() {
    return (this.db ??= new Promise((resolve, reject) => {
      const req = this.factory.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        const jobs = db.createObjectStore('jobs', { keyPath: 'id' });
        jobs.createIndex('created', 'created');
        db.createObjectStore('files');
        db.createObjectStore('presets', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  }

  private async tx(stores: Store[], mode: IDBTransactionMode) {
    return (await this.open()).transaction(stores, mode);
  }

  /** Subscribe to changes (for `useSyncExternalStore`); returns the unsubscribe function. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** A number that changes on every write, for `useSyncExternalStore` snapshots. */
  getVersion = () => this.version;

  private changed() {
    this.version++;
    for (const l of this.listeners) l();
  }

  settings(): LibrarySettings {
    try {
      return { ...DEFAULT_LIBRARY_SETTINGS, ...JSON.parse(this.storage.getItem(SETTINGS_KEY) ?? '{}') };
    } catch {
      return DEFAULT_LIBRARY_SETTINGS;
    }
  }

  async setSettings(change: Partial<LibrarySettings>) {
    const next = { ...this.settings(), ...change };
    this.storage.setItem(SETTINGS_KEY, JSON.stringify(next));
    if (!next.keepFiles) await this.forgetFiles();
    else await this.trim(next.maxBytes);
    this.changed();
  }

  /** Remember a submitted job; keeps `bytes` when the user opted in. */
  async record(rec: Omit<JobRecord, 'kept'>, bytes?: Uint8Array) {
    const { keepFiles, maxBytes } = this.settings();
    const keep = Boolean(bytes && keepFiles && bytes.length <= maxBytes);
    const tx = await this.tx(['jobs', 'files'], 'readwrite');
    const id = key(rec.server, rec.job);
    tx.objectStore('jobs').put({ ...rec, kept: keep, id });
    if (keep) tx.objectStore('files').put(bytes, id);
    await done(tx);
    if (keep) await this.trim(maxBytes);
    this.changed();
  }

  async get(server: string, job: string): Promise<JobRecord | undefined> {
    const tx = await this.tx(['jobs'], 'readonly');
    return strip(await request(tx.objectStore('jobs').get(key(server, job))));
  }

  /** Every remembered job, newest first; optionally only one user's. */
  async list(user?: string): Promise<JobRecord[]> {
    const tx = await this.tx(['jobs'], 'readonly');
    const all = (await request(tx.objectStore('jobs').getAll())) as (JobRecord & { id: string })[];
    return all
      .filter((r) => !user || r.user === user)
      .sort((a, b) => b.created - a.created)
      .map((r) => strip(r)!);
  }

  /** The kept document bytes, if any. */
  async file(server: string, job: string): Promise<Uint8Array | undefined> {
    const tx = await this.tx(['files'], 'readonly');
    return (await request(tx.objectStore('files').get(key(server, job)))) as Uint8Array | undefined;
  }

  /** Bytes used by kept files. */
  async usage(): Promise<{ jobs: number; files: number; bytes: number }> {
    const records = await this.list();
    const kept = records.filter((r) => r.kept);
    return { jobs: records.length, files: kept.length, bytes: kept.reduce((n, r) => n + r.size, 0) };
  }

  /** Drop kept files, oldest first, until they fit in `maxBytes`. */
  private async trim(maxBytes: number) {
    const kept = (await this.list()).filter((r) => r.kept);
    let total = kept.reduce((n, r) => n + r.size, 0);
    const drop: JobRecord[] = [];
    for (const r of kept.reverse()) {
      if (total <= maxBytes) break;
      drop.push(r);
      total -= r.size;
    }
    if (!drop.length) return;
    const tx = await this.tx(['jobs', 'files'], 'readwrite');
    for (const r of drop) {
      const id = key(r.server, r.job);
      tx.objectStore('files').delete(id);
      tx.objectStore('jobs').put({ ...r, kept: false, id });
    }
    await done(tx);
  }

  /** Forget one job (its name and any kept file). */
  async forget(server: string, job: string) {
    const tx = await this.tx(['jobs', 'files'], 'readwrite');
    tx.objectStore('jobs').delete(key(server, job));
    tx.objectStore('files').delete(key(server, job));
    await done(tx);
    this.changed();
  }

  /** Drop every kept file but keep the job names. */
  async forgetFiles() {
    const records = await this.list();
    const tx = await this.tx(['jobs', 'files'], 'readwrite');
    tx.objectStore('files').clear();
    for (const r of records) if (r.kept) tx.objectStore('jobs').put({ ...r, kept: false, id: key(r.server, r.job) });
    await done(tx);
    this.changed();
  }

  /** Forget every job and kept file (presets stay). */
  async forgetAll() {
    const tx = await this.tx(['jobs', 'files'], 'readwrite');
    tx.objectStore('jobs').clear();
    tx.objectStore('files').clear();
    await done(tx);
    this.changed();
  }

  async presets(): Promise<Preset[]> {
    const tx = await this.tx(['presets'], 'readonly');
    const all = (await request(tx.objectStore('presets').getAll())) as Preset[];
    return all.sort((a, b) => a.name.localeCompare(b.name));
  }

  async savePreset(preset: Preset) {
    const tx = await this.tx(['presets'], 'readwrite');
    tx.objectStore('presets').put(preset);
    await done(tx);
    this.changed();
  }

  async deletePreset(id: string) {
    const tx = await this.tx(['presets'], 'readwrite');
    tx.objectStore('presets').delete(id);
    await done(tx);
    this.changed();
  }
}

function strip(r: (JobRecord & { id?: string }) | undefined): JobRecord | undefined {
  if (!r) return undefined;
  const { id: _id, ...rest } = r;
  return rest;
}

/** The app's library. Tests construct their own with fake-indexeddb. */
export const library = new Library();
