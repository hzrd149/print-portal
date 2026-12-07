import { createContext, onMount } from 'svelte';
import { storage } from '@napplet/sdk';
import { runtimeHasDomain } from './domain-availability.js';
import { isDimension, type MediaDimensions } from './print-options.js';

type Preset = { name: string; size: MediaDimensions };
interface PaperPresets {
  readonly list: Preset[];
  readonly ready: boolean;
  save(name: string, size: MediaDimensions): Promise<void>;
}
export const [getPaperPresets, setPaperPresets] = createContext<PaperPresets>();

/** Both pickers share named sizes. Without NAP-STORAGE they last for this session. */
export function providePaperPresets(user: string) {
  let list = $state.raw<Preset[]>([]);
  let ready = $state(false);
  const key = `paper-sizes:${user}`;
  const persist = runtimeHasDomain('storage');
  onMount(() => {
    async function load() {
      try {
        const entries: unknown = persist && JSON.parse((await storage.getItem(key)) ?? '[]');
        if (Array.isArray(entries))
          list = entries
            .filter((p) => typeof p?.name === 'string' && isDimension(p.size?.x) && isDimension(p.size?.y))
            .slice(0, 50);
      } catch {
        /* An unavailable store still allows session presets. */
      } finally {
        ready = true;
      }
    }
    void load();
  });
  setPaperPresets({
    get list() {
      return list;
    },
    get ready() {
      return ready;
    },
    async save(name, size) {
      const next = [{ name, size: { ...size } }, ...list.filter((p) => p.name !== name)].slice(0, 50);
      ready = false;
      try {
        if (persist) await storage.setItem(key, JSON.stringify(next));
        list = next;
      } finally {
        ready = true;
      }
    },
  });
}
