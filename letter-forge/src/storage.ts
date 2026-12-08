// Drafts in NAP-STORAGE. The shell stores string values per napplet, with one
// quota for all of them (Kehto: 512 KiB by default, counting key + value
// bytes) and no per-value limit of its own; other shells may keep values in a
// host web storage area, so large values are still split into chunks.
//
// That quota holds a few pictures at most, so asset bytes are kept off the
// device when the shell can: encrypted (AES-256-GCM) and uploaded through
// NAP-UPLOAD to a Blossom server, read back through NAP-RESOURCE. Storage then
// keeps only the reference. Without those domains, or when an upload fails,
// assets are stored inline as before.
//
// Key layout:
//   drafts               the index: `DraftSummary[]`, newest first
//   draft:<id>           one draft: `{ v, assets: string[], letter }` with `letter.assets` emptied
//   asset:<id>           an asset's metadata: `{ mime, width, height, name?, chunks, remote? }`
//   asset:<id>:<n>       inline assets only: base64 data, chunk n (0-based)
//
// Assets are keyed by their id, which images.ts makes the SHA-256 of the
// bytes, so one picture used by several drafts is stored (and uploaded) once.
// Unreferenced assets are garbage-collected by scanning the draft records (not
// the index, which only serves the list), and only when every record could be
// read. Uploaded blobs are never deleted from the file host: other drafts,
// duplicates or exported letters may still point at them.
import { upgradeLetter } from './envelope.ts';
import { identity, resource, storage, upload } from '@napplet/sdk';
import { decryptDocument, encryptDocument, formatBlossomUri } from '@print-portal/client/blob';
import { nappletUploader } from '@print-portal/client/napplet';
import { runtimeHasDomain } from './domain-availability.ts';
import { canOffloadAssets, fromBase64, sha256Hex, toBase64 } from './images.ts';
import {
  newId,
  parseLetter,
  parseLetterReport,
  pruneAssets,
  usedAssetIds,
  type Asset,
  type AssetRef,
  type Letter,
} from './model.ts';

/** The string key/value store drafts live in: NAP-STORAGE, or a fake in tests. */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

/** Keeps asset bytes off the device. `get` returns the plaintext; the store checks it against the asset id. */
export interface AssetRemote {
  put(bytes: Uint8Array<ArrayBuffer>, mime: string): Promise<AssetRef>;
  get(ref: AssetRef): Promise<Uint8Array<ArrayBuffer>>;
}

/** One row of the drafts list. */
export interface DraftSummary {
  id: string;
  title: string;
  /** Unix ms. */
  updated: number;
  /** A small preview image as a data URL. */
  thumbnail?: string;
}

/** The shell offers no NAP-STORAGE, so drafts cannot be kept. */
export class StorageUnavailableError extends Error {
  override name = 'StorageUnavailableError';
  constructor() {
    super('This shell offers no storage, so drafts cannot be kept');
  }
}

/** The shell refused a write because the napplet's storage is full. */
export class StorageFullError extends Error {
  override name = 'StorageFullError';
  constructor(options?: { cause?: unknown }) {
    super('Storage is full: delete a draft or use smaller pictures', options);
  }
}

const INDEX_KEY = 'drafts';
const DRAFT_PREFIX = 'draft:';
const ASSET_PREFIX = 'asset:';
const RECORD_VERSION = 1;
/** Characters per stored chunk; well under any per-value limit a shell is likely to set. */
export const CHUNK_CHARS = 64 * 1024;
/** Thumbnails larger than this are not kept in the index, which every list loads. */
export const MAX_THUMBNAIL_CHARS = 16 * 1024;
/** Ids become part of storage keys, so only plain ones are accepted. */
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const HEX = /^[0-9a-f]+$/;

interface DraftRecord {
  v: typeof RECORD_VERSION;
  assets: string[];
  letter: Letter;
}

interface AssetMeta {
  mime: string;
  width: number;
  height: number;
  name?: string;
  /** Inline chunks; 0 when the bytes are remote. */
  chunks: number;
  remote?: AssetRef;
}

