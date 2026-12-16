/**
 * Napplet adapters: the shell's NAP-CVM, NAP-OUTBOX, NAP-IDENTITY and
 * NAP-UPLOAD domains as a print portal `Transport`, `ProofSigner` and
 * `BlobUploader`. Sign in uses the shell's proposed `cvm.authorize` (CEP-75)
 * when it has one, else the kind-21316 proof that NAP-OUTBOX signs. Structural types only: pass the `@napplet/sdk` objects
 * (`cvm`, `outbox`, `identity`, `upload`); this module never imports them, so
 * a napplet bundle pulls in neither `@contextvm/sdk` nor `blossom-client-sdk`.
 *
 * @example
 * ```ts
 * import { cvm, identity, outbox, upload } from "@napplet/sdk";
 * import { PrintClient } from "@print-portal/client";
 * import { nappletSigner, nappletTransport, nappletUploader } from "@print-portal/client/napplet";
 *
 * const user = await identity.getPublicKey();
 * const client = new PrintClient(
 *   server,
 *   nappletTransport({ cvm, identity, user }, server),
 *   nappletSigner(outbox, identity, server),
 * );
 * await client.login();
 * await client.print(doc, { printer: "office", uploader: nappletUploader(upload) });
 * ```
 *
 * @module
 */
import type { ProofSigner, SignedEvent, EventTemplate, ToolCallResult, Transport } from './client.ts';
import type { BlobLocations, BlobUploader } from './print.ts';
import type { ServerRef } from './protocol.ts';

/** A server's CEP-75 advertisement as NAP-CVM discovery reports it (`CvmServerAuthorization`). */
export interface NappletCvmServerAuthorization {
  /** From the server's `auth` claim; omitted when unknown. */
  requirement?: 'required' | 'optional';
  /** The longest authorization lifetime the server accepts, in seconds. */
  maxLifetimeSeconds?: number;
}

/** A server record from NAP-CVM `discover`, reduced to the fields the transport reads. */
export interface NappletCvmServer {
  /** The server's hex pubkey. */
  pubkey: string;
  /** Its advertised authorization requirements, when the shell knows them. */
  authorization?: NappletCvmServerAuthorization;
}

/** The part of NAP-CVM (`cvm` from `@napplet/sdk`) the transport uses. */
export interface NappletCvm {
  /** Call a tool on a CVM server through the shell. */
  callTool(
    server: ServerRef,
    name: string,
    args?: Record<string, unknown>,
    options?: { timeoutMs?: number; initialize?: boolean; payment?: 'deny' | 'prompt' | 'allow' },
  ): Promise<ToolCallResult>;
  /**
   * Proposed NAP-CVM `authorize` (napplet/naps#164): the shell asks the user
   * to let this napplet's session key act as them on `server` (a CEP-75
   * kind-27519 authorization it signs and presents itself) and resolves with
   * the grant's expiry, in Unix seconds, once the session is ready. Rejects
   * with `authorization denied` or `authorization unavailable`.
   */
  authorize?(server: ServerRef): Promise<{ expiresAt: number }>;
  /**
   * NAP-CVM `discover`; with `authorize`, the transport asks it for this one
   * server (`pubkeys`, from the same proposal) to learn whether the server
   * requires authorization.
   */
  discover?(query: { pubkeys: string[]; limit?: number }): Promise<readonly NappletCvmServer[]>;
}

/** The part of NAP-IDENTITY (`identity`) the adapters use. */
export interface NappletIdentity {
  /** The signed-in user's hex pubkey. */
  getPublicKey(): Promise<string>;
}

/** The part of NAP-OUTBOX (`outbox`) the signer uses. */
export interface NappletOutbox {
  /** Sign and publish an event; returns the signed event. */
  publish(
    template: EventTemplate,
    options?: { relays?: string[]; toOutbox?: boolean },
  ): Promise<{ ok: boolean; event?: SignedEvent; error?: string }>;
}

/** An upload's state as NAP-UPLOAD reports it. */
export interface NappletUploadResult {
  /** False when the upload failed. */
  ok: boolean;
  /** The id to follow it with `status`. */
  uploadId: string;
  /** `pending`, `uploading`, `complete`, `failed` or `cancelled`. */
  status: string;
  /** Which kind of file host took it, e.g. `blossom`. */
  rail: string;
  /** Where the blob is, once complete. */
  url?: string;
  /** Other copies. */
  fallbackUrls?: string[];
  /** SHA-256 of the stored bytes, as the host reports it. */
  sha256?: string;
  /** Why it failed. */
  error?: string;
}

/** The part of NAP-UPLOAD (`upload`) the uploader uses. */
export interface NappletUpload {
  /** Start an upload. */
  upload(request: { data: Blob | ArrayBuffer; mimeType?: string; noTransform?: boolean }): Promise<NappletUploadResult>;
  /** An upload's current state. */
  status(uploadId: string): Promise<NappletUploadResult & { bytesSent?: number; bytesTotal?: number }>;
}

