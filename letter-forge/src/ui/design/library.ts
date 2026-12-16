// The user's decoration collection for the UI: read once from NAP-STORAGE
// and shared by every component that shows or adds decorations, so the
// palette, the canvas's drops and the inspector agree without re-reading.
import { useEffect, useState } from 'react';
import { createLibrary, type Decoration, type Library } from '../../decorations.ts';
import { ART_ASSET } from '../../model.ts';
import { sdkStore, storageAvailable } from '../../storage.ts';

let library: Library | null = null;
let cached: Decoration[] | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<(list: Decoration[]) => void>();

/** Swap the store (tests use a memory store). */
export function setLibrary(next: Library | null) {
  library = next;
  cached = null;
  loading = null;
}

function lib(): Library | null {
  if (library) return library;
  if (!storageAvailable()) return null;
  return (library = createLibrary(sdkStore));
}

function publish(list: Decoration[]) {
  cached = list;
  for (const l of listeners) l(list);
}

function load(): Promise<void> {
  const l = lib();
  if (!l) return Promise.resolve();
  loading ??= l
    .list()
    .then(publish)
    .catch((e: unknown) => console.warn('Could not read your decorations', e));
  return loading;
}

export interface Decorations {
  /** Null until read, or without storage. */
  list: Decoration[] | null;
  /** Whether decorations can be kept at all (the shell offers NAP-STORAGE). */
  available: boolean;
  /** Import SVG files; returns the decorations kept (or already there) and throws the first file's error when none could be. */
  add(files: File[]): Promise<{ added: Decoration[]; errors: string[] }>;
  remove(id: string): Promise<void>;
  rename(id: string, name: string): Promise<void>;
}

export function useDecorations(): Decorations {
  const [list, setList] = useState<Decoration[] | null>(cached);
  useEffect(() => {
    listeners.add(setList);
    if (cached) setList(cached);
    void load();
    return () => {
      listeners.delete(setList);
    };
  }, []);
  const l = lib();
  const refresh = async () => {
    if (l) publish(await l.list());
  };
  return {
    list,
    available: Boolean(l),
    async add(files) {
      if (!l) throw Error('This shell offers no storage, so decorations cannot be kept');
      const added: Decoration[] = [];
      const errors: string[] = [];
      for (const file of files) {
        try {
          if (file.size > 512 * 1024) throw Error('This SVG is too large');
          added.push(await l.add(file.name, await readText(file)));
        } catch (e) {
          errors.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      await refresh();
      return { added, errors };
    },
    async remove(id) {
      if (!l) return;
      await l.remove(id);
      await refresh();
    },
    async rename(id, name) {
      if (!l) return;
      await l.rename(id, name);
      await refresh();
    },
  };
}

/** The kept decoration an `asset:` art id points at, from the collection as last read. */
export function decorationForArt(art: string): Decoration | undefined {
  if (!art.startsWith(ART_ASSET) || !cached) return undefined;
  const id = art.slice(ART_ASSET.length);
  return cached.find((d) => d.id === id);
}

/** A file's text (FileReader where `Blob.text` is missing, as in older engines and some test DOMs). */
function readText(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? Error('Could not read the file'));
    reader.readAsText(file);
  });
}