export interface LoadOptions {
  /** Hears the ids of assets that could not be read (fetch failed, damaged, or not the expected bytes). */
  onMissing?: (ids: string[]) => void;
  /** Hears how many invalid elements or assets were left out of the letter. */
  onDropped?: (count: number) => void;
}

export interface SaveOptions {
  /**
   * Write at once (the page is being hidden): do not wait for uploads, so
   * assets not uploaded yet are stored inline this time; the next normal
   * save moves them off the device.
   */
  quick?: boolean;
}

export interface DraftStore {
  listDrafts(): Promise<DraftSummary[]>;
  /**
   * Missing assets are left out of `assets` (renderers show a placeholder) and
   * reported to `onMissing`; they stay stored while elements still use them.
   */
  loadDraft(id: string, options?: LoadOptions): Promise<Letter>;
  /** Uploads assets not yet kept anywhere (when it can, unless `quick`), then saves. */
  saveDraft(letter: Letter, thumbnail?: string, options?: SaveOptions): Promise<void>;
  deleteDraft(id: string): Promise<void>;
  duplicateDraft(id: string): Promise<Letter>;
  /**
   * Upload an asset now (say, as soon as a picture is added), so the next
   * save need not wait for it. Returns the asset with `remote` set, or as
   * given when it cannot be uploaded (it is then stored inline).
   */
  offloadAsset(asset: Asset): Promise<Asset>;
}

export interface DraftStoreOptions {
  /** Characters per asset chunk; tests make it small. */
  chunkChars?: number;
  now?: () => number;
  /** Where asset bytes go; a function is asked on each use, since domains are per load. Null keeps them inline. */
  remote?: AssetRemote | null | (() => AssetRemote | null);
}

