// Kind words for what goes wrong while sending a document. `print()` sorts
// failures into a `PrintError` kind; the server's other error texts are listed
// in specs/cvm-print-portal.md. Connection and signer problems fall through to
// the app-wide `describeProblem`.
import { printErrorKind, type PrintErrorKind } from '@print-portal/client';
import { errorText } from '@print-portal/client/jobs';
import { describeProblem, type Problem } from '@/lib/errors';

const kinds: Partial<Record<PrintErrorKind, [string, string]>> = {
  'upload-limit': [
    'Too many uploads at once',
    'The server holds a few unfinished uploads for you. Try again in a moment; stale ones clear after 15 minutes.',
  ],
  'upload-lost': [
    'The upload expired',
    'Unfinished uploads are dropped after 15 minutes. Try again to send it afresh.',
  ],
};

const rules: [RegExp, string, string][] = [
  [
    /may still be printing/i,
    'The last attempt may still be printing',
    'It got no answer and could still land. Retry with the same printer and settings, or wait a few minutes before changing them.',
  ],
  [
    /Upload conflict/i,
    'This upload clashed with an earlier one',
    'The server holds a different document under the same id. Remove it from the tray and add it again.',
  ],
  [
    /Job conflict/i,
    'This job clashed with an earlier one',
    'The server already holds a job under this id for another printer. Remove the document and add it again to print it anew.',
  ],
  [/Daily job quota reached/i, "You've reached today's print quota", 'It resets at midnight UTC.'],
  [
    /No printer grant|Printer access denied/i,
    "You can't print on this queue",
    'Ask an admin of this server to give you access to a printer.',
  ],
  [
    /cannot print this file type|is not supported by this printer/i,
    "This printer can't take that file type",
    'Pick another printer, or save it as a PDF.',
  ],
  [
    /Could not download the document|No Blossom server accepted/i,
    "The large file didn't make it to the printer",
    'Its encrypted copy could not be uploaded or fetched. Check your connection and try again.',
  ],
  [
    /Document too large|over this server/i,
    'This file is too large for the server',
    'Try a smaller or compressed copy.',
  ],
  [
    /does not support|cannot print borderless|Copies must be|page range|Choose a paper size/i,
    "This printer doesn't support one of the settings",
    'Change the settings for this document, then try again.',
  ],
];

export function describeSendProblem(error: unknown): Problem {
  const detail = errorText(error);
  const known = kinds[printErrorKind(error)];
  if (known) return { kind: 'unknown', title: known[0], hint: known[1], detail };
  for (const [pattern, title, hint] of rules) if (pattern.test(detail)) return { kind: 'unknown', title, hint, detail };
  return describeProblem(error);
}
