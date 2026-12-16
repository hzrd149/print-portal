// The print portal protocol client, independent of how tool calls travel: a
// `Transport` carries them (ContextVM over relays in `./nostr`, NAP-CVM in
// `./napplet`, an in-memory MCP link in tests). The user's own signer signs
// exactly one event per sign in: a CEP-75 authorization (kind 27519) when the
// transport and server support it, else the kind-21316 login proof. Either
// binds the transport's session key to the user. Pure: WebCrypto only.
// Keep this file to erasable TypeScript (no parameter properties or enums):
// Node runs it with type stripping.
import { CHUNK_BYTES, MAX_BYTES, PROOF_KIND, type Account, type Job, type ServerRef } from './protocol.ts';
import type { BlobRef } from './blob.ts';
import type { PrintCapabilities, PrintOptions } from './print-options.ts';
import type { ToolArgs, ToolName, ToolResult } from './tools.ts';
import { print, type PrintDoc, type PrintOpts } from './print.ts';
import { isTerminal } from './jobs.ts';

/** An unsigned Nostr event. */
export interface EventTemplate {
  /** The event kind. */
  kind: number;
  /** Unix seconds. */
  created_at: number;
  /** The event content. */
  content: string;
  /** The event tags. */
  tags: string[][];
}

/** A signed Nostr event. */
export interface SignedEvent extends EventTemplate {
  /** The event id, hex. */
  id: string;
  /** The signer's hex pubkey. */
  pubkey: string;
  /** The Schnorr signature, hex. */
  sig: string;
}

/** The part of a Nostr signer the login needs. */
export interface ProofSigner {
  /** The user's hex pubkey. */
  getPublicKey(): Promise<string>;
  /** Sign an event as the user: the CEP-75 authorization (kind 27519) or the kind-21316 login proof. */
  signEvent(template: EventTemplate): Promise<SignedEvent>;
}

/** What a tool call returns: an MCP `CallToolResult`, reduced to the fields the client reads. */
export interface ToolCallResult {
  /** Text content; on an error, the first text item is the message. */
  content?: readonly { type: string; text?: string }[];
  /** The result object. */
  structuredContent?: unknown;
  /** Set when the tool refused the call. */
  isError?: boolean;
}

/** Carries tool calls to one print server. */
export interface Transport {
  /**
   * The session pubkey the server sees for this transport, when the caller
   * knows it. `login` then checks the server's challenge names this session.
   * Shell-owned transports (NAP-CVM) leave it out.
   */
  readonly session?: string;
  /** Call one tool. Rejects on transport failures (timeouts, lost connections); tool errors come back as `isError`. */
  call(name: string, args: Record<string, unknown>, opts: { timeoutMs: number }): Promise<ToolCallResult>;
  /** Close the connection, if the transport owns one. */
  close?(): void | Promise<void>;
  /**
   * The server's CEP-75 advertisement (`support_authorization`), when the
   * transport speaks CEP-75 and has heard it; `login` then authorizes the
   * transport key instead of sending the legacy proof. A transport that has to
   * ask for it (NAP-CVM discovery) may return a promise.
   */
  authorization?(): 'required' | 'optional' | undefined | Promise<'required' | 'optional' | undefined>;
  /**
   * Ask the user's signer to authorize this transport key for the server
   * (CEP-75) and present it. Resolves true once the server accepted it.
   */
  authorize?(): Promise<boolean>;
}

/** Per-call options for `PrintClient.call`. */
export interface CallOptions {
  /** How long to wait for the answer; 20 s by default. */
  timeoutMs?: number;
  /** Sign in again and retry once when the server answers `Sign in again`; true by default. */
  retry?: boolean;
}

/** `printers_list` with defaults filled in; the gateway uses it. */
export interface PrinterList {
  /** The queues the user may print to. */
  printers: string[];
  /** MIME types each queue accepts. */
  formats: Record<string, string[]>;
  /** Each queue's capabilities (null when CUPS did not report them). */
  options: Record<string, PrintCapabilities | null>;
  /** The largest blob document the server downloads; 0 = no downloads. */
  maxBlobBytes: number;
}

/** Options for `PrintClient.watch`. */
export interface WatchOptions {
  /** How often to ask the server, in milliseconds; 3000 by default. */
  interval?: number;
  /** Stops the watch (the iterator then ends without an error). */
  signal?: AbortSignal;
}

/** The phases of `login`: reaching the server, signing the proof, the server checking it. */
export type LoginStep = 'contact' | 'sign' | 'verify';

/** The upload a document still needs before `jobs_submit`. */
export type Upload = { kind: 'chunks'; bytes: Uint8Array } | { kind: 'blob'; blob: BlobRef };

/** The server's answer when a session is unknown or expired. */
export const SESSION_EXPIRED = 'Sign in again';

/**
 * What `login` throws when a server that requires CEP-75 did not accept an
 * authorization: the signer declined or failed, the approval took too long, or
 * the clocks disagree. Against an `optional` server `login` falls back to the
 * legacy proof instead.
 */
