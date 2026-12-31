const SHELL = 'shell-v5';
const FILES = ['./', 'index.html', 'style.css?v=3', 'geo.js?v=3', 'app.js?v=5', 'detail.js?v=5', 'vendor/maplibre-contour.js', 'manifest.json', 'icon.png', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css'];
self.addEventListener('install', e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) // app files: newest when online, saved copy when not
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const copy = r.clone(); caches.open(SHELL).then(c => c.put(e.request, copy)); } return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true })));
  else // map tiles: downloaded copy first
    e.respondWith(caches.open('tiles').then(c => c.match(e.request.url)).then(hit => hit || fetch(e.request)));
});
