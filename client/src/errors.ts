// Why printing a document failed, sorted into what the caller should do next.
// Keep this file to erasable TypeScript (no parameter properties or enums):
// Node runs it with type stripping.
import { errorText } from './jobs.ts';

/**
 * - `upload-limit`: the server holds too many unfinished uploads for this user; wait and try again.
 * - `upload-lost`: the server dropped the upload (expired or incomplete); a retry sends it again.
 * - `unanswered`: no definite answer (a timeout or a lost connection); the job may exist, so retry with the same state.
 * - `refused`: anything else, usually the server's refusal (quota, access, settings, format); retrying will not help.
 */
export type PrintErrorKind = 'upload-limit' | 'upload-lost' | 'unanswered' | 'refused';

/** A failed `print()`. The message is the original error text (the server's own words when it answered). */
export class PrintError extends Error {
  /** Always `PrintError`. */
  override name = 'PrintError';
  /** What to do next; see `PrintErrorKind`. */
  readonly kind: PrintErrorKind;
  /**
   * A print failure of the given kind.
   *
   * @param message The error text.
   * @param kind What the caller should do next.
   * @param options `cause`: the original error.
   */
  constructor(message: string, kind: PrintErrorKind, options?: { cause?: unknown }) {
    super(message, options);
    this.kind = kind;
  }
}

/** Whether a failed call got a definite answer from the server (not a timeout or a lost connection). */
export function answered(e: unknown): boolean {
  const text = errorText(e);
  // Definite refusals whose details may mention a timeout or a connection:
  // the server's blob download failure and the napplet's identity check.
  if (/^(Could not download the document|Shell identity changed)/.test(text)) return true;
  return !/timed? ?out|timeout|connect|relay|network|closed|abort/i.test(text);
}

/** Sort a failure into a `PrintErrorKind`. */
export function printErrorKind(e: unknown): PrintErrorKind {
  if (e instanceof PrintError) return e.kind;
  const text = errorText(e);
  if (/Upload limit reached/i.test(text)) return 'upload-limit';
  if (/Upload unavailable|Incomplete upload/i.test(text)) return 'upload-lost';
  if (!answered(e)) return 'unanswered';
  return 'refused';
}

/** Wrap any failure as a `PrintError`, keeping its message and the original as `cause`. */
export function toPrintError(e: unknown): PrintError {
  return e instanceof PrintError ? e : new PrintError(errorText(e), printErrorKind(e), { cause: e });
}
