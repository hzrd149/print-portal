// Printing one document safely: upload (chunks or an encrypted blob), then
// submit, with a serializable state so a retry resumes the upload and never
// prints twice. The print queue around it (waits, UI, history) is the app's.
import { encryptDocument, formatBlossomUri, type BlobRef } from './blob.ts';
import type { PrintClient } from './client.ts';
import { PrintError, answered, toPrintError } from './errors.ts';
import { errorText } from './jobs.ts';
import type { PrintOptions } from './print-options.ts';
import { CHUNK_BYTES, MAX_BYTES, type Job } from './protocol.ts';

/** Where a file host put an uploaded blob. */
export interface BlobLocations {
  /** Download URLs (`https://…` are kept) or BUD-10 `blossom:` URIs. */
  urls: string[];
  /** The host is a Blossom server: add a BUD-10 URI so the print server can also look on the user's other servers. */
  blossom?: boolean;
}

/** Puts ciphertext on a file host. `./blossom` and `./napplet` implement it. */
export interface BlobUploader {
  /** Upload `ciphertext` (whose SHA-256 is `sha256`); reject when no host accepted it. */
  upload(
    ciphertext: Uint8Array<ArrayBuffer>,
    sha256: string,
    onProgress?: (share: number, note: string) => void,
  ): Promise<BlobLocations>;
}

/** What `print()` needs from a document; a `PreparedDoc` fits. */
export interface PrintDoc {
  /** The upload and job id (a UUID). */
  id: string;
  /** The document's bytes. */
  bytes: Uint8Array<ArrayBuffer>;
  /** SHA-256 of the bytes, lowercase hex. */
  digest: string;
}

/** Where a print stands, for retries. Plain JSON: persist it with `onState` and pass it back. */
export interface PrintState {
  /** The upload and job id; a fresh one replaces the document's when the settings change after an unconfirmed submit. */
  id: string;
  /** The server holds the document, so a retry goes straight to submit. */
  uploaded: boolean;
  /** The encrypted copy on a file host, so a retry does not upload it again. */
  blob?: BlobRef;
  /**
   * A submit that got no answer: a retry first asks whether it landed. `at`
   * (Unix ms) is when it was sent; states saved before it existed lack it and
   * count as settled.
   */
  attempt?: { printer: string; options: PrintOptions; at?: number };
}

/**
 * How long (ms) an unanswered submit may still land on the server: it can
 * spend 200 s downloading a blob and asking CUPS before it commits the job.
 * Until then `print()` refuses other settings for that document.
 */
export const SUBMIT_SETTLE_MS = 240_000;

/** The `unanswered` `PrintError` message when the settings change while an unanswered submit may still land. */
export const SUBMIT_SETTLING =
  'The last attempt may still be printing; wait a few minutes before changing the printer or settings, or retry with the same ones';

/** What `print()` is doing, as `onProgress` hears it. */
export type PrintStage = 'checking' | 'encrypting' | 'uploading' | 'registering' | 'submitting';

/** A progress report from `print()`. */
export interface PrintProgress {
  /** The current step. */
  stage: PrintStage;
  /** 0 to 1, or null when unknown. */
  share: number | null;
  /** E.g. `3 of 12 chunks` or the file host's note. */
  detail?: string;
}

/** Options for `print()`. */
export interface PrintOpts {
  /** The CUPS queue, one of `printers_list().printers`. */
  printer: string;
  /** The job's settings, checked against the queue's capabilities by the server. */
  options?: PrintOptions;
  /** Needed for documents over `MAX_BYTES`. */
  uploader?: BlobUploader;
  /** Hears each step; `share` is the upload's progress. */
  onProgress?: (progress: PrintProgress) => void;
  /** The state a previous attempt left; omit for a first attempt. */
  state?: PrintState;
  /** Hears every state change. */
  onState?: (state: PrintState) => void;
  /** How long an unanswered submit may still land; `SUBMIT_SETTLE_MS` by default (tests shorten it). */
  settleMs?: number;
}

/** The `PrintClient` methods `print()` uses; a `PrintClient` fits, and so does a test fake. */
export type PrintTarget = Pick<PrintClient, 'pubkey' | 'upload' | 'submit' | 'job'>;

/**
 * Upload and submit `doc` to `opts.printer`.
 *
 * - With `state.attempt` set it first asks whether that submit landed, and returns the job if so.
 *   With the same printer and settings it submits again under the same id (the server never
 *   queues an id twice). When they changed it continues under a fresh id, but only once the old
 *   attempt is older than `settleMs`: before that it may still commit, so `print()` throws an
 *   `unanswered` `PrintError` with the message `SUBMIT_SETTLING` and leaves the state as it is.
 * - Documents over `MAX_BYTES` are encrypted and uploaded through `opts.uploader` (not needed
 *   when `state.blob` already holds the uploaded copy), others in chunks (resumable).
 * - The submit waits 200 s for a blob (the server downloads it first), 20 s otherwise.
 *
 * Throws a `PrintError`; its `kind` says what to do next. Pass the last `onState` value back to retry.
 */