/** Options for `nappletTransport`. */
export interface NappletTransportOptions {
  /** NAP-CVM (`cvm` from `@napplet/sdk`). */
  cvm: NappletCvm;
  /** With `user`, every call first checks the shell still has that user signed in. */
  identity?: NappletIdentity;
  /** The hex pubkey the napplet signed in as. */
  user?: string;
  /**
   * Sign in through the shell's `cvm.authorize` (CEP-75) when `cvm` has it;
   * true by default. Pass false when the shell does not offer it although the
   * SDK object has the method (check the injected domain).
   */
  authorize?: boolean;
}

/** The NAP-CVM errors that mean the shell did not authorize: the legacy proof may still work. */
const NOT_AUTHORIZED = new Set(['authorization denied', 'authorization unavailable']);

/**
 * Tool calls through the shell's NAP-CVM. The shell owns the session key, so
 * the transport has no `session` and `login` skips that check. The first call
 * asks the shell to initialize the MCP session; payments are always denied.
 *
 * When the shell offers the proposed `cvm.authorize` (napplet/naps#164), the
 * transport signs in with CEP-75 through it: the shell asks the user, signs
 * and presents the authorization, and the napplet never sees it. The server's
 * requirement comes from `cvm.discover({ pubkeys })`; an unannounced server
 * counts as `optional`, so a denied or unavailable authorization falls back to
 * the legacy proof. Without `cvm.authorize`, only the legacy proof is used.
 */
export function nappletTransport(
  { cvm, identity, user, authorize = true }: NappletTransportOptions,
  server: ServerRef,
): Transport {
  let initialized = false;
  const checkUser = async () => {
    if (identity && user && (await identity.getPublicKey()) !== user) throw Error('Shell identity changed; reconnect');
  };
  const transport: Transport = {
    async call(name, args, { timeoutMs }) {
      await checkUser();
      const result = await cvm.callTool(server, name, args, {
        initialize: !initialized,
        payment: 'deny',
        timeoutMs,
      });
      initialized = true;
      return result;
    },
  };
  const shellAuthorize = authorize ? cvm.authorize : undefined;
  if (!shellAuthorize) return transport;
  let requirement: Promise<'required' | 'optional'> | undefined;
  transport.authorization = () =>
    (requirement ??= (async () => {
      let servers: readonly NappletCvmServer[] = [];
      try {
        servers = (await cvm.discover?.({ pubkeys: [server.pubkey], limit: 1 })) ?? [];
      } catch {
        // Discovery is a hint: unknown means optional.
      }
      return servers.find((s) => s.pubkey === server.pubkey)?.authorization?.requirement ?? 'optional';
    })());
  transport.authorize = async () => {
    await checkUser();
    try {
      await shellAuthorize.call(cvm, server);
    } catch (error) {
      if (NOT_AUTHORIZED.has(error instanceof Error ? error.message : String(error))) return false;
      throw error;
    }
    initialized = true;
    return true;
  };
  return transport;
}

/**
 * The login proof signed by the shell: NAP-OUTBOX publishes it to the
 * server's relays only (never the user's outbox) and returns the signed event.
 */
export function nappletSigner(outbox: NappletOutbox, identity: NappletIdentity, server: ServerRef): ProofSigner {
  return {
    getPublicKey: () => identity.getPublicKey(),
    async signEvent(template) {
      const result = await outbox.publish(template, { toOutbox: false, relays: server.relays });
      if (!result.event)
        throw Error(result.error ? `The shell did not sign: ${result.error}` : 'The shell did not sign');
      return result.event;
    },
  };
}

/** Options for `nappletUploader`. */
export interface NappletUploaderOptions {
  /** How often to ask about an unfinished upload, in milliseconds; 1000 by default. */
  pollMs?: number;
}

/** A `BlobUploader` through the shell's NAP-UPLOAD, which picks the file host and signs for it. */
export function nappletUploader(upload: NappletUpload, { pollMs = 1000 }: NappletUploaderOptions = {}): BlobUploader {
  return {
    async upload(ciphertext, sha256, onProgress): Promise<BlobLocations> {
      onProgress?.(0, 'Uploading');
      let result: NappletUploadResult = await upload.upload({
        data: new Blob([ciphertext]),
        mimeType: 'application/octet-stream',
        noTransform: true,
      });
      // Large uploads come back `pending`/`uploading`; follow them until they settle.
      while (result.ok && (result.status === 'pending' || result.status === 'uploading')) {
        await new Promise((resolve) => setTimeout(resolve, pollMs));
        const status = await upload.status(result.uploadId);
        if (status.bytesTotal) onProgress?.((status.bytesSent ?? 0) / status.bytesTotal, 'Uploading');
        result = status;
      }
      if (!result.ok || result.status !== 'complete')
        throw Error(
          `The upload ${result.status === 'cancelled' ? 'was cancelled' : `failed${result.error ? `: ${result.error}` : ''}`}`,
        );
      if (result.sha256 && result.sha256 !== sha256)
        throw Error('The file host changed the upload, so it cannot be printed');
      onProgress?.(1, 'Uploaded');
      const urls = [result.url, ...(result.fallbackUrls ?? [])].filter((u): u is string => !!u);
      return { urls, blossom: result.rail === 'blossom' };
    },
  };
}
