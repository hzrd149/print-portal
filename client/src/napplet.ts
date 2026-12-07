// Napplet adapters: the shell's NAP-CVM, NAP-OUTBOX, NAP-IDENTITY and
// NAP-UPLOAD domains as a print portal `Transport`, `ProofSigner` and
// `BlobUploader`. Structural types only: pass the `@napplet/sdk` objects
// (`cvm`, `outbox`, `identity`, `upload`); this module never imports them.
import type { ProofSigner, SignedEvent, EventTemplate, ToolCallResult, Transport } from './client.ts';
import type { BlobLocations, BlobUploader } from './print.ts';
import type { ServerRef } from './protocol.ts';

/** The part of NAP-CVM (`cvm` from `@napplet/sdk`) the transport uses. */
export interface NappletCvm {
  callTool(
    server: ServerRef,
    name: string,
    args?: Record<string, unknown>,
    options?: { timeoutMs?: number; initialize?: boolean; payment?: 'deny' | 'prompt' | 'allow' },
  ): Promise<ToolCallResult>;
}

/** The part of NAP-IDENTITY (`identity`) the adapters use. */
export interface NappletIdentity {
  getPublicKey(): Promise<string>;
}

/** The part of NAP-OUTBOX (`outbox`) the signer uses. */
export interface NappletOutbox {
  publish(
    template: EventTemplate,
    options?: { relays?: string[]; toOutbox?: boolean },
  ): Promise<{ ok: boolean; event?: SignedEvent; error?: string }>;
}

/** An upload's state as NAP-UPLOAD reports it. */
export interface NappletUploadResult {
  ok: boolean;
  uploadId: string;
  status: string;
  rail: string;
  url?: string;
  fallbackUrls?: string[];
  sha256?: string;
  error?: string;
}

/** The part of NAP-UPLOAD (`upload`) the uploader uses. */
export interface NappletUpload {
  upload(request: { data: Blob | ArrayBuffer; mimeType?: string; noTransform?: boolean }): Promise<NappletUploadResult>;
  status(uploadId: string): Promise<NappletUploadResult & { bytesSent?: number; bytesTotal?: number }>;
}

export interface NappletTransportOptions {
  cvm: NappletCvm;
  /** With `user`, every call first checks the shell still has that user signed in. */
  identity?: NappletIdentity;
  /** The hex pubkey the napplet signed in as. */
  user?: string;
}

/**
 * Tool calls through the shell's NAP-CVM. The shell owns the session key, so
 * the transport has no `session` and `login` skips that check. The first call
 * asks the shell to initialize the MCP session; payments are always denied.
 */
export function nappletTransport({ cvm, identity, user }: NappletTransportOptions, server: ServerRef): Transport {
  let initialized = false;
  return {
    async call(name, args, { timeoutMs }) {
      if (identity && user && (await identity.getPublicKey()) !== user)
        throw Error('Shell identity changed; reconnect');
      const result = await cvm.callTool(server, name, args, {
        initialize: !initialized,
        payment: 'deny',
        timeoutMs,
      });
      initialized = true;
      return result;
    },
  };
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
