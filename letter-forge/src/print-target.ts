// Printing a letter: on a Print Portal server through `@print-portal/client`
// (NAP-CVM carries the tool calls, NAP-OUTBOX signs the login proof, NAP-UPLOAD
// takes letters over 2 MiB), in the browser's own print dialog, or as a
// downloaded PDF. The duplex plan and the job settings are pure and tested.
import { cvm, fs, identity, outbox, storage, upload } from '@napplet/sdk';
import { parseServerAddress, serverAddress } from '@print-portal/client/address';
import { PrintClient, type LoginStep, type PrinterList } from '@print-portal/client/client';
import { prepare } from '@print-portal/client/documents';
import { nappletSigner, nappletTransport, nappletUploader } from '@print-portal/client/napplet';
import { type PrintProgress, type PrintState } from '@print-portal/client/print';
import {
  MAX_COPIES,
  mediaSize,
  NO_CAPABILITIES,
  type MediaDimensions,
  type PrintCapabilities,
  type PrintOptions,
} from '@print-portal/client/print-options';
import { MAX_BYTES, type Account, type Job, type ServerRef } from '@print-portal/client/protocol';
import { watchJob, type WatchOptions } from '@print-portal/client/watch';
import { runtimeHasDomain } from './domain-availability.ts';
import type { Paper } from './model.ts';

// ---------------------------------------------------------------------------
// Duplex planning and job settings (pure)

/** Which edge the sheet turns over between the inside and the outside (a fold template's `flip`). */
export type FlipEdge = 'long-edge' | 'short-edge';

export type DuplexPlan =
  | {
      mode: 'duplex';
      sides: 'two-sided-long-edge' | 'two-sided-short-edge';
      /** Turn the back page half round: the queue only turns on the other edge (`backRotation` in pdf.ts). */
      backRotation: 0 | 180;
    }
  /** The queue cannot turn the sheet on that edge: print page 1, the user turns the sheet over, then page 2. */
  | { mode: 'manual' };

/**
 * Use the queue's own duplexing when it can turn the sheet: on the fold's edge
 * as is, or on the other edge with the back page turned half round (on a
 * portrait sheet the two are the same). Otherwise guide a manual flip.
 */
export function planDuplex(caps: PrintCapabilities | null | undefined, flip: FlipEdge): DuplexPlan {
  const wanted = flip === 'long-edge' ? 'two-sided-long-edge' : 'two-sided-short-edge';
  const other = flip === 'long-edge' ? 'two-sided-short-edge' : 'two-sided-long-edge';
  const supported = caps?.sides.supported ?? [];
  if (supported.includes(wanted)) return { mode: 'duplex', sides: wanted, backRotation: 0 };
  if (supported.includes(other)) return { mode: 'duplex', sides: other, backRotation: 180 };
  return { mode: 'manual' };
}

/** Settings the user may add on top of the letter's own. */
export interface LetterJobRequest {
  paper: Paper;
  copies?: number;
  color?: string;
  /** Print to the paper's edges; only sent when asked and the queue can. */
  borderless?: boolean;
}

/** One trip through the printer: the PDF pages to print and the job settings. */
export interface PrintPass {
  /** 1-based PDF pages this pass prints. */
  pages: number[];
  options: PrintOptions;
}

export interface LetterJobPlan {
  plan: DuplexPlan;
  passes: PrintPass[];
  /**
   * In a manual flip, the queue cannot pick pages (`pageRanges` is false), so
   * each pass must be sent as its own one-page PDF instead of the whole letter.
   */
  splitPages: boolean;
  /** Things the user should know before printing, in plain words. */
  warnings: string[];
}

/** Paper sizes within this many hundredths of a millimetre count as the same. */
const SIZE_SLACK = 100;

/** The paper setting for `paper`: the queue's matching media keyword, else custom dimensions it accepts, else null. */
export function paperOption(
  caps: PrintCapabilities,
  paper: Paper,
): Pick<PrintOptions, 'media'> | { mediaSize: MediaDimensions } | null {
  if (caps.media.supported.includes(paper.id)) return { media: paper.id };
  const want = { x: Math.round(paper.width * 100), y: Math.round(paper.height * 100) };
  const close = (d: MediaDimensions | null) =>
    !!d && Math.abs(d.x - want.x) <= SIZE_SLACK && Math.abs(d.y - want.y) <= SIZE_SLACK;
  const named = caps.media.supported.find((k) => close(mediaSize(k)));
  if (named) return { media: named };
  if (caps.mediaSizes?.some((r) => r.x[0] <= want.x && want.x <= r.x[1] && r.y[0] <= want.y && want.y <= r.y[1]))
    return { mediaSize: want };
  return null;
}

