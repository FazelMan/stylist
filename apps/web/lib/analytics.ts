// Storefront view events (M1.13 task 2, docs/06 §6, Q164). Only the allow-listed client events go
// out, in batches, with a random per-tab session id from sessionStorage: no cookie, no phone, no
// free text. Sending never blocks the page and a failure is dropped.
import { type CLIENT_EVENT_NAMES, analyticsEndpoints } from '@stylist/contracts';

export type ClientEventName = (typeof CLIENT_EVENT_NAMES)[number];
interface QueuedEvent {
  name: ClientEventName;
  shopSlug: string;
  props: Record<string, string>;
}

const SESSION_KEY = 'stylist.analytics.sid';
const FLUSH_MS = 2_000;
const MAX_BATCH = 20;
const queue: QueuedEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

/** The tab's random analytics session id (also the key of the M2.8 photo-order group). */
export function sessionId(): string {
  try {
    const known = sessionStorage.getItem(SESSION_KEY);
    if (known) return known;
    const fresh = crypto.randomUUID().replaceAll('-', '');
    sessionStorage.setItem(SESSION_KEY, fresh);
    return fresh;
  } catch {
    // Storage blocked: one id per page load.
    return crypto.randomUUID().replaceAll('-', '');
  }
}

const DEVICE_KEY = 'stylist.ab.device';

/**
 * M3.3 (ADR 0031): a random id kept on this device (localStorage), so a shopper stays in one
 * size-advice test group across tabs and visits. No cookie and never sent except as the group.
 */
export function deviceId(): string {
  try {
    const known = localStorage.getItem(DEVICE_KEY);
    if (known) return known;
    const fresh = crypto.randomUUID().replaceAll('-', '');
    localStorage.setItem(DEVICE_KEY, fresh);
    return fresh;
  } catch {
    return sessionId();
  }
}

export function flush(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  while (queue.length > 0) {
    const events = queue.splice(0, MAX_BATCH);
    const body = JSON.stringify({ sessionId: sessionId(), events });
    const url = analyticsEndpoints.events.path;
    const sent =
      typeof navigator.sendBeacon === 'function' &&
      navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }));
    if (!sent) {
      void fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => undefined);
    }
  }
}

export function track(
  name: ClientEventName,
  shopSlug: string,
  props: Record<string, string> = {},
): void {
  if (typeof window === 'undefined') return;
  queue.push({ name, shopSlug, props });
  if (!listening) {
    listening = true;
    addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }
  if (queue.length >= MAX_BATCH) flush();
  else timer ??= setTimeout(flush, FLUSH_MS);
}
