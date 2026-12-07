// Picking documents in the browser: what the file inputs accept, folder scans
// and reading a picked File into a staged document.
import { formatOf, sniffFormat } from '@print-portal/client/formats';
import { mib, type StagedDoc } from '@print-portal/client/documents';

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
