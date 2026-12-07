// Documents staged for printing, sniffed by their bytes and hashed. Picking
// and previewing them is each client's own business.
import type { Format } from './formats.ts';
import { MAX_BYTES } from './protocol.ts';
import type { BlobRef } from './blob.ts';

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

/** Why `doc` cannot go to `printer`, or '' when it can. */
export function docProblem(doc: StagedDoc, formats: string[] | undefined, maxBlob: number) {
  if (formats && !formats.includes(doc.format.mime)) return `${doc.format.label} is not supported by this printer`;
  const size = doc.bytes.length;
  if (size <= MAX_BYTES) return '';
  if (maxBlob < MAX_BYTES) return `${mib(size)} is over this server's ${mib(MAX_BYTES)} limit`;
  if (size > maxBlob) return `${mib(size)} is over this server's ${mib(maxBlob)} limit`;
  return '';
}