/** Drafts kept in `kv`. Writes run one at a time, so autosave and delete never interleave. */
export function createDraftStore(kv: KeyValueStore, options: DraftStoreOptions = {}): DraftStore {
  const chunkChars = options.chunkChars ?? CHUNK_CHARS;
  const now = options.now ?? Date.now;
  const remoteOption = options.remote ?? null;
  const remote = () => (typeof remoteOption === 'function' ? remoteOption() : remoteOption);
  /** Session caches: decoded bytes per asset id, references from uploads, uploads in flight. */
  const dataCache = new Map<string, string>();
  const refs = new Map<string, AssetRef>();
  const uploading = new Map<string, Promise<AssetRef | null>>();
  /** Assets whose upload failed this session; retrying on every autosave would stall saving. */
  const failed = new Set<string>();

  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };
  const set = async (key: string, value: string) => {
    try {
      await kv.setItem(key, value);
    } catch (e) {
      throw isQuotaError(e) ? new StorageFullError({ cause: e }) : e;
    }
  };

  /** Upload one asset's bytes once per session; null when there is no remote or it failed. */
  function offload(asset: Asset): Promise<AssetRef | null> {
    const known = asset.remote ?? refs.get(asset.id);
    if (known) return Promise.resolve(known);
    const r = remote();
    if (!r || failed.has(asset.id)) return Promise.resolve(null);
    let pending = uploading.get(asset.id);
    if (!pending) {
      pending = r
        .put(fromBase64(asset.data), asset.mime)
        .then((ref) => {
          refs.set(asset.id, ref);
          dataCache.set(asset.id, asset.data);
          return ref;
        })
        .catch(() => {
          failed.add(asset.id);
          return null;
        })
        .finally(() => uploading.delete(asset.id));
      uploading.set(asset.id, pending);
    }
    return pending;
  }

  /**
   * Upload the assets a save would otherwise store inline: ones not stored
   * yet, and inline ones (moving them off the device frees storage). Runs
   * outside the write queue, so a slow upload does not hold up other reads.
   */
  async function offloadNew(assets: Asset[]) {
    if (!remote()) return;
    const todo: Asset[] = [];
    for (const asset of assets) {
      if (asset.remote || refs.has(asset.id) || failed.has(asset.id)) continue;
      if (!SAFE_ID.test(asset.id)) continue;
      if (metaOf(await kv.getItem(ASSET_PREFIX + asset.id))?.remote) continue;
      todo.push(asset);
    }
    await Promise.all(todo.map(offload));
  }

  async function readIndex(): Promise<DraftSummary[] | null> {
    const raw = await kv.getItem(INDEX_KEY);
    if (raw === null) return null;
    try {
      const value: unknown = JSON.parse(raw);
      return Array.isArray(value) ? value.flatMap(summaryOf) : null;
    } catch {
      return null;
    }
  }

  /** The index, rebuilt from the draft records when it is missing or unreadable. */
  async function index(): Promise<DraftSummary[]> {
    const list = await readIndex();
    if (list) return sortSummaries(list);
    const rebuilt: DraftSummary[] = [];
    for (const key of await kv.keys()) {
      if (!key.startsWith(DRAFT_PREFIX)) continue;
      const record = recordOf(await kv.getItem(key));
      if (record) rebuilt.push({ id: record.letter.id, title: record.letter.title, updated: record.letter.updated });
    }
    return sortSummaries(rebuilt);
  }

  async function readRecord(id: string): Promise<DraftRecord> {
    const raw = await kv.getItem(DRAFT_PREFIX + id);
    if (raw === null) throw Error('That draft no longer exists');
    const record = recordOf(raw);
    if (!record) throw Error('That draft is damaged and cannot be opened');
    return record;
  }

  /** An asset's base64 bytes: inline chunks, the session cache, or the remote (checked against the id). */
  async function readData(id: string, meta: AssetMeta): Promise<string | null> {
    const cached = dataCache.get(id);
    if (cached !== undefined) return cached;
    if (meta.remote) {
      const r = remote();
      if (!r) return null;
      try {
        const bytes = await r.get(meta.remote);
        // The id is the SHA-256 of the bytes: anything else is the wrong file or a tampered one.
        if ((await sha256Hex(bytes)) !== id) return null;
        const data = toBase64(bytes);
        dataCache.set(id, data);
        return data;
      } catch {
        return null;
      }
    }
    let data = '';
    for (let n = 0; n < meta.chunks; n++) {
      const part = await kv.getItem(`${ASSET_PREFIX}${id}:${n}`);
      if (part === null) return null;
      data += part;
    }
    return data;
  }

  async function readAsset(id: string): Promise<Asset | null> {
    const meta = metaOf(await kv.getItem(ASSET_PREFIX + id));
    if (!meta) return null;
    const data = await readData(id, meta);
    if (data === null) return null;
    const asset: Asset = { id, mime: meta.mime, data, width: meta.width, height: meta.height };
    if (meta.name) asset.name = meta.name;
    if (meta.remote) asset.remote = meta.remote;
    return asset;
  }

  /**
   * Store an asset's metadata, and its chunks when it has no reference.
   * Already stored assets are skipped, except that an inline one gains its
   * reference (and drops its chunks) once uploaded. `onWrite` hears before
   * the first write of a new asset, so a failed save can remove it again.
   */
  async function writeAsset(asset: Asset, onWrite: () => void): Promise<void> {
    const ref = asset.remote ?? refs.get(asset.id);
    const stored = metaOf(await kv.getItem(ASSET_PREFIX + asset.id));
    if (stored?.remote || (stored && !ref)) return;
    const meta: AssetMeta = { mime: asset.mime, width: asset.width, height: asset.height, chunks: 0 };
    if (asset.name) meta.name = asset.name;
    if (ref) {
      meta.remote = ref;
      if (!stored) onWrite();
      await set(ASSET_PREFIX + asset.id, JSON.stringify(meta));
      if (stored) for (let n = 0; n < stored.chunks; n++) await kv.removeItem(`${ASSET_PREFIX}${asset.id}:${n}`);
      return;
    }
    onWrite();
    meta.chunks = Math.max(1, Math.ceil(asset.data.length / chunkChars));
    for (let n = 0; n < meta.chunks; n++)
      await set(`${ASSET_PREFIX}${asset.id}:${n}`, asset.data.slice(n * chunkChars, (n + 1) * chunkChars));
    // The metadata goes last: an asset without it counts as absent, so a write cut short leaves no half asset.
    await set(ASSET_PREFIX + asset.id, JSON.stringify(meta));
  }

  async function removeAssetKeys(ids: Set<string>, keys?: string[]) {
    for (const key of keys ?? (await kv.keys())) {
      const id = assetIdOfKey(key);
      if (id !== null && ids.has(id)) await kv.removeItem(key);
    }
  }

  /**
   * Remove every asset key no draft refers to (orphaned chunks included).
   * Skipped when a draft record cannot be read: its assets are unknown, and
   * deleting them could break a draft that is only partly damaged.
   */
  async function collectGarbage() {
    const keys = await kv.keys();
    const used = new Set<string>();
    for (const key of keys) {
      if (!key.startsWith(DRAFT_PREFIX)) continue;
      const record = recordOf(await kv.getItem(key));
      if (!record) return;
      for (const id of record.assets) used.add(id);
    }
    const unused = new Set<string>();
    for (const key of keys) {
      const id = assetIdOfKey(key);
      if (id !== null && !used.has(id)) unused.add(id);
    }
    if (unused.size) await removeAssetKeys(unused, keys);
  }

  async function writeIndex(list: DraftSummary[]) {
    await set(INDEX_KEY, JSON.stringify(sortSummaries(list)));
  }

  async function save(letter: Letter, thumbnail?: string) {
    checkId(letter.id, 'draft');
    const pruned = pruneAssets(letter);
    const assets = Object.values(pruned.assets);
    for (const asset of assets) checkId(asset.id, 'asset');
    const previous = recordOf(await kv.getItem(DRAFT_PREFIX + letter.id));
    // An asset an element still uses but whose bytes did not load (offline, a
    // fetch failed, no NAP-RESOURCE this time) is absent from `letter.assets`.
    // Its stored metadata is the only copy of its reference, so the record
    // keeps naming it and garbage collection leaves it alone.
    const unloaded: string[] = [];
    for (const id of usedAssetIds(pruned)) {
      if (pruned.assets[id] || !SAFE_ID.test(id)) continue;
      if (metaOf(await kv.getItem(ASSET_PREFIX + id))) unloaded.push(id);
    }
    const written: string[] = [];
    try {
      for (const asset of assets) await writeAsset(asset, () => written.push(asset.id));
      const record: DraftRecord = {
        v: RECORD_VERSION,
        assets: [...assets.map((a) => a.id), ...unloaded],
        letter: { ...pruned, assets: {} },
      };
      await set(DRAFT_PREFIX + letter.id, JSON.stringify(record));
    } catch (e) {
      // Free what this save added, so a full store is not made fuller by a failed save.
      await removeAssetKeys(new Set(written)).catch(() => undefined);
      throw e;
    }
    const list = (await index()).filter((row) => row.id !== letter.id);
    const row: DraftSummary = { id: letter.id, title: letter.title, updated: letter.updated };
    if (thumbnail && thumbnail.length <= MAX_THUMBNAIL_CHARS) row.thumbnail = thumbnail;
    else if (thumbnail === undefined) {
      // Keep the last thumbnail when this save brings none (autosave between renders).
      const old = (await readIndex())?.find((r) => r.id === letter.id)?.thumbnail;
      if (old) row.thumbnail = old;
    }
    await writeIndex([row, ...list]);
    const kept = new Set([...assets.map((a) => a.id), ...unloaded]);
    if (previous?.assets.some((id) => !kept.has(id))) await collectGarbage();
  }

  async function load(id: string, options: LoadOptions = {}): Promise<Letter> {
    checkId(id, 'draft');
    const record = await readRecord(id);
    // Remote assets are fetched side by side; a missing one leaves its element
    // without a picture rather than losing the whole draft.
    const found = await Promise.all(record.assets.map((assetId) => readAsset(assetId)));
    const assets: Record<string, Asset> = {};
    const missing: string[] = [];
    record.assets.forEach((assetId, i) => {
      const asset = found[i];
      if (asset) assets[assetId] = asset;
      else missing.push(assetId);
    });
    const { letter, dropped, droppedAssets } = parseLetterReport({ ...record.letter, assets });
    // An asset that loaded but is invalid is left out by the parser: it is missing too.
    missing.push(...droppedAssets);
    if (missing.length) options.onMissing?.(missing);
    if (dropped) options.onDropped?.(dropped);
    return upgradeLetter(letter);
  }

  return {
    listDrafts: () => serial(index),
    loadDraft: (id, opts) => serial(() => load(id, opts)),
    async saveDraft(letter, thumbnail, opts) {
      if (!opts?.quick) await offloadNew(Object.values(pruneAssets(letter).assets));
      return serial(() => save(letter, thumbnail));
    },
    deleteDraft: (id) =>
      serial(async () => {
        checkId(id, 'draft');
        await kv.removeItem(DRAFT_PREFIX + id);
        await writeIndex((await index()).filter((row) => row.id !== id));
        await collectGarbage();
      }),
    duplicateDraft: (id) =>
      serial(async () => {
        const original = await load(id);
        const time = now();
        const copy: Letter = {
          ...original,
          id: newId(),
          title: `${original.title} (copy)`,
          created: time,
          updated: time,
        };
        const thumbnail = (await readIndex())?.find((r) => r.id === id)?.thumbnail;
        await save(copy, thumbnail);
        return copy;
      }),
    async offloadAsset(asset) {
      const ref = await offload(asset);
      return ref ? { ...asset, remote: ref } : asset;
    },
  };
}