/**
 * The settings every pass shares: the letter's paper, actual size (the fold
 * geometry is at the paper's true size, so nothing may be scaled), one page
 * per sheet, and borderless only when asked for.
 */
export function baseOptions(caps: PrintCapabilities, request: LetterJobRequest, warnings: string[] = []): PrintOptions {
  const out: PrintOptions = {};
  const paper = paperOption(caps, request.paper);
  if (paper) Object.assign(out, paper);
  else if (caps.media.supported.length || caps.mediaSizes?.length)
    warnings.push("This printer does not list the letter's paper size; it will print on its default paper.");
  if (caps.scaling.supported.includes('none')) out.scaling = 'none';
  else
    warnings.push(
      'This printer cannot be told to print at actual size; check that it does not shrink the page, or the folds will not line up.',
    );
  if (caps.numberUp.supported.includes(1)) out.numberUp = 1;
  const copies = Math.min(request.copies ?? 1, caps.copies, MAX_COPIES);
  if (copies > 1) out.copies = copies;
  if (request.color && caps.color.supported.includes(request.color)) out.color = request.color;
  if (request.borderless) {
    if (caps.borderless) out.borderless = true;
    else warnings.push('This printer cannot print borderless; it keeps its margins.');
  }
  return out;
}

/**
 * The job or jobs for a two-page letter (page 1 and page 2 of the PDF are the
 * two sides). With queue duplexing it is one job; otherwise two one-sided
 * passes, with the user turning the sheet over in between. Unknown
 * capabilities (`null`: CUPS could not describe the queue) mean a manual flip
 * with no settings beyond what is safe to leave to the queue.
 */
export function planLetterJob(
  caps: PrintCapabilities | null | undefined,
  flip: FlipEdge,
  request: LetterJobRequest,
): LetterJobPlan {
  const known = caps ?? NO_CAPABILITIES;
  const warnings: string[] = [];
  if (!caps) warnings.push('This printer did not describe its settings; check its paper and scaling before printing.');
  const plan = planDuplex(caps, flip);
  const base = baseOptions(known, request, warnings);
  if (plan.mode === 'duplex')
    return { plan, passes: [{ pages: [1, 2], options: { ...base, sides: plan.sides } }], splitPages: false, warnings };
  // Copies would make a stack of side 1 the user must turn over in order; that works, so keep them.
  const single: PrintOptions = known.sides.supported.includes('one-sided') ? { ...base, sides: 'one-sided' } : base;
  const passes = [1, 2].map((page) => ({
    pages: [page],
    options: known.pageRanges ? { ...single, pages: String(page) } : single,
  }));
  return { plan, passes, splitPages: !known.pageRanges, warnings };
}

/** The queue's unprintable strip per edge in millimetres, or null where it reports none (older servers report none at all). */
export function queueMargins(
  caps: PrintCapabilities | null | undefined,
): Record<'top' | 'bottom' | 'left' | 'right', number | null> {
  const m = caps?.margins;
  const mm = (v: number | null | undefined) => (typeof v === 'number' && v >= 0 ? v / 100 : null);
  return { top: mm(m?.top), bottom: mm(m?.bottom), left: mm(m?.left), right: mm(m?.right) };
}

// ---------------------------------------------------------------------------
// Print Portal servers

/** Server printing needs NAP-CVM for the calls and NAP-IDENTITY plus NAP-OUTBOX to sign in. */
export function serverPrintingAvailable(): boolean {
  return ['cvm', 'identity', 'outbox'].every(runtimeHasDomain);
}

/** Letters over 2 MiB go to the server as an encrypted blob through NAP-UPLOAD. */
export function largeUploadsAvailable(): boolean {
  return runtimeHasDomain('upload');
}

