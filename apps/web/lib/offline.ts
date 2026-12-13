// M4.6 (ADR 0041): what the installable app shows without a network. Only the closet as last seen
// online (titles, colours, categories, public product images); never a
// try-on, a shopper photo or a signed URL. Cleared on sign-out, with the service worker's pages.

const PREFIX = 'stylist.offline.';

export interface Saved<T> {
  at: number;
  value: T;
}

export function saveOffline(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), value }));
  } catch {
    // Storage full or blocked: the page just has no offline copy.
  }
}

export function loadOffline<T>(key: string): Saved<T> | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as Saved<T>) : null;
  } catch {
    return null;
  }
}

/** Sign-out: forget every offline copy on this device. */
export function clearOffline(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(PREFIX)) window.localStorage.removeItem(key);
    }
  } catch {
    // Nothing stored.
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.controller?.postMessage('signed-out');
}
