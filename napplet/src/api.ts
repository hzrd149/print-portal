import { cvm, fs, identity, outbox, storage } from '@napplet/sdk';
import { parseServerAddress } from '@print-portal/client/address';
import { PrintClient } from '@print-portal/client/client';
import { mib, prepare, type PreparedDoc } from '@print-portal/client/documents';
import { FORMATS } from '@print-portal/client/formats';
import { nappletSigner, nappletTransport } from '@print-portal/client/napplet';
import { READ_LIMIT } from '@/lib/print/documents';
import { runtimeHasDomain, runtimeHasMethod } from './domain-availability.js';
import { parseRecent, type RecentServer } from './recent.js';

/** NAP-FS read size: large enough that a big document is not thousands of round trips. */
const READ_BYTES = 512 * 1024;

/**
 * A print client for `address` through the shell: NAP-CVM carries the tool
 * calls (each first checks that `user` is still the shell's identity). Sign in
 * uses the shell's proposed `cvm.authorize` (CEP-75, napplet/naps#164) when
 * both the SDK and the injected domain have it, else NAP-OUTBOX signs the
 * legacy login proof.
 */
export function connectClient(address: string, user: string) {
  const server = parseServerAddress(address);
  return new PrintClient(
    server,
    nappletTransport({ cvm, identity, user, authorize: runtimeHasMethod('cvm', 'authorize') }, server),
    nappletSigner(outbox, identity, server),
  );
}

/** A prepared document with the name it was picked or written under (shown here only, never sent). */
export type PickedFile = PreparedDoc & { name: string };

/** Sniff and hash `bytes` for printing, keeping their file name for display. */
export async function stageFile(name: string, bytes: Uint8Array): Promise<PickedFile> {
  return { ...(await prepare(bytes)), name };
}

/** The shell's NAP-FS picker failed for a reason other than the user cancelling. */
export class FsPickerUnavailable extends Error {}

/** Pick a document through the shell's NAP-FS file dialog. */
export async function pickDocument() {
  let entries;
  try {
    ({ entries } = await fs.pickFile({
      permissions: ['read'],
      accept: FORMATS.flatMap((f) => [{ mime: f.mime }, ...f.extensions.map((extension) => ({ extension }))]),
    }));
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    if (reason === 'cancelled') throw Error('No file selected');
    // e.g. `unsupported`: the shell injects fs but has no picker.
    throw new FsPickerUnavailable(reason);
  }
  const entry = entries[0];
  if (!entry) throw Error('No file selected');
  const size = checkSize((await fs.stat(entry.path)).size);
  const bytes = new Uint8Array(size);
  let offset = 0;
  while (offset < size) {
    const read = await fs.read(entry.path, { offset, length: Math.min(READ_BYTES, size - offset) });
    const part = Uint8Array.from(atob(read.data), (c) => c.charCodeAt(0));
    if (!part.length || part.length !== read.bytesRead || read.offset !== offset) throw Error('Incomplete file read');
    bytes.set(part, offset);
    offset += part.length;
  }
  return stageFile(entry.name, bytes);
}

/** The `accept` attribute for the plain file input fallback: exactly the formats the portal takes. */
export const ACCEPT = FORMATS.flatMap((f) => [f.mime, ...f.extensions]).join(',');

/** Read a document from a plain `<input type="file">`, for shells without NAP-FS. */
export async function readDocumentFile(file: File) {
  checkSize(file.size);
  return stageFile(file.name, new Uint8Array(await file.arrayBuffer()));
}

/**
 * Files over the print server's limit but under `READ_LIMIT` are still picked,
 * so the Print tab can explain why they cannot be printed; only this ceiling
 * refuses at pick time.
 */
function checkSize(size: number | undefined) {
  if (!size) throw Error('That file is empty');
  if (size > READ_LIMIT) throw Error(`This file is too large to open here; choose one up to ${mib(READ_LIMIT)}`);
  return size;
}

// Recent servers live in optional NAP-STORAGE, one list per shell user. Storage
// failures are ignored: remembering servers must never block printing.
const recentKey = (user: string) => `recent-servers:${user}`;

export async function loadRecent(user: string): Promise<RecentServer[]> {
  if (!runtimeHasDomain('storage')) return [];
  try {
    return parseRecent(await storage.getItem(recentKey(user)));
  } catch {
    return [];
  }
}

export async function saveRecent(user: string, list: RecentServer[]) {
  if (!runtimeHasDomain('storage')) return;
  try {
    await storage.setItem(recentKey(user), JSON.stringify(list));
  } catch {
    // Not fatal.
  }
}
