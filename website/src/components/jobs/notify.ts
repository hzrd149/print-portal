// The "Notify me" preference: whether finished jobs also raise a browser
// notification. Kept in localStorage; the browser permission is asked only
// from a click on the toggle.
import { useSyncExternalStore } from 'react';

const KEY = 'print-portal-web:notify';
const listeners = new Set<() => void>();
let version = 0;

const changed = () => {
  version++;
  for (const l of listeners) l();
};

export const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;

export function notifyPermission(): NotificationPermission | 'unsupported' {
  return notificationsSupported() ? Notification.permission : 'unsupported';
}

/** The stored preference (true only when the user turned it on). */
export function notifyWanted(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

/** Whether a finished job should raise a browser notification now. */
export const shouldNotify = () => notifyWanted() && notifyPermission() === 'granted';

/**
 * Turn notifications on or off. Turning them on asks for permission when the
 * browser has not been asked yet, so call it from a click. Resolves to whether
 * they are on afterwards.
 */
export async function setNotify(on: boolean): Promise<boolean> {
  if (on && notificationsSupported() && Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch {
      // Older browsers only take a callback; treat it as not granted.
    }
  }
  const granted = notifyPermission() === 'granted';
  localStorage.setItem(KEY, on && granted ? 'on' : 'off');
  changed();
  return on && granted;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) changed();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** The preference and the browser permission, re-rendered when either toggle changes it. */
export function useNotifyPreference() {
  const snapshot = useSyncExternalStore(subscribe, () => `${version}|${notifyWanted()}|${notifyPermission()}`);
  const [, wanted, permission] = snapshot.split('|') as [string, string, NotificationPermission | 'unsupported'];
  return { enabled: wanted === 'true' && permission === 'granted', permission, setNotify };
}
