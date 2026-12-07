// Files shared to the installed app ("Share → Print Portal"). The service
// worker receives the Web Share Target POST, stores the files here and opens
// `/app?share=<id>`; the print page takes them out again. Plain IndexedDB, no
// app imports, because the service worker bundles this file too.
import { mib } from '@print-portal/client/documents';
import { READ_LIMIT } from '@/lib/print/documents';
import { FORMATS } from '@print-portal/client/formats';

export interface SharedFile {
  name: string;
  type: string;
  bytes: ArrayBuffer;
}

export interface Share {
  id: string;
  created: number;
  files: SharedFile[];
  /** Shared text (title, text and URL joined), when the share had any. */
  text?: string;
  /** One sentence per shared file that was left out (too large, or a type that cannot print). */
  skipped?: string[];
}

const DB_NAME = 'print-portal-share';
const STORE = 'shares';
/** Shares nobody opened are dropped after a day. */
const MAX_AGE = 24 * 60 * 60 * 1000;

function open(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function finish(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? Error('Transaction aborted'));
  });
}

/** Store a share and return its id. Old, unopened shares are pruned on the way. */
export async function putShare(
  share: Omit<Share, 'id' | 'created'>,
  factory: IDBFactory = indexedDB,
  now = Date.now(),
): Promise<string> {
  const db = await open(factory);
  const id = crypto.randomUUID();
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  const all = store.getAll();
  all.onsuccess = () => {
    for (const old of all.result as Share[]) if (now - old.created > MAX_AGE) store.delete(old.id);
    store.put({ ...share, id, created: now } satisfies Share);
  };
  await finish(tx);
  db.close();
  return id;
}

/** Read and delete a share; undefined when it is gone (already taken, or pruned). */
export async function takeShare(id: string, factory: IDBFactory = indexedDB): Promise<Share | undefined> {
  const db = await open(factory);
  const tx = db.transaction(STORE, 'readwrite');
  const store = tx.objectStore(STORE);
  let share: Share | undefined;
  const req = store.get(id);
  req.onsuccess = () => {
    share = req.result as Share | undefined;
    if (share) store.delete(id);
  };
  await finish(tx);
  db.close();
  return share;
}

/** Whether a shared file's type or name is one the portal prints; its bytes are sniffed again on staging. */
export function printableEntry(entry: { name: string; type: string }) {
  const name = entry.name.toLowerCase();
  const type = entry.type.toLowerCase();
  return FORMATS.some((f) => f.mime === type || f.extensions.some((ext) => name.endsWith(ext)));
}

/**
 * Turn the Web Share Target form into a share: its files plus any title, text
 * or link. Files that are too large or of a type that cannot print are left
 * out before they are read, and listed in `skipped`.
 */
export async function shareFromForm(form: Pick<FormData, 'get' | 'getAll'>): Promise<Omit<Share, 'id' | 'created'>> {
  const files: SharedFile[] = [];
  const skipped: string[] = [];
  for (const entry of form.getAll('files')) {
    if (typeof entry === 'string' || !entry.size) continue;
    const name = entry.name || 'Shared file';
    if (entry.size > READ_LIMIT) skipped.push(`${name} is larger than ${mib(READ_LIMIT)}`);
    else if (!printableEntry({ name, type: entry.type }))
      skipped.push(`${name}: choose a PDF, image, PostScript or plain text file`);
    else files.push({ name, type: entry.type, bytes: await entry.arrayBuffer() });
  }
  const text = ['title', 'text', 'url']
    .map((k) => form.get(k))
    .filter((v): v is string => typeof v === 'string' && !!v.trim())
    .map((v) => v.trim())
    .filter((v, i, all) => all.indexOf(v) === i)
    .join('\n\n');
  return { files, ...(text ? { text } : {}), ...(skipped.length ? { skipped } : {}) };
}
