// Offline support: network-first for pages, cache-first for hashed assets and samples.
// Samples live in their own cache so "Save all sounds for offline" (Settings) can fill it directly.
const SHELL = 'stagewrite-shell-v3';
const SAMPLES = 'stagewrite-samples-v1';
const KEEP = [SHELL, SAMPLES];

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['./', './index.html']))); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

/** Drop cached build assets that the current index.html no longer references (old deploys). */
async function pruneAssets(html) {
  const live = new Set([...html.matchAll(/assets\/[\w.-]+/g)].map((m) => m[0]));
  if (!live.size) return;
  const cache = await caches.open(SHELL);
  for (const req of await cache.keys()) {
    const m = new URL(req.url).pathname.match(/assets\/[\w.-]+$/);
    // Fonts and other assets imported by CSS are referenced from the CSS, not the HTML: keep woff2 files.
    if (m && !live.has(m[0]) && !m[0].endsWith('.woff2')) await cache.delete(req);
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const isSample = url.pathname.includes('/samples/');
  if (isSample || url.pathname.includes('/assets/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(isSample ? SAMPLES : SHELL).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  e.respondWith(fetch(req).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(SHELL).then((c) => c.put(req, copy));
      if (req.mode === 'navigate') res.clone().text().then(pruneAssets).catch(() => {});
    }
    return res;
  }).catch(() => caches.match(req).then((hit) => hit || caches.match('./'))));
});