function checkId(id: string, what: string) {
  if (!SAFE_ID.test(id)) throw Error(`That ${what} has an id that cannot be stored`);
}

function sortSummaries(list: DraftSummary[]): DraftSummary[] {
  return [...list].sort((a, b) => b.updated - a.updated);
}

/** The asset id of an `asset:<id>` or `asset:<id>:<n>` key, else null. */
function assetIdOfKey(key: string): string | null {
  if (!key.startsWith(ASSET_PREFIX)) return null;
  return key.slice(ASSET_PREFIX.length).split(':')[0] || null;
}

/** A stored index row, or nothing when it is damaged. */
function summaryOf(value: unknown): DraftSummary[] {
  if (!value || typeof value !== 'object') return [];
  const { id, title, updated, thumbnail } = value as Record<string, unknown>;
  if (typeof id !== 'string' || !SAFE_ID.test(id) || typeof title !== 'string') return [];
  if (typeof updated !== 'number' || !Number.isFinite(updated)) return [];
  const row: DraftSummary = { id, title, updated };
  if (typeof thumbnail === 'string' && thumbnail.startsWith('data:image/')) row.thumbnail = thumbnail;
  return [row];
}

function recordOf(raw: string | null): DraftRecord | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as DraftRecord;
    if (value?.v !== RECORD_VERSION || !Array.isArray(value.assets)) return null;
    if (!value.assets.every((id) => typeof id === 'string' && SAFE_ID.test(id))) return null;
    // parseLetter checks the shape; assets are added back when loading.
    parseLetter({ ...value.letter, assets: {} });
    return value;
  } catch {
    return null;
  }
}

