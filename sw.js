const scope = new URL(self.registration.scope);
const cachePrefix = `gargari-pwa:${scope.href}:`;
const cacheName = `${cachePrefix}1`;
const appFiles = [
  'events.js',
  'event-data.js',
  'fonts/fonts.css',
  'fonts/noto-sans-georgian.ttf',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const files = ['./', ...appFiles].map(path => new URL(path, scope));
    await cache.addAll(files.map(url => new Request(url, { cache: 'reload' })));
    // The homepage can still open offline if the illustration changes or is unavailable.
    await cache.add(new URL('photos/main.png', scope)).catch(() => {});
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter(name => name.startsWith(cachePrefix) && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function networkFirst(request, cacheKey) {
  const response = await fetch(request).catch(() => null);
  if (response?.status === 200 && !response.redirected) {
    try {
      const cache = await caches.open(cacheName);
      await cache.put(cacheKey, response.clone());
    } catch {
      // The browser can still use live responses if offline storage is unavailable.
    }
    return response;
  }
  if (response && response.status < 500) return response;
  return (await caches.match(cacheKey, { cacheName })) ?? response ?? Response.error();
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;

  const path = url.pathname.slice(scope.pathname.length);
  if (request.mode === 'navigate' && (path === '' || path === 'index.html')) {
    event.respondWith(networkFirst(request, scope.href));
    return;
  }
  // Event data, admin pages, and registrations always use the network.
  if (appFiles.includes(path) || /^photos\/[a-z0-9-]+\.(?:jpe?g|png)$/i.test(path)) {
    event.respondWith(networkFirst(request, new URL(path, scope).href));
  }
});
