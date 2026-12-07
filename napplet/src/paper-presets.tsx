import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { storage } from '@napplet/sdk';
import { runtimeHasDomain } from './domain-availability.js';
import { isDimension, type MediaDimensions } from '@print-portal/client/print-options';

type Preset = { name: string; size: MediaDimensions };
interface PaperPresets {
  readonly list: Preset[];
  readonly ready: boolean;
  save(name: string, size: MediaDimensions): Promise<void>;
}

const Context = createContext<PaperPresets | null>(null);

/** Named paper sizes both pickers share. */
export function usePaperPresets(): PaperPresets {
  const presets = use(Context);
  if (!presets) throw Error('usePaperPresets needs a PaperPresetsProvider');
  return presets;
}

/** Both pickers share named sizes. Without NAP-STORAGE they last for this session. */
export function PaperPresetsProvider({ user, children }: { user: string; children: ReactNode }) {
  const [list, setList] = useState<Preset[]>([]);
  const [ready, setReady] = useState(false);
  const key = `paper-sizes:${user}`;
  const persist = runtimeHasDomain('storage');
  useEffect(() => {
    let live = true;
    async function load() {
      try {
        const entries: unknown = persist && JSON.parse((await storage.getItem(key)) ?? '[]');
        if (live && Array.isArray(entries))
          setList(
            entries
              .filter((p) => typeof p?.name === 'string' && isDimension(p.size?.x) && isDimension(p.size?.y))
              .slice(0, 50),
          );
      } catch {
        /* An unavailable store still allows session presets. */
      } finally {
        if (live) setReady(true);
      }
    }
    void load();
    return () => {
      live = false;
    };
  }, [key, persist]);
  async function save(name: string, size: MediaDimensions) {
    const next = [{ name, size: { ...size } }, ...list.filter((p) => p.name !== name)].slice(0, 50);
    setReady(false);
    try {
      if (persist) await storage.setItem(key, JSON.stringify(next));
      setList(next);
    } finally {
      setReady(true);
    }
  }
  return <Context value={{ list, ready, save }}>{children}</Context>;
}
