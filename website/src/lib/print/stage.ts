// Getting documents into the tray: picked, dropped or pasted files, shared
// files and kept files from the local library for a reprint.
import { mib, type StagedDoc } from '@print-portal/client/documents';
import { READ_LIMIT, readDocument } from '@/lib/print/documents';
import { sha256Hex } from '@print-portal/client/blob';
import { formatOf, sniffFormat } from '@print-portal/client/formats';
import type { PrintOptions } from '@print-portal/client/print-options';
import type { JobRecord, Library } from '@/lib/library';

export interface Staged {
  docs: StagedDoc[];
  /** One readable sentence per file that could not be staged. */
  errors: string[];
}

/** Read, sniff and hash each file; files that cannot print are reported, not thrown. */
export async function stageFiles(files: Iterable<File>): Promise<Staged> {
  const docs: StagedDoc[] = [];
  const errors: string[] = [];
  for (const file of files) {
    try {
      docs.push(await readDocument(file));
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  return { docs, errors };
}

/** Stage bytes or text under `name` (a shared file, a note or a kept file). */
export async function stageBytes(name: string, content: Uint8Array | ArrayBuffer | string): Promise<StagedDoc> {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : new Uint8Array(content).slice();
  if (!bytes.length) throw Error(`${name} is empty`);
  if (bytes.length > READ_LIMIT) throw Error(`${name} is larger than ${mib(READ_LIMIT)}`);
  const format = formatOf(sniffFormat(bytes) ?? '');
  if (!format) throw Error(`${name}: choose a PDF, image, PostScript or plain text file`);
  return { id: crypto.randomUUID(), name, bytes, digest: await sha256Hex(bytes), format };
}

/** A pasted image has no useful name; give it one from its type and the time. */
export function pastedName(file: File, now = new Date()) {
  if (file.name && file.name !== 'image.png') return file.name;
  const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
  const stamp = now.toTimeString().slice(0, 8).replace(/:/g, '.');
  return `Pasted image ${stamp}.${ext}`;
}

/** `server:job` from `/app?reprint=`, or null when it does not parse. */
export function parseReprint(value: string | null): { server: string; job: string } | null {
  const match = /^([0-9a-f]{64}):([0-9a-zA-Z-]{1,64})$/.exec(value?.trim() ?? '');
  return match ? { server: match[1], job: match[2] } : null;
}

/** The `/app` search string that reprints a remembered job. */
export const reprintSearch = (server: string, job: string) => `?reprint=${server}:${job}`;

export interface Reprint {
  record: JobRecord;
  doc: StagedDoc;
  options: PrintOptions;
}

/**
 * Load a remembered job for printing again: its kept bytes under a fresh id
 * (a reprint is a new job), its name and its options. Throws a readable error
 * when the job or its file is not on this device, or another account sent it.
 */
export async function loadReprint(
  library: Pick<Library, 'get' | 'file'>,
  server: string,
  job: string,
  user: string | undefined,
) {
  const record = await library.get(server, job);
  if (!record) throw Error("This job isn't remembered on this device");
  if (!user || record.user !== user)
    throw Error('Another account sent this job; sign in as that account to print it again');
  const bytes = record.kept ? await library.file(server, job) : undefined;
  if (!bytes) throw Error(`${record.name} wasn't kept on this device, so it can't be printed again from here`);
  const doc = await stageBytes(record.name, bytes);
  return { record, doc, options: { ...record.options } } satisfies Reprint;
}