/** A stored reference, or undefined when it is absent or damaged. */
function refOf(value: unknown): AssetRef | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { uri, key, nonce } = value as Record<string, unknown>;
  if (typeof uri !== 'string' || !uri.startsWith('blossom:')) return undefined;
  if (typeof key !== 'string' || !HEX.test(key) || typeof nonce !== 'string' || !HEX.test(nonce)) return undefined;
  return { uri, key, nonce };
}

function metaOf(raw: string | null): AssetMeta | null {
  if (raw === null) return null;
  try {
    const m = JSON.parse(raw) as AssetMeta;
    if (typeof m?.mime !== 'string' || typeof m.width !== 'number' || typeof m.height !== 'number') return null;
    const remote = refOf(m.remote);
    if (remote) return { ...m, chunks: 0, remote };
    if (!Number.isInteger(m.chunks) || m.chunks < 1) return null;
    return { mime: m.mime, width: m.width, height: m.height, chunks: m.chunks, ...(m.name ? { name: m.name } : {}) };
  } catch {
    return null;
  }
}

function isQuotaError(e: unknown): boolean {
  return /quota|storage limit|too large|full/i.test(e instanceof Error ? e.message : String(e));
}

/** Whether the shell offers NAP-STORAGE in this load. */
export function storageAvailable(): boolean {
  return typeof window !== 'undefined' && runtimeHasDomain('storage');
}

