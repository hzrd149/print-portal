import { useSyncExternalStore } from 'react';

function subscribe(listener: () => void) {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}

/** Whether the tab is visible; polling slows down while it is hidden. */
export function useDocumentVisible() {
  return useSyncExternalStore(subscribe, () => document.visibilityState !== 'hidden');
}

/** How often to ask a server about an unfinished job. */
export const pollInterval = (visible: boolean) => (visible ? 4_000 : 30_000);
