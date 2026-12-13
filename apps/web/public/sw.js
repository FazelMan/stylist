/* M4.6 (ADR 0041): the installable app's service worker. Offline it opens the closet already
   seen (not the family page: it names other people); it keeps nothing personal beyond those pages' own HTML (the closet
   data itself stays in the page's local storage, cleared on sign-out). Never cached: any /v1 call,
   try-on and shopper photos (signed URLs, CLAUDE.md rule 7), and every non-GET request. */
const VERSION = 'stylist-pwa-v1';
const STATIC = `${VERSION}-static`;
const PAGES = `${VERSION}-pages`;
/** Account pages that work offline (network first, the last copy when offline). */
const OFFLINE_PAGES = ['/account/closet'];

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (!key.startsWith(VERSION)) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

/** Sign-out: forget the cached account pages. */
self.addEventListener('message', (event) => {
  if (event.data === 'signed-out') event.waitUntil(caches.delete(PAGES));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/v1/') || url.search.includes('X-Amz-')) return;

  // Build output under /_next/static is content-hashed: cache first, for good.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC);
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) await cache.put(req, res.clone());
        return res;
      })(),
    );
    return;
  }

  if (req.mode === 'navigate' && OFFLINE_PAGES.includes(url.pathname.replace(/\/$/, ''))) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(PAGES);
        try {
          const res = await fetch(req);
          if (res.ok) await cache.put(url.pathname, res.clone());
          return res;
        } catch (err) {
          const hit = await cache.match(url.pathname);
          if (hit) return hit;
          throw err;
        }
      })(),
    );
  }
});