/** NAP-STORAGE through `@napplet/sdk`; every call fails with `StorageUnavailableError` when the shell lacks it. */
export const sdkStore: KeyValueStore = {
  getItem: (key) => guard(() => storage.getItem(key)),
  setItem: (key, value) => guard(() => storage.setItem(key, value)),
  removeItem: (key) => guard(() => storage.removeItem(key)),
  keys: () => guard(() => storage.keys()),
};

function guard<T>(call: () => Promise<T>): Promise<T> {
  return storageAvailable() ? call() : Promise.reject(new StorageUnavailableError());
}

/** A file host for ciphertext: `upload` returns a BUD-10 `blossom:` URI, `read` the bytes behind one. */
export interface BlobHost {
  upload(ciphertext: Uint8Array<ArrayBuffer>, sha256: string): Promise<string>;
  read(uri: string): Promise<Uint8Array<ArrayBuffer>>;
}

/** An `AssetRemote` that encrypts each asset with a fresh key, so the file host only ever sees ciphertext. */
export function encryptedRemote(host: BlobHost): AssetRemote {
  return {
    async put(bytes) {
      const sealed = await encryptDocument(bytes);
      const uri = await host.upload(sealed.ciphertext, sealed.sha256);
      return { uri, key: sealed.key, nonce: sealed.iv };
    },
    async get(ref) {
      return decryptDocument(await host.read(ref.uri), ref.key, ref.nonce);
    },
  };
}

/**
 * NAP-UPLOAD to store, NAP-RESOURCE to read back (`resource.bytes` resolves
 * `blossom:` URIs, with the `xs` server hints and the `as` author's BUD-03
 * list). Only Blossom hosts work: a NIP-96 upload has no content address the
 * reference could name, so it fails and the asset stays inline.
 */
export const sdkBlobHost: BlobHost = {
  async upload(ciphertext, sha256) {
    const found = await nappletUploader(upload).upload(ciphertext, sha256);
    const given = found.urls.find((u) => u.startsWith('blossom:'));
    if (given) return given;
    const https = found.urls.filter((u) => u.startsWith('https://'));
    if (!found.blossom || !https.length) throw Error('The file host is not a Blossom server');
    let author: string | undefined;
    if (runtimeHasDomain('identity')) author = await identity.getPublicKey().catch(() => undefined);
    return formatBlossomUri({
      sha256,
      extension: '',
      servers: [...new Set(https.map((u) => new URL(u).origin))],
      authors: author ? [author] : [],
      size: ciphertext.length,
    });
  },
  async read(uri) {
    return new Uint8Array(await (await resource.bytes(uri)).arrayBuffer());
  },
};

/** The shell's asset remote, or null when it lacks NAP-UPLOAD or NAP-RESOURCE. */
export function sdkRemote(): AssetRemote | null {
  return canOffloadAssets() ? sdkRemoteInstance : null;
}
const sdkRemoteInstance = encryptedRemote(sdkBlobHost);

/** An in-memory store, for tests and previews. */
export function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => void data.set(key, value),
    removeItem: async (key) => void data.delete(key),
    keys: async () => [...data.keys()],
  };
}

let defaultStore: DraftStore | undefined;
const drafts = () => (defaultStore ??= createDraftStore(sdkStore, { remote: sdkRemote }));

