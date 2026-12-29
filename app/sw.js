// Primero la red; si no hay conexión, la última copia guardada.
const CACHE = 'al-grano-1';
const SHELL = ['./', 'app.css', 'app.js', 'manifest.webmanifest', 'icons/180.png', 'icons/192.png', 'data/news.json'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('al-grano-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request, { signal: AbortSignal.timeout(8000) });
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    } catch {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      if (!hit) return Response.error();
      const headers = new Headers(hit.headers); headers.set('x-offline', '1');
      return new Response(hit.body, { status: hit.status, headers });
    }
  })());
});