export interface PrintServerSession {
  address: string;
  server: ServerRef;
  /** The signed-in user's hex pubkey. */
  user: string;
  account: Account;
  client: PrintClient;
  /** The queues this user may print to, with their capabilities (`options[printer]`). */
  printers: PrinterList;
}

/**
 * Connect to a server address (nprofile or hex) and sign in as the shell's
 * user. The shell owns the CVM session key; the user signs one login proof,
 * which NAP-OUTBOX publishes to the server's relays only.
 */
export async function connectServer(address: string, onStep?: (step: LoginStep) => void): Promise<PrintServerSession> {
  if (!serverPrintingAvailable()) throw Error('This shell cannot reach print servers');
  const server = parseServerAddress(address);
  const user = await identity.getPublicKey();
  if (!user) throw Error('Sign in to the shell first');
  const transport = nappletTransport({ cvm, identity, user }, server);
  const client = new PrintClient(server, transport, nappletSigner(outbox, identity, server));
  const account = await client.login(onStep);
  const printers = await client.printers();
  return { address: serverAddress(server), server, user, account, client, printers };
}

/** Ask the server again for its queues (after the owner grants one, say). */
export async function refreshPrinters(session: PrintServerSession): Promise<PrintServerSession> {
  return { ...session, printers: await session.client.printers() };
}

/** Why `bytes` cannot go to this server from this shell, or '' when it can. */
export function sizeProblem(bytes: number, maxBlobBytes: number, canUpload = largeUploadsAvailable()): string {
  const mib = (n: number) => `${Math.floor((n / 1048576) * 10) / 10} MiB`;
  if (bytes <= MAX_BYTES) return '';
  if (!canUpload)
    return `This letter is ${mib(bytes)}; this shell can only send letters up to ${mib(MAX_BYTES)}. Use smaller pictures.`;
  if (bytes > maxBlobBytes)
    return `This letter is ${mib(bytes)}; this print server takes up to ${mib(Math.max(maxBlobBytes, MAX_BYTES))}. Use smaller pictures.`;
  return '';
}

export interface SendOptions {
  onProgress?: (progress: PrintProgress) => void;
  /** The state a failed attempt left, to retry without printing twice. */
  state?: PrintState;
  onState?: (state: PrintState) => void;
}

/**
 * Upload and queue one PDF (a whole letter, or one side of a manual flip).
 * Retry a failure by passing back the last `onState` value: the client asks
 * the server whether the job already landed before sending it again.
 */
export async function sendPdf(
  session: PrintServerSession,
  pdf: Uint8Array,
  printer: string,
  options: PrintOptions,
  send: SendOptions = {},
): Promise<Job> {
  const problem = sizeProblem(pdf.length, session.printers.maxBlobBytes);
  if (problem) throw Error(problem);
  const doc = await prepare(pdf);
  if (doc.format.mime !== 'application/pdf') throw Error('Only a PDF can be sent');
  return session.client.print(doc, {
    printer,
    options,
    uploader: largeUploadsAvailable() ? nappletUploader(upload) : undefined,
    ...send,
  });
}

/** Follow a job until it finishes (or `signal` aborts); see `watchJob`. */
export function watchLetterJob(session: PrintServerSession, id: string, options?: WatchOptions): AsyncGenerator<Job> {
  return watchJob(session.client, id, options);
}

// ---------------------------------------------------------------------------
// Recent servers, per user, in NAP-STORAGE (same key and shape as the print napplet's)

export interface RecentServer {
  address: string;
  pubkey: string;
  /** The queue last printed on. */
  printer?: string;
  used: number;
}

export const MAX_RECENT = 5;
const recentKey = (user: string) => `recent-servers:${user}`;