export const listDrafts = (): Promise<DraftSummary[]> => drafts().listDrafts();
export const loadDraft = (id: string, options?: LoadOptions): Promise<Letter> => drafts().loadDraft(id, options);
export const saveDraft = (letter: Letter, thumbnail?: string, options?: SaveOptions): Promise<void> =>
  drafts().saveDraft(letter, thumbnail, options);
export const deleteDraft = (id: string): Promise<void> => drafts().deleteDraft(id);
export const duplicateDraft = (id: string): Promise<Letter> => drafts().duplicateDraft(id);
export const offloadAsset = (asset: Asset): Promise<Asset> => drafts().offloadAsset(asset);

/** What an autosaver is doing, for a small indicator. `pending` means changes wait for the debounce. */
export type SaveStatus = 'pending' | 'saving' | 'saved' | 'error';

export interface Autosaver {
  /** Save `letter` once edits pause for the delay; a later call replaces it. */
  schedule(letter: Letter): void;
  /**
   * Save any waiting letter now; resolves once it (and any save in flight) is
   * done, and rejects with the save's error when the latest edits could not
   * be stored (they stay waiting, so a later flush retries).
   */
  flush(): Promise<void>;
  /** Save what is waiting (never rejects), and stop listening for the page being hidden. */
  dispose(): Promise<void>;
}

/** How the autosaver asks for a save: `quick` when the page is being hidden and the write must not wait. */
export type AutosaveFn = (letter: Letter, options: { quick: boolean }) => Promise<void>;

/**
 * Debounced saving. Only the newest letter is saved; debounced saves never
 * overlap. A failed save keeps the letter waiting, so the next edit or flush
 * retries. The page being hidden or unloaded saves the newest letter at once
 * with `quick` (no thumbnail, no waiting for uploads), so a closed frame keeps
 * the last edit; the letter stays waiting, so its normal save (thumbnail,
 * uploads) still follows if the page lives on. Saving runs in the background
 * (uploads included), so it never blocks typing.
 */
export function autosaver(
  save: AutosaveFn,
  delayMs = 800,
  onStatus?: (status: SaveStatus, error?: unknown) => void,
): Autosaver {
  let waiting: Letter | null = null;
  let inFlight: Letter | null = null;
  let quickSaved: Letter | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<unknown> = Promise.resolve();

  /** Queue a save of the waiting letter; resolves to its error, or undefined when nothing is left unsaved. */
  const run = (): Promise<{ error: unknown } | undefined> => {
    clearTimeout(timer);
    timer = undefined;
    const task = running.then(async () => {
      const letter = waiting;
      if (!letter) return undefined;
      waiting = null;
      inFlight = letter;
      onStatus?.('saving');
      try {
        await save(letter, { quick: false });
        // A newer edit may have arrived during the save; it has its own timer.
        if (!waiting) onStatus?.('saved');
        return undefined;
      } catch (error) {
        waiting ??= letter;
        onStatus?.('error', error);
        return { error };
      } finally {
        inFlight = null;
      }
    });
    running = task;
    return task;
  };

  /** The page is going away: write the newest letter now, without waiting for anything. */
  const saveNow = () => {
    const letter = waiting ?? inFlight;
    if (!letter || letter === quickSaved) return;
    quickSaved = letter;
    save(letter, { quick: true }).catch((error) => {
      if (quickSaved === letter) quickSaved = null;
      onStatus?.('error', error);
    });
  };
  const onHide = () => {
    if (document.visibilityState === 'hidden') saveNow();
  };
  const listening = typeof window !== 'undefined' && typeof document !== 'undefined';
  if (listening) {
    window.addEventListener('pagehide', saveNow);
    document.addEventListener('visibilitychange', onHide);
  }

  return {
    schedule(letter) {
      waiting = letter;
      onStatus?.('pending');
      clearTimeout(timer);
      timer = setTimeout(() => void run(), delayMs);
    },
    async flush() {
      const failed = await run();
      if (failed) throw failed.error;
    },
    async dispose() {
      if (listening) {
        window.removeEventListener('pagehide', saveNow);
        document.removeEventListener('visibilitychange', onHide);
      }
      await run();
    },
  };
}
