/**
 * A `BlobUploader` for Blossom servers (through `blossom-client-sdk`). Large
 * documents travel as an AES-GCM encrypted blob on the user's Blossom servers;
 * the print server gets the key over the encrypted CVM channel and the file
 * hosts only ever see ciphertext.
 *
 * @example
 * ```ts
 * import { blossomUploader } from "@print-portal/client/blossom";
 *
 * const uploader = blossomUploader({ servers: ["https://blossom.primal.net"], signer });
 * await client.print(doc, { printer: "office", uploader });
 * ```
 *
 * @module
 */
import { multiServerUpload } from 'blossom-client-sdk/actions/multi-server';
import { createUploadAuth } from 'blossom-client-sdk/auth';
import type { BlobRef } from './blob.ts';
import type { EventTemplate, SignedEvent } from './client.ts';
import { uploadBlob, type BlobLocations, type BlobUploader } from './print.ts';

/** Signs the BUD-02 upload authorization; any Nostr signer fits. */
export interface BlobSigner {
  /** Sign an event as the user. */
  signEvent(template: EventTemplate): Promise<SignedEvent>;
}

/** Options for `blossomUploader`. */
export interface BlossomUploaderOptions {
  /** Blossom server URLs, e.g. the user's kind-10063 list. */
  servers: string[];
  /** Signs the BUD-02 upload authorization (kind 24242). */
  signer: BlobSigner;
  /** Hears each server's failure; `console.warn` by default. */
  onError?: (server: string, error: unknown) => void;
}

/** A `BlobUploader` that puts the ciphertext on every given Blossom server. */
export function blossomUploader({ servers, signer, onError }: BlossomUploaderOptions): BlobUploader {
  return {
    async upload(ciphertext, sha256, onProgress): Promise<BlobLocations> {
      const blob = new Blob([ciphertext], { type: 'application/octet-stream' });
      let finished = 0;
      const results = await multiServerUpload(servers, blob, {
        onAuth: (_server, hash) => createUploadAuth((draft) => signer.signEvent(draft), hash),
        onStart: (server) => onProgress?.(finished / servers.length, `Uploading to ${new URL(server).host}`),
        onUpload: () => onProgress?.(++finished / servers.length, 'Uploaded'),
        onError: (server, _sha, _blob, error) =>
          onError ? onError(server, error) : console.warn(`Blossom upload to ${server} failed`, error),
      });
      const urls = [...results.values()]
        .filter((b) => b.sha256 === sha256)
        .map((b) => b.url)
        .filter((u) => u.startsWith('https://'));
      if (!urls.length) throw Error('No Blossom server accepted the upload');
      return { urls, blossom: true };
    },
  };
}

/** Encrypt `bytes`, upload the ciphertext to `servers`, and describe where the print server finds it. */
export function uploadEncrypted(
  bytes: Uint8Array<ArrayBuffer>,
  user: string,
  servers: string[],
  signer: BlobSigner,
  onProgress: (share: number, note: string) => void,
): Promise<BlobRef> {
  return uploadBlob(bytes, blossomUploader({ servers, signer }), user, onProgress);
}
