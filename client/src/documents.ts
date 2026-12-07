// Documents staged for printing: read from a file input or a drop, sniffed by
// their bytes and hashed. Previews are each client's own business.
import { formatOf, sniffFormat, type Format } from '../../napplet/src/formats.js';
import { MAX_BYTES } from '../../napplet/src/protocol.js';
import type { BlobRef } from '../../napplet/src/blob.js';

/** The most a document may be before it is refused at pick time. */
export const READ_LIMIT = 256 * 1024 * 1024;
export const MAX_STAGED = 12;

/** Extensions a folder scan keeps; everything else in the folder is skipped. */
export const EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.gif', '.tif', '.tiff', '.ps', '.txt'];
export const printableName = (name: string) =>
  EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext)) && !name.startsWith('.');

/**
 * Whether the browser can pick a whole folder. Desktop browsers (including the
 * PC browser behind SteamVR) can; Android-based ones, which covers Meta Quest
 * Browser and phones, offer only multi-select in their system picker.
 */
export const folderPickSupported = () =>
  'webkitdirectory' in HTMLInputElement.prototype && !/Android|OculusBrowser|Quest|Mobile/i.test(navigator.userAgent);

export const ACCEPT =
  '.pdf,.jpg,.jpeg,.png,.gif,.tif,.tiff,.ps,.txt,application/pdf,image/*,application/postscript,text/plain';

export interface StagedDoc {
  id: string;
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
  digest: string;
  format: Format;
  /** Set once the ciphertext is on a file host, so a retry does not upload it again. */
  blob?: BlobRef;
  /** Set once the server holds the document, so a retry goes straight to submit. */
  uploaded?: boolean;
}

export const mib = (bytes: number) => `${Math.floor((bytes / 1048576) * 10) / 10} MiB`;
export const isLarge = (doc: { bytes: Uint8Array }) => doc.bytes.length > MAX_BYTES;

export async function readDocument(file: File): Promise<StagedDoc> {
  if (!file.size) throw Error(`${file.name} is empty`);
  if (file.size > READ_LIMIT) throw Error(`${file.name} is larger than ${mib(READ_LIMIT)}`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = formatOf(sniffFormat(bytes) ?? '');
  if (!format) throw Error(`${file.name}: choose a PDF, image, PostScript or plain text file`);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const digest = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  return { id: crypto.randomUUID(), name: file.name, bytes, digest, format };
}

/** Why `doc` cannot go to `printer`, or '' when it can. */
export function docProblem(doc: StagedDoc, formats: string[] | undefined, maxBlob: number) {
  if (formats && !formats.includes(doc.format.mime)) return `${doc.format.label} is not supported by this printer`;
  const size = doc.bytes.length;
  if (size <= MAX_BYTES) return '';
  if (maxBlob < MAX_BYTES) return `${mib(size)} is over this server's ${mib(MAX_BYTES)} limit`;
  if (size > maxBlob) return `${mib(size)} is over this server's ${mib(maxBlob)} limit`;
  return '';
}