export const AUTHORIZATION_DECLINED = 'The signer could not authorize this connection';

/** Errors `call` threw for a tool's own refusal (`isError`), as opposed to a transport failure. */
const refused = new WeakSet<object>();

/** The print portal tools, with sign in, automatic re-login and the upload loop. */
export class PrintClient {
  /** The signed-in account, set by `login()` and cleared by `logout()`. */
  account?: Account;
  /** The print server this client talks to. */
  readonly server: ServerRef;
  /** What carries the tool calls. */
  readonly transport: Transport;
  private readonly signer: ProofSigner;
  private user?: string;
  private relogin?: Promise<Account>;
  /** Set once a CEP-75 authorization failed against an `optional` server: later sign ins use the legacy proof. */
  private legacyOnly = false;

  /**
   * A client for one print server, not signed in yet: call `login()` first.
   *
   * @param server The print server's pubkey and relays (see `parseServerAddress` in `./address`).
   * @param transport Carries the tool calls: `nostrTransport` from `./nostr`, `nappletTransport` from `./napplet`, or your own.
   * @param signer The user's signer; it signs only the sign in: the CEP-75 authorization or the kind-21316 login proof.
   */
  constructor(server: ServerRef, transport: Transport, signer: ProofSigner) {
    this.server = server;
    this.transport = transport;
    this.signer = signer;
  }

  /** The signed-in user's hex pubkey (asks the signer once). */
  async pubkey(): Promise<string> {
    return (this.user ??= await this.signer.getPublicKey());
  }

  /** Call a tool; a name from `Tools` types its arguments and result. Throws the server's error text. */
  call<N extends ToolName>(name: N, args?: ToolArgs<N>, opts?: CallOptions): Promise<ToolResult<N>>;
  /** Call a tool by any name (for tools newer than this library); `T` is the result type. */
  call<T>(name: string, args?: Record<string, unknown>, opts?: CallOptions): Promise<T>;
  async call(name: string, args: Record<string, unknown> = {}, opts: CallOptions = {}): Promise<unknown> {
    const { timeoutMs = 20_000, retry = true } = opts;
    const result = await this.transport.call(name, args, { timeoutMs });
    const text = result.content?.find((c) => c.type === 'text')?.text;
    if (result.isError) {
      // Sessions live in the server's memory: an hour passes, or it restarts.
      if (retry && text === SESSION_EXPIRED && this.account) {
        // Calls in flight share one sign in: each new challenge replaces the last.
        if (!this.relogin)
          this.relogin = this.login().finally(() => {
            this.relogin = undefined;
          });
        await this.relogin;
        return this.call<unknown>(name, args, { timeoutMs, retry: false });
      }
      const refusal = Error(text ?? 'Print server rejected the request');
      refused.add(refusal);
      throw refusal;
    }
    return result.structuredContent ?? JSON.parse(text ?? 'null');
  }

  /**
   * Sign in; `onStep` hears each phase as it starts. Uses CEP-75 when the
   * transport reports that the server supports it (the signer signs one
   * kind-27519 authorization), else the legacy kind-21316 proof. When the
   * authorization fails against an `optional` server (declined, refused by a
   * signer policy, too slow, a skewed clock, or a server without the
   * `auth_account` tool), it falls back to the legacy proof, and this client
   * keeps using it for later sign ins.
   */
  async login(onStep?: (step: LoginStep) => void): Promise<Account> {
    const { transport } = this;
    const mode = transport.authorize && !this.legacyOnly ? await transport.authorization?.() : undefined;
    if (mode && transport.authorize) return this.authorize(transport.authorize, mode, onStep);
    onStep?.('contact');
    return this.prove(onStep);
  }

  /** The legacy sign in: a kind-21316 proof for the server's challenge. */
  private async prove(onStep?: (step: LoginStep) => void): Promise<Account> {
    const user = await this.pubkey();
    const c = await this.call('auth_challenge', {}, { timeoutMs: 30_000, retry: false });
    if (c.server !== this.server.pubkey) throw Error('Unexpected server identity');
    if (this.transport.session && c.session !== this.transport.session)
      throw Error('The server reported another session');
    onStep?.('sign');
    const proof = await this.signer.signEvent({
      kind: PROOF_KIND,
      created_at: Math.floor(Date.now() / 1000),
      content: '',
      tags: [
        ['p', this.server.pubkey],
        ['session', c.session],
        ['challenge', c.challenge],
        ['alt', 'Print Portal login'],
      ],
    });
    if (proof.pubkey !== user) throw Error('The signer signed with a different key');
    onStep?.('verify');
    this.account = await this.call('login', { proof }, { retry: false });
    return this.account;
  }

