// Kind words for what goes wrong while sending a document. The server's error
// texts are listed in specs/cvm-print-portal.md; connection and signer
// problems fall through to the app-wide `describeProblem`.
import { describeProblem, type Problem } from '@/lib/errors';
import { errorText } from '@print-portal/client/jobs';

const rules: [RegExp, string, string][] = [
  [
    /Upload limit reached/i,
    'Too many uploads at once',
    'The server holds a few unfinished uploads for you. Try again in a moment; stale ones clear after 15 minutes.',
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
    /Upload unavailable|Incomplete upload/i,
    'The upload expired',
    'Unfinished uploads are dropped after 15 minutes. Try again to send it afresh.',
  ],
  [
    /does not support|cannot print borderless|Copies must be|page range|Choose a paper size/i,
    "This printer doesn't support one of the settings",
    'Change the settings for this document, then try again.',
  ],
];

export function describeSendProblem(error: unknown): Problem {
  const detail = errorText(error);
  for (const [pattern, title, hint] of rules) if (pattern.test(detail)) return { kind: 'unknown', title, hint, detail };
  return describeProblem(error);
}

/** Whether the server holds too many unfinished uploads, so the document should wait and try again. */
export const uploadLimit = (problem: Problem) => /Upload limit reached/i.test(problem.detail);

/** Whether the server lost the upload, so a retry must send it again. */
export const uploadLost = (problem: Problem) => /Upload unavailable|Incomplete upload/i.test(problem.detail);