/** Decode a stored list, dropping anything malformed or duplicated. */
export function parseRecent(raw: string | null): RecentServer[] {
  let value: unknown;
  try {
    value = JSON.parse(raw ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const list: RecentServer[] = [];
  for (const item of value) {
    const { address, printer, used } = (item ?? {}) as Record<string, unknown>;
    if (typeof address !== 'string' || typeof used !== 'number' || !Number.isFinite(used)) continue;
    try {
      const server = parseServerAddress(address);
      if (list.some((row) => row.pubkey === server.pubkey)) continue;
      list.push({
        address: serverAddress(server),
        pubkey: server.pubkey,
        used,
        ...(typeof printer === 'string' && printer ? { printer } : {}),
      });
    } catch {
      // An address that no longer parses is dropped.
    }
    if (list.length === MAX_RECENT) break;
  }
  return list;
}

/** Move a server to the front, keeping its last printer unless a new one is given. */
export function rememberServer(list: RecentServer[], address: string, now: number, printer?: string): RecentServer[] {
  const server = parseServerAddress(address);
  const kept = printer || list.find((row) => row.pubkey === server.pubkey)?.printer;
  const entry: RecentServer = {
    address: serverAddress(server),
    pubkey: server.pubkey,
    used: now,
    ...(kept ? { printer: kept } : {}),
  };
  return [entry, ...list.filter((row) => row.pubkey !== server.pubkey)].slice(0, MAX_RECENT);
}

/** Recently used servers; storage failures read as an empty list, since remembering must never block printing. */
export async function loadRecentServers(user: string): Promise<RecentServer[]> {
  if (!runtimeHasDomain('storage')) return [];
  try {
    return parseRecent(await storage.getItem(recentKey(user)));
  } catch {
    return [];
  }
}

export async function saveRecentServers(user: string, list: RecentServer[]): Promise<void> {
  if (!runtimeHasDomain('storage')) return;
  try {
    await storage.setItem(recentKey(user), JSON.stringify(list));
  } catch {
    // Not fatal.
  }
}

// ---------------------------------------------------------------------------
// Browser print and Download PDF

/**
 * Open the browser's print dialog for the print view (printview.tsx). The
 * sandbox must allow modals (`allow-modals`); without it the call does nothing,
 * which cannot be detected, so the UI should also offer Download PDF.
 */
export function browserPrint(): void {
  window.print();
}

export type DownloadResult = 'saved' | 'downloaded' | 'cancelled';

/** NAP-FS write size when the shell does not say; base64 grows it by a third. */
const FS_WRITE_BYTES = 256 * 1024;

/**
 * Save a PDF for the user. With NAP-FS (when the shell offers it) a save
 * dialog picks the place and the bytes are written through the shell.
 * Otherwise a `blob:` URL anchor with `download` is clicked: sandboxed frames
 * without `allow-downloads` silently block that (the browser gives the
 * napplet no way to tell), so the UI should say where the file should appear.
 */
export async function downloadPdf(bytes: Uint8Array<ArrayBuffer>, filename: string): Promise<DownloadResult> {
  const name = /\.pdf$/i.test(filename) ? filename : `${filename}.pdf`;
  if (runtimeHasDomain('fs')) {
    const saved = await saveThroughShell(bytes, name);
    if (saved) return saved;
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.append(a);
    a.click();
    a.remove();
  } finally {
    // The click starts the download synchronously; keep the URL briefly for slow browsers.
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  return 'downloaded';
}

/** Save through NAP-FS; null when the shell has no save dialog, so the caller falls back. */
async function saveThroughShell(bytes: Uint8Array, name: string): Promise<DownloadResult | null> {
  let path: string;
  try {
    const picked = await fs.pickSaveFile({
      suggestedName: name,
      accept: [{ mime: 'application/pdf', extension: '.pdf' }],
      permissions: ['write'],
      description: 'Save the letter as a PDF',
    });
    const entry = picked.entries[0];
    if (!entry) return 'cancelled';
    path = entry.path;
  } catch (e) {
    if ((e instanceof Error ? e.message : String(e)) === 'cancelled') return 'cancelled';
    return null;
  }
  let step = FS_WRITE_BYTES;
  try {
    const limit = (await fs.info()).limits.maxWriteBytes;
    // The limit counts what the message carries: base64, four characters per three bytes.
    if (limit > 0) step = Math.max(3, Math.floor((limit * 3) / 4 / 3) * 3);
  } catch {
    // Keep the default.
  }
  for (let offset = 0; offset < bytes.length || offset === 0; offset += step) {
    const part = toBase64(bytes.subarray(offset, offset + step));
    await fs.write(path, part, { mode: offset === 0 ? 'replace' : 'append' });
    if (!bytes.length) break;
  }
  return 'saved';
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