  /** CEP-75 sign in: authorize the transport key, then ask the server who that made us. */
  private async authorize(
    authorize: () => Promise<boolean>,
    mode: 'required' | 'optional',
    onStep?: (step: LoginStep) => void,
  ): Promise<Account> {
    onStep?.('contact');
    const user = await this.pubkey();
    // A binding the server still holds, or a session key that is the user's own
    // (a direct identity), needs no signer prompt.
    let current: Account | undefined;
    try {
      current = await this.call('auth_account', {}, { timeoutMs: 30_000, retry: false });
    } catch (error) {
      const message = (error as Error).message;
      if (message !== SESSION_EXPIRED) {
        // A refusal other than `Sign in again` (a server older than
        // `auth_account`) leaves the legacy proof when authorization is optional.
        if (mode === 'required' || !refused.has(error as object)) throw error;
        this.legacyOnly = true;
        return this.prove(onStep);
      }
    }
    if (current?.pubkey === user) return (this.account = current);
    onStep?.('sign');
    let failure: unknown;
    const accepted = await authorize.call(this.transport).catch((error: unknown) => {
      failure = error;
      return false;
    });
    if (!accepted) {
      if (mode === 'required') throw failure ?? Error(AUTHORIZATION_DECLINED);
      // `optional`: the legacy proof still works (its own errors, such as a refused signature, surface as usual).
      this.legacyOnly = true;
      return this.prove(onStep);
    }
    onStep?.('verify');
    const account = await this.call('auth_account', {}, { retry: false });
    if (account.pubkey !== user) throw Error('The signer signed with a different key');
    this.account = account;
    return account;
  }

  /** The queues the user may print to, with their formats, capabilities and the blob limit. */
  async printers(): Promise<PrinterList> {
    const list = await this.call('printers_list');
    return {
      printers: list.printers,
      formats: list.formats ?? {},
      options: list.options ?? {},
      maxBlobBytes: list.max_blob_bytes ?? 0,
    };
  }

  /**
   * Stage a document on the server. Idempotent: chunks the server already
   * holds are skipped, so a retry after a dropped connection resumes.
   */
  async upload(
    doc: { id: string; digest: string; size: number },
    upload: Upload,
    onProgress?: (share: number) => void,
  ): Promise<void> {
    if (upload.kind === 'blob') {
      await this.call('uploads_begin', { id: doc.id, digest: doc.digest, size: doc.size, blob: upload.blob });
      onProgress?.(1);
      return;
    }
    const { bytes } = upload;
    if (bytes.length > MAX_BYTES) throw Error('Documents over 2 MiB must go through a file host');
    const { positions } = await this.call('uploads_begin', {
      id: doc.id,
      digest: doc.digest,
      size: bytes.length,
    });
    for (let pos = 0; pos < bytes.length; pos += CHUNK_BYTES) {
      onProgress?.(pos / bytes.length);
      if (positions.includes(pos)) continue;
      await this.call('uploads_put', { id: doc.id, pos, data: toBase64(bytes.subarray(pos, pos + CHUNK_BYTES)) });
    }
    onProgress?.(1);
  }

  /** Queue an uploaded document. A blob is downloaded by the server first, which may take it two minutes. */
  submit(id: string, printer: string, options: PrintOptions, large: boolean): Promise<Job> {
    return this.call('jobs_submit', { id, printer, options }, { timeoutMs: large ? 200_000 : 20_000 });
  }

  /**
   * Upload and submit a document safely: resumes uploads, never prints twice
   * and keeps a serializable `PrintState` for retries. See `print()`.
   */
  print(doc: PrintDoc, opts: PrintOpts): Promise<Job> {
    return print(this, doc, opts);
  }

  /** A job's current state (`jobs_get`; the server asks CUPS again unless it is terminal). */
  job(id: string): Promise<Job> {
    return this.call('jobs_get', { id });
  }

  /**
   * Follow a job by polling `jobs_get`: yields its first state and each change
   * of status or reason, and ends after a terminal state. Aborting
   * `options.signal` ends the loop without an error; a failed poll throws out
   * of it (start a new watch to carry on).
   *
   * @param id The job id (the document's upload id).
   * @param options `interval` (ms between polls, 3000 by default) and `signal`.
   *
   * @example
   * ```ts
   * for await (const job of client.watch(id, { interval: 5000 })) console.log(job.status, job.reason ?? '');
   * ```
   */
  async *watch(id: string, options: WatchOptions = {}): AsyncGenerator<Job, void, undefined> {
    const { interval = 3000, signal } = options;
    let last: string | undefined;
    while (!signal?.aborted) {
      const job = await this.job(id);
      if (signal?.aborted) return;
      const key = `${job.status}\n${job.reason ?? ''}`;
      if (key !== last) {
        last = key;
        yield job;
      }
      if (isTerminal(job)) return;
      await sleep(interval, signal);
    }
  }

  /** Cancel one of your jobs (`jobs_cancel`). */
  cancel(id: string): Promise<Job> {
    return this.call('jobs_cancel', { id });
  }

  /** Sign out and close the transport. */
  async logout(): Promise<void> {
    try {
      await this.call('logout', {}, { timeoutMs: 5000, retry: false });
    } finally {
      this.account = undefined;
      try {
        await this.transport.close?.();
      } catch {
        // Already closed.
      }
    }
  }
}

/** Wait `ms`, or less when `signal` aborts. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

/** Standard base64 of `bytes`, as `uploads_put` takes it. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
