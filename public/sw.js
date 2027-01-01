// Only the public score reader goes into Cache Storage. Files live in IndexedDB.
importScripts('/shell.js');
const PREFIX = 'musepiano-shell-';
const CACHE = PREFIX + REVISION;
const fill = cache => cache.addAll(ASSETS.map(path => new Request(path, { cache: 'reload' })));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(fill));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Never store room URLs, keys, API responses or arbitrary file downloads.
  if (url.pathname === '/' ? request.mode !== 'navigate' : url.search || !ASSETS.includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(url.pathname) || fetch(request);
  })());
});

self.addEventListener('message', event => {
  if (event.data !== 'check-shell') return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const files = new Set((await cache.keys()).map(req => new URL(req.url).pathname));
    if (!ASSETS.every(path => files.has(path))) await fill(cache);
    event.ports[0].postMessage(true);
  })().catch(() => event.ports[0].postMessage(false)));
});