export async function print(client: PrintTarget, doc: PrintDoc, opts: PrintOpts): Promise<Job> {
  const { printer, options = {}, onProgress, settleMs = SUBMIT_SETTLE_MS } = opts;
  let state: PrintState = { ...(opts.state ?? { id: doc.id, uploaded: false }) };
  const set = (change: Partial<PrintState>) => {
    state = { ...state, ...change };
    opts.onState?.(state);
  };
  const large = doc.bytes.length > MAX_BYTES;
  try {
    if (state.attempt) {
      // The last submit may have landed even though no answer came back.
      onProgress?.({ stage: 'checking', share: null });
      const landed = await existing(client, state.id);
      if (landed) {
        set({ attempt: undefined });
        return landed;
      }
      if (state.attempt.printer !== printer || !sameOptions(state.attempt.options, options)) {
        // A fresh id would print twice if the old submit still commits late.
        if (Date.now() - (state.attempt.at ?? 0) < settleMs) throw new PrintError(SUBMIT_SETTLING, 'unanswered');
        set({ id: crypto.randomUUID(), uploaded: false, attempt: undefined });
      }
    }
    if (!state.uploaded) {
      const meta = { id: state.id, digest: doc.digest, size: doc.bytes.length };
      if (large) {
        if (!state.blob) {
          if (!opts.uploader) throw new PrintError('Documents over 2 MiB need a file host', 'refused');
          set({
            blob: await uploadBlob(doc.bytes, opts.uploader, await client.pubkey(), (share, note) =>
              onProgress?.(
                note === 'Encrypting'
                  ? { stage: 'encrypting', share: null }
                  : { stage: 'uploading', share, detail: note },
              ),
            ),
          });
        }
        onProgress?.({ stage: 'registering', share: null });
        await client.upload(meta, { kind: 'blob', blob: state.blob! });
      } else {
        const chunks = Math.ceil(doc.bytes.length / CHUNK_BYTES);
        const detail = (share: number) => `${Math.min(chunks, Math.round(share * chunks))} of ${chunks} chunks`;
        onProgress?.({ stage: 'uploading', share: 0, detail: detail(0) });
        await client.upload(meta, { kind: 'chunks', bytes: doc.bytes }, (share) =>
          onProgress?.({ stage: 'uploading', share, detail: detail(share) }),
        );
      }
      set({ uploaded: true });
    }
    onProgress?.({ stage: 'submitting', share: null });
    set({ attempt: { printer, options, at: Date.now() } });
    let job: Job;
    try {
      job = await client.submit(state.id, printer, options, large);
    } catch (e) {
      // A plain error from the server means nothing was committed.
      if (answered(e)) set({ attempt: undefined });
      throw e;
    }
    set({ attempt: undefined });
    return job;
  } catch (e) {
    const error = toPrintError(e);
    if (error.kind === 'upload-lost' && state.uploaded) set({ uploaded: false });
    throw error;
  }
}

/** The job the server holds under `id`, or undefined when it has none. */
async function existing(client: PrintTarget, id: string): Promise<Job | undefined> {
  try {
    return await client.job(id);
  } catch (e) {
    if (/Job unavailable/i.test(errorText(e))) return undefined;
    throw e;
  }
}

/** Whether two settings objects hold the same values (key order and `undefined` entries aside). */
export function sameOptions(a: PrintOptions, b: PrintOptions): boolean {
  const norm = (o: PrintOptions) =>
    JSON.stringify(
      Object.entries(o)
        .filter(([, v]) => v !== undefined)
        .sort(([x], [y]) => x.localeCompare(y)),
    );
  return norm(a) === norm(b);
}

/**
 * Encrypt a document, upload the ciphertext through `uploader` and describe
 * where the print server finds it. `user` (hex) names whose BUD-03 server list
 * may also hold the blob. The file host only ever sees ciphertext.
 */
export async function uploadBlob(
  bytes: Uint8Array<ArrayBuffer>,
  uploader: BlobUploader,
  user: string,
  onProgress?: (share: number, note: string) => void,
): Promise<BlobRef> {
  onProgress?.(0, 'Encrypting');
  const sealed = await encryptDocument(bytes);
  const found = await uploader.upload(sealed.ciphertext, sealed.sha256, onProgress);
  const https = found.urls.filter((u) => u.startsWith('https://'));
  const urls = [...new Set(https)].slice(0, 4);
  for (const uri of found.urls) if (uri.startsWith('blossom:') && !urls.includes(uri)) urls.push(uri);
  // A BUD-10 URI also lets the server find the blob on the user's other servers.
  if (found.blossom && https.length)
    urls.push(
      formatBlossomUri({
        sha256: sealed.sha256,
        extension: '',
        servers: [...new Set(https.map((u) => new URL(u).origin))],
        authors: [user],
        size: sealed.ciphertext.length,
      }),
    );
  if (!urls.length) throw Error('The file host returned no https link for the upload');
  // The server takes at most five locations.
  return { urls: urls.slice(0, 5), sha256: sealed.sha256, key: sealed.key, iv: sealed.iv };
}
