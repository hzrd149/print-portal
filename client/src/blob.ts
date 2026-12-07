/**
 * Large documents travel as an encrypted blob on a file host (Blossom or NIP-96)
 * instead of in chunks over ContextVM. BUD-10 `blossom:` URIs and the
 * AES-256-GCM document encryption, shared by clients and the server. Pure:
 * WebCrypto only.
 *
 * @example
 * ```ts
 * import { decryptDocument, encryptDocument } from "@print-portal/client/blob";
 *
 * const sealed = await encryptDocument(new TextEncoder().encode("hello"));
 * const plain = await decryptDocument(sealed.ciphertext, sealed.key, sealed.iv);
 * ```
 *
 * @module
 */

/** Where the server can download a document's ciphertext, and how to decrypt it. */
export interface BlobRef {
  /** `https://…` URLs or BUD-10 `blossom:` URIs, tried in order. */
  urls: string[];
  /** SHA-256 of the ciphertext (the Blossom blob id), lowercase hex. */
  sha256: string;
  /** AES-256-GCM key, lowercase hex (32 bytes). */
  key: string;
  /** AES-GCM nonce, lowercase hex (12 bytes). */
  iv: string;
}

/** AES-GCM appends a 16-byte authentication tag to the ciphertext. */
export const TAG_BYTES = 16;

/** A parsed BUD-10 `blossom:` URI. */
export interface BlossomUri {
  /** SHA-256 of the blob, lowercase hex. */
  sha256: string;
  /** Extension without the dot; empty when the URI has none. */
  extension: string;
  /** `xs` server hints, as https origins. */
  servers: string[];
  /** `as` author pubkeys (hex) whose BUD-03 server lists may hold the blob. */
  authors: string[];
  /** The ciphertext size in bytes (`sz`), when given. */
  size?: number;
}

const HEX64 = /^[0-9a-f]{64}$/;

/** A server hint as an https origin; BUD-10 allows a bare domain or a full URL. */
function serverOrigin(hint: string): string | null {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(hint) ? hint : `https://${hint}`);
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

/** Parse a BUD-10 URI: `blossom:<sha256>[.<ext>]?xs=<server>&as=<pubkey>&sz=<bytes>`. */
export function parseBlossomUri(uri: string): BlossomUri | null {
  const match = /^blossom:([0-9a-fA-F]{64})(?:\.([A-Za-z0-9]{1,16}))?(?:\?(.*))?$/.exec(uri);
  if (!match) return null;
  const params = new URLSearchParams(match[3] ?? '');
  const servers = params
    .getAll('xs')
    .map(serverOrigin)
    .filter((s): s is string => !!s);
  const authors = params
    .getAll('as')
    .map((a) => a.toLowerCase())
    .filter((a) => HEX64.test(a));
  const sz = params.get('sz');
  const size = sz && /^\d{1,15}$/.test(sz) ? Number(sz) : undefined;
  return { sha256: match[1].toLowerCase(), extension: match[2]?.toLowerCase() ?? '', servers, authors, size };
}

/** Build a BUD-10 `blossom:` URI; the inverse of `parseBlossomUri`. */
export function formatBlossomUri(blob: BlossomUri): string {
  const params = new URLSearchParams();
  for (const server of blob.servers) params.append('xs', new URL(server).host);
  for (const author of blob.authors) params.append('as', author);
  if (blob.size !== undefined) params.append('sz', String(blob.size));
  const query = params.toString();
  return `blossom:${blob.sha256}${blob.extension ? `.${blob.extension}` : ''}${query ? `?${query}` : ''}`;
}

/** The download URL for a blob on one Blossom server (BUD-01 `GET /<sha256>[.ext]`). */
export const blossomUrl = (server: string, sha256: string, extension = ''): string =>
  `${server}/${sha256}${extension ? `.${extension}` : ''}`;

/** Lowercase hex of `bytes`. */
export const toHex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** Bytes from lowercase hex; throws on odd length or other characters. */
export function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  if (hex.length % 2 || !/^[0-9a-f]*$/.test(hex)) throw Error('Invalid hex');
  return Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
}

/** SHA-256 of `bytes`, lowercase hex (WebCrypto). */
export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

/** An encrypted document, as `encryptDocument` returns it. */
export interface EncryptedDocument {
  /** AES-GCM ciphertext with its 16-byte tag appended. */
  ciphertext: Uint8Array<ArrayBuffer>;
  /** AES-256-GCM key, lowercase hex. */
  key: string;
  /** AES-GCM nonce, lowercase hex. */
  iv: string;
  /** SHA-256 of the ciphertext, lowercase hex. */
  sha256: string;
}

/** Encrypt a document with a fresh AES-256-GCM key, so the file host only ever sees ciphertext. */
export async function encryptDocument(bytes: Uint8Array<ArrayBuffer>): Promise<EncryptedDocument> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  return { ciphertext, key: toHex(raw), iv: toHex(iv), sha256: await sha256Hex(ciphertext) };
}

/** Decrypt a document; throws when the key, nonce or ciphertext is wrong. */
export async function decryptDocument(
  ciphertext: Uint8Array<ArrayBuffer>,
  keyHex: string,
  ivHex: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', fromHex(keyHex), 'AES-GCM', false, ['decrypt']);
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromHex(ivHex) }, key, ciphertext));
  } catch {
    throw Error('Could not decrypt the document');
  }
}
