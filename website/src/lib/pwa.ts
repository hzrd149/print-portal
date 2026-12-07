// Service worker updates without breaking an open tab. A new worker waits
// until the user accepts the "new version" toast: activating it removes the
// old build's chunks from the cache, which a running tab may still import
// lazily. The prompt waits while the tray is sending, and accepting it posts
// SKIP_WAITING and reloads once the new worker takes over.
import { toast } from 'sonner';

/** What the prompt needs to know about the send queue. */
export interface BusyQueue {
  readonly busy: boolean;
  subscribe(listener: () => void): () => void;
}

/** Call `show` now, or once `queue` stops being busy. */
export function whenIdle(queue: BusyQueue, show: () => void) {
  if (!queue.busy) {
    show();
    return;
  }
  const stop = queue.subscribe(() => {
    if (queue.busy) return;
    stop();
    show();
  });
}

/** Offer the waiting version; `update` activates it and reloads. */
export function promptUpdate(queue: BusyQueue, update: () => Promise<void>) {
  whenIdle(queue, () =>
    toast('A new version is ready', {
      id: 'app-update',
      duration: Infinity,
      action: { label: 'Reload', onClick: () => void update() },
    }),
  );
}

const PRELOAD_KEY = 'print-portal-web:preload-reload';

/**
 * Reload once when a lazily loaded chunk is gone (a deploy replaced it). A
 * second failure within a minute is left to the error screen, so a broken
 * deploy cannot loop.
 */
export function reloadOnPreloadError(target: Window = window, storage: Storage = sessionStorage, now = Date.now) {
  target.addEventListener('vite:preloadError', (event) => {
    const last = Number(storage.getItem(PRELOAD_KEY) ?? 0);
    if (now() - last < 60_000) return;
    storage.setItem(PRELOAD_KEY, String(now()));
    event.preventDefault();
    target.location.reload();
  });
}
