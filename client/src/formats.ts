/**
 * Document formats the portal can print, sniffed from their magic bytes. Pure
 * and shared: clients sniff a picked file to choose a preview and warn early,
 * and the server sniffs the uploaded bytes again before handing them to CUPS,
 * never trusting the client.
 *
 * @example
 * ```ts
 * import { formatOf, sniffFormat } from "@print-portal/client/formats";
 *
 * const mime = sniffFormat(new TextEncoder().encode("%PDF-1.7"));
 * console.log(formatOf(mime ?? "")?.label); // "PDF"
 * ```
 *
 * @module
 */

/** How a client can preview a format. */
export type PreviewKind = 'pdf' | 'image';

/** A printable document format. */
export interface Format {
  /** The MIME type, as `printers_list` formats name it. */
  mime: string;
  /** A human label, e.g. `JPEG image`. */
  label: string;
  /** File extensions, with the dot. */
  extensions: string[];
  /** How a client can preview it, if at all. */
  preview?: PreviewKind;
}

/** The PDF MIME type; every queue takes PDF. */
export const PDF = 'application/pdf';

/** Every format the portal accepts. */
export const FORMATS: readonly Format[] = [
  { mime: PDF, label: 'PDF', extensions: ['.pdf'], preview: 'pdf' },
  { mime: 'image/jpeg', label: 'JPEG image', extensions: ['.jpg', '.jpeg'], preview: 'image' },
  { mime: 'image/png', label: 'PNG image', extensions: ['.png'], preview: 'image' },
  { mime: 'image/gif', label: 'GIF image', extensions: ['.gif'], preview: 'image' },
  { mime: 'image/tiff', label: 'TIFF image', extensions: ['.tif', '.tiff'] },
  { mime: 'application/postscript', label: 'PostScript', extensions: ['.ps'] },
  { mime: 'text/plain', label: 'Plain text', extensions: ['.txt'] },
];

/** The `Format` for a MIME type, or undefined. */
export const formatOf = (mime: string): Format | undefined => FORMATS.find((f) => f.mime === mime);

const startsWith = (bytes: Uint8Array, prefix: number[]) =>
  bytes.length >= prefix.length && prefix.every((b, i) => bytes[i] === b);
const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0));

// Tab, line feed, form feed and carriage return are the only control
// characters a plain-text print job may contain.
const TEXT = /^[^\0-\x08\x0b\x0e-\x1f\x7f]*$/;

/** The MIME type of `bytes` from its leading magic bytes, or null when unsupported. */
export function sniffFormat(bytes: Uint8Array): string | null {
  if (startsWith(bytes, ascii('%PDF-'))) return PDF;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, ...ascii('PNG\r\n\x1a\n')])) return 'image/png';
  if (startsWith(bytes, ascii('GIF87a')) || startsWith(bytes, ascii('GIF89a'))) return 'image/gif';
  if (startsWith(bytes, ascii('II*\0')) || startsWith(bytes, ascii('MM\0*'))) return 'image/tiff';
  if (startsWith(bytes, ascii('%!'))) return 'application/postscript';
  if (!bytes.length) return null;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return TEXT.test(text) ? 'text/plain' : null;
  } catch {
    return null;
  }
}

/** A short "PDF, JPEG image or Plain text" list for messages. */
export function describe(mimes: readonly string[]): string {
  const labels = mimes.map((m) => formatOf(m)?.label ?? m);
  return labels.length > 1 ? `${labels.slice(0, -1).join(', ')} or ${labels.at(-1)}` : (labels[0] ?? 'nothing');
}
