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
import { BunkerSigner, parseBunkerInput, type BunkerPointer } from 'nostr-tools/nip46';
import type { ProofSigner } from '@print-portal/client/cvm';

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
  bunker?: BunkerPointer;
  pubkey: string;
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
  readonly pubkey: string;

  private constructor(private readonly credential: Credential) {
    if (!/^[0-9a-f]{64}$/.test(credential.pubkey)) throw Error('Invalid gateway public key');
    const bytes = secretBytes(credential.key);
    if (credential.bunker) {
      const bunker = BunkerSigner.fromBunker(bytes, credential.bunker);
      this.bunker = bunker;
      this.signer = {
        getPublicKey: async () => {
          if ((await bunker.getPublicKey()) !== this.pubkey) throw Error('Remote signer identity changed');
          return this.pubkey;
        },
        signEvent: async (draft) => {
          const event = await bunker.signEvent(draft);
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
    if (!value.startsWith('bunker://')) return Identity.local(value);
    const pointer = await parseBunkerInput(value);
    if (!pointer || !pointer.relays.length) throw Error('Invalid bunker address');
    const key = generateSecretKey();
    const signer = BunkerSigner.fromBunker(key, pointer);
    try {
      await signer.connect({ name: 'Print Portal Gateway' });
      const pubkey = await signer.getPublicKey();
      return new Identity({ key: nsecEncode(key), pubkey, bunker: { ...pointer, secret: null } });
    } catch {
      throw Error('Could not authorize the remote signer');
    } finally {
      await signer.close();
    }
  }

  save(path: string) {
    writePrivate(path, JSON.stringify(this.credential));
  }
  async close() {
    await this.bunker?.close();
  }
}
