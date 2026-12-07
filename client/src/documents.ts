// Documents staged for printing, sniffed by their bytes and hashed. Picking
// and previewing them is each client's own business.
import { formatOf, sniffFormat, type Format } from './formats.ts';
import { MAX_BYTES } from './protocol.ts';
import { sha256Hex, type BlobRef } from './blob.ts';

/** A document ready for `print()`: its bytes, their SHA-256 and the format sniffed from them. */
export interface PreparedDoc {
  /** A fresh UUID: the upload and job id (and the CUPS job title). */
  id: string;
  /** The document's bytes. */
  bytes: Uint8Array<ArrayBuffer>;
  /** Size in bytes. */
  size: number;
  /** SHA-256 of the bytes, lowercase hex. */
  digest: string;
  /** The format sniffed from the bytes. */
  format: Format;
}

/**
 * Sniff a document's format from its bytes and hash it. Throws for formats
 * the print portal does not take (PDF, images, PostScript and plain text).
 */
export async function prepare(bytes: Uint8Array, id: string = crypto.randomUUID()): Promise<PreparedDoc> {
  const data: Uint8Array<ArrayBuffer> =
    bytes.buffer instanceof ArrayBuffer ? (bytes as Uint8Array<ArrayBuffer>) : new Uint8Array(bytes);
  if (!data.length) throw Error('That file is empty');
  const format = formatOf(sniffFormat(data) ?? '');
  if (!format) throw Error('Unsupported file: choose a PDF, image, PostScript or plain text file');
  return { id, bytes: data, size: data.length, digest: await sha256Hex(data), format };
}

/** `prepare` for a `Blob` or `File`. */
export async function fromBlob(blob: Blob, id?: string): Promise<PreparedDoc> {
  return prepare(new Uint8Array(await blob.arrayBuffer()), id);
}

/** A document a client has staged with its name and upload progress. */
export interface StagedDoc {
  /** The upload and job id. */
  id: string;
  /** The file name (stays on the client; the server never sees it). */
  name: string;
  /** The document's bytes. */
  bytes: Uint8Array<ArrayBuffer>;
  /** SHA-256 of the bytes, lowercase hex. */
  digest: string;
  /** The format sniffed from the bytes. */
  format: Format;
  /** Set once the ciphertext is on a file host, so a retry does not upload it again. */
  blob?: BlobRef;
  /** Set once the server holds the document, so a retry goes straight to submit. */
  uploaded?: boolean;
}

/** `bytes` as MiB with one decimal, rounded down, e.g. `2.5 MiB`. */
export const mib = (bytes: number): string => `${Math.floor((bytes / 1048576) * 10) / 10} MiB`;
/** Whether a document is over `MAX_BYTES` and so must travel as a blob. */
export const isLarge = (doc: { bytes: Uint8Array }): boolean => doc.bytes.length > MAX_BYTES;

/** Why `doc` cannot go to `printer`, or '' when it can. */
export function docProblem(doc: StagedDoc, formats: string[] | undefined, maxBlob: number): string {
  if (formats && !formats.includes(doc.format.mime)) return `${doc.format.label} is not supported by this printer`;
  const size = doc.bytes.length;
  if (size <= MAX_BYTES) return '';
  if (maxBlob < MAX_BYTES) return `${mib(size)} is over this server's ${mib(MAX_BYTES)} limit`;
  if (size > maxBlob) return `${mib(size)} is over this server's ${mib(maxBlob)} limit`;
  return '';
}
