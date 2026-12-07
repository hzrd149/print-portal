// Small display helpers for the print screen.
import type { StagedDoc } from '@print-portal/client/documents';
import { jobRef } from '@/components/jobs/job-model';
import type { TrayItem } from './tray';

/** The opening characters of a plain-text document. */
export function textExcerpt(doc: StagedDoc, chars = 1200) {
  return new TextDecoder().decode(doc.bytes.subarray(0, chars));
}

/** How many of the waiting documents a queue can take, as a short note. */
export function fitNote(formats: string[] | undefined, items: TrayItem[]) {
  if (!items.length || !formats) return '';
  const ok = items.filter((it) => formats.includes(it.doc.format.mime)).length;
  if (ok === items.length) return items.length === 1 ? 'Takes this file' : `Takes all ${items.length}`;
  return `Takes ${ok} of ${items.length}`;
}

/** Opens the job sheet on the Jobs page (`?job=<server>:<id>`). */
export const jobLink = (server: string, job: string) => `/app/jobs?job=${encodeURIComponent(jobRef(server, job))}`;
