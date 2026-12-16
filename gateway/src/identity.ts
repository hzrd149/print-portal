import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { decode, nsecEncode } from 'nostr-tools/nip19';
import { BunkerSigner, createNostrConnectURI, parseBunkerInput, type BunkerPointer } from 'nostr-tools/nip46';
import { SimplePool } from 'nostr-tools/pool';
import { bytesToHex, hexToBytes, isHex32 } from 'nostr-tools/utils';
import { decodeNbunksec, encodeNbunksec } from 'applesauce-signers/helpers/nbunksec';
import type { ProofSigner } from '@print-portal/client';
import { AUTHORIZATION_KIND, PROOF_KIND } from '@print-portal/client/protocol';

export function privateDir(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.() || stat.mode & 0o077)
    throw Error(`Expected a private, owner-only directory: ${path}`);
}

export function writePrivate(path: string, bytes: Uint8Array | string) {
  const tmp = `${path}.tmp`;
  const fd = openSync(tmp, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, bytes);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, path);
    const dir = openSync(dirname(path), 'r');
    try {
      fsyncSync(dir);
    } finally {
      closeSync(dir);
    }
  } finally {
    rmSync(tmp, { force: true });
  }
}

interface Credential {
  key: string;
  // Older gateway releases stored the client nsec and bunker pointer separately.
  bunker?: BunkerPointer;
  pubkey: string;
}

function remoteSession(value: string) {
  try {
    const { pubkey, local_key, relays, secret } = decodeNbunksec(value);
    if (
      !isHex32(pubkey) ||
      !isHex32(local_key) ||
      !relays.length ||
      !relays.every((relay) => ['ws:', 'wss:'].includes(new URL(relay).protocol))
    )
      throw Error();
    return { bytes: hexToBytes(local_key), pointer: { pubkey, relays, secret: secret ?? null } };
  } catch {
    throw Error('Invalid gateway remote signing credential');
  }
}

function encodeSession(bytes: Uint8Array, pointer: BunkerPointer) {
  if (pointer.relays.some((relay) => Buffer.byteLength(relay) > 255))
    throw Error('Remote signer relay URL is too long');
  return encodeNbunksec({ pubkey: pointer.pubkey, local_key: bytesToHex(bytes), relays: pointer.relays });
}

/** The URI is shown only to the operator. The reusable client credential stays in memory until confirmed. */
export function startPairing(signal: AbortSignal) {
  const key = generateSecretKey();
  const pool = new SimplePool();
  const uri = createNostrConnectURI({
    clientPubkey: getPublicKey(key),
    relays: ['wss://bucket.coracle.social'],
    name: 'Print Portal Gateway',
    // CEP-75 authorization, the legacy login proof and Blossom authorization for large documents.
    perms: ['get_public_key', `sign_event:${AUTHORIZATION_KIND}`, `sign_event:${PROOF_KIND}`, 'sign_event:24242'],
    secret: crypto.randomUUID(),
  });
  const credential = BunkerSigner.fromURI(key, uri, { pool, skipSwitchRelays: true }, signal)
    .then(async (signer) => {
      try {
        return encodeSession(key, signer.bp);
      } finally {
        await signer.close();
      }
    })
    .finally(() => pool.destroy());
  return { uri, credential };
}

function secretBytes(value: string) {
  try {
    const result = decode(value);
    if (result.type === 'nsec') return result.data;
  } catch {
    /* Never include an invalid signing secret in an error. */
  }
  throw Error('Invalid gateway signing credential');
}

export class Identity {
  readonly signer: ProofSigner;
  private readonly bunker?: BunkerSigner;
  private readonly pool?: SimplePool;
  readonly pubkey: string;

  private constructor(private readonly credential: Credential) {
    if (!/^[0-9a-f]{64}$/.test(credential.pubkey)) throw Error('Invalid gateway public key');
    const remote = credential.key.startsWith('nbunksec1') ? remoteSession(credential.key) : undefined;
    const bytes = remote?.bytes ?? secretBytes(credential.key);
    const pointer = remote?.pointer ?? credential.bunker;
    if (pointer) {
      this.pool = new SimplePool();
      const bunker = BunkerSigner.fromBunker(bytes, pointer, { pool: this.pool });
      this.bunker = bunker;
      this.signer = {
        getPublicKey: async () => {
          const pubkey = await bunker.getPublicKey().catch(() => {
            throw Error('Remote signer unavailable');
          });
          if (pubkey !== this.pubkey) throw Error('Remote signer identity changed');
          return this.pubkey;
        },
        signEvent: async (draft) => {
          const event = await bunker.signEvent(draft).catch(() => {
            throw Error('Remote signature failed');
          });
          if (event.pubkey !== this.pubkey) throw Error('Remote signer identity changed');
          return event;
        },
      };
    } else {
      if (getPublicKey(bytes) !== credential.pubkey) throw Error('Gateway identity does not match its key');
      this.signer = { getPublicKey: async () => this.pubkey, signEvent: async (draft) => finalizeEvent(draft, bytes) };
    }
    this.pubkey = credential.pubkey;
  }

  static load(path: string) {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid?.() || stat.mode & 0o077)
      throw Error('Gateway credential must be a private, owner-only file');
    try {
      return new Identity(JSON.parse(readFileSync(path, 'utf8')));
    } catch {
      throw Error('Unreadable gateway credential');
    }
  }

  static local(key: string = nsecEncode(generateSecretKey())) {
    return new Identity({ key, pubkey: getPublicKey(secretBytes(key)) });
  }

  static async imported(value: string) {
    const remote = value.startsWith('nbunksec1') ? remoteSession(value) : undefined;
    if (!remote && !value.startsWith('bunker://')) return Identity.local(value);
    const pointer = remote?.pointer ?? (await parseBunkerInput(value));
    if (!pointer || !pointer.relays.length) throw Error('Invalid bunker address');
    const key = remote?.bytes ?? generateSecretKey();
    const pool = new SimplePool();
    const signer = BunkerSigner.fromBunker(key, pointer, { pool });
    try {
      if (!remote || pointer.secret) await signer.connect({ name: 'Print Portal Gateway' });
      const pubkey = await signer.getPublicKey();
      return new Identity({ key: encodeSession(key, pointer), pubkey });
    } catch {
      throw Error('Could not authorize the remote signer');
    } finally {
      await signer.close();
      pool.destroy();
    }
  }

  save(path: string) {
    writePrivate(path, JSON.stringify(this.credential));
  }
  async close() {
    await this.bunker?.close();
    this.pool?.destroy();
  }
}
