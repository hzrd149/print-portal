// The user's own decorations: small SVGs collected once and reused across
// letters. They live in NAP-STORAGE under one key, apart from the drafts, as
// sanitized SVG (svg-import.ts turns any upload into plain paths, so nothing
// but shapes and colours is ever kept). Putting one on a letter copies it into
// the letter's assets, so a letter keeps its decorations even after they are
// removed from the collection. Pure apart from the store it is given.
import { ART_ASSET, SVG_MIME, type ArtElement, type Asset } from './model.ts';
import { importSvg, vectorToSvg } from './svg-import.ts';
import { utf8ToBase64 } from './vector-assets.ts';
import { sha256Hex } from './images.ts';
import { StorageFullError, type KeyValueStore } from './storage.ts';

export interface Decoration {
  /** The SHA-256 of the sanitized SVG's UTF-8 bytes: also its asset id in a letter, as for every asset. */
  id: string;
  name: string;
  /** The sanitized SVG. */
  svg: string;
  /** Its viewBox size, in its own units. */
  width: number;
  height: number;
  /** Unix ms. */
  added: number;
}

const KEY = 'decorations';
/** One decoration, sanitized: small enough that a collection fits beside the drafts. */
export const MAX_DECORATION_CHARS = 32 * 1024;
/** The whole collection: NAP-STORAGE holds about 512 KiB for everything. */
export const MAX_LIBRARY_CHARS = 192 * 1024;
const MAX_NAME = 80;

export interface Library {
  list(): Promise<Decoration[]>;
  /** Import an SVG file's text; an identical decoration already kept is returned instead of a copy. */
  add(name: string, source: string): Promise<Decoration>;
  remove(id: string): Promise<void>;
  rename(id: string, name: string): Promise<void>;
}

/** Turn an SVG upload into a decoration, or throw a readable error. */
export async function decorationFrom(name: string, source: string, now = Date.now()): Promise<Decoration> {
  const vector = importSvg(source);
  const svg = vectorToSvg(vector);
  if (svg.length > MAX_DECORATION_CHARS)
    throw Error(`This SVG is too detailed to keep (${Math.round(svg.length / 1024)} KiB of shapes, at most ${MAX_DECORATION_CHARS / 1024} KiB)`);
  const id = await sha256Hex(new TextEncoder().encode(svg));
  return { id, name: cleanName(name), svg, width: vector.width, height: vector.height, added: now };
}

function cleanName(name: string): string {
  const base = name.replace(/\.svg$/i, '').replace(/[\u0000-\u001f]+/g, ' ').trim();
  return (base || 'Decoration').slice(0, MAX_NAME);
}

function valid(v: unknown): v is Decoration {
  if (!v || typeof v !== 'object') return false;
  const d = v as Record<string, unknown>;
  return (
    typeof d.id === 'string' &&
    /^[0-9a-f]{64}$/.test(d.id) &&
    typeof d.name === 'string' &&
    d.name.length <= MAX_NAME &&
    typeof d.svg === 'string' &&
    d.svg.length <= MAX_DECORATION_CHARS &&
    typeof d.width === 'number' &&
    d.width > 0 &&
    typeof d.height === 'number' &&
    d.height > 0 &&
    typeof d.added === 'number'
  );
}

export function createLibrary(kv: KeyValueStore): Library {
  // One write at a time, so two quick uploads cannot drop each other.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  };

  async function read(): Promise<Decoration[]> {
    const raw = await kv.getItem(KEY);
    if (!raw) return [];
    try {
      const list: unknown = JSON.parse(raw);
      return Array.isArray(list) ? list.filter(valid) : [];
    } catch {
      return [];
    }
  }

  async function write(list: Decoration[]) {
    const text = JSON.stringify(list);
    if (text.length > MAX_LIBRARY_CHARS)
      throw Error('Your decorations are full: remove some before adding more');
    try {
      await kv.setItem(KEY, text);
    } catch (e) {
      if (/quota|storage limit|too large|full/i.test(e instanceof Error ? e.message : String(e)))
        throw new StorageFullError({ cause: e });
      throw e;
    }
  }

  return {
    list: () => serial(read),
    add: (name, source) =>
      serial(async () => {
        const made = await decorationFrom(name, source);
        const list = await read();
        const same = list.find((d) => d.id === made.id);
        if (same) return same;
        await write([made, ...list]);
        return made;
      }),
    remove: (id) => serial(async () => write((await read()).filter((d) => d.id !== id))),
    rename: (id, name) =>
      serial(async () => write((await read()).map((d) => (d.id === id ? { ...d, name: cleanName(name) } : d)))),
  };
}

// ---------------------------------------------------------------------------
// Into a letter

/** The letter asset for a decoration: keyed by its hash, so using it twice in a letter stores it once. */
export function decorationAsset(d: Decoration): Asset {
  return { id: d.id, mime: SVG_MIME, data: utf8ToBase64(d.svg), width: d.width, height: d.height, name: d.name };
}

/** What a palette click adds: the decoration, its own colours kept. */
export function decorationElement(d: Decoration): Pick<ArtElement, 'kind' | 'art' | 'color'> {
  return { kind: 'art', art: ART_ASSET + decorationAsset(d).id, color: '#1f2328' };
}
