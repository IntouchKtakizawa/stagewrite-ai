// Offline support. Every build is cached whole, under its own name, before any of it is used. A page
// therefore always gets the scripts it was built with, and never a mix of two versions.
//
// A new version waits until the pages using the old one are closed, or until one of them asks for it
// (see src/app/updates.ts). BUILD, ASSETS and LATER are filled in by vite.config.ts.
const BUILD = 'dev';
const ASSETS = [/* built files */];
// Not fetched here, but kept once they have been used.
const LATER = [/* files for when they are asked for */];
const SHELL = `stagewrite-shell-v4-${BUILD}`;
// Samples live in their own cache so "Save all sounds for offline" (Settings) can fill it directly.
const SAMPLES = 'stagewrite-samples-v1';

const PAGE = './';
const STATIC = ['./theme-init.js', './redirect.js', './manifest.webmanifest', './favicon.svg', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // These keep their names between builds, so an HTTP cache could hold an old copy.
    await cache.addAll([PAGE, ...STATIC].map((url) => new Request(url, { cache: 'reload' })));
    // Names of built files contain a hash of their content: one from an earlier version is the same file.
    await Promise.all(ASSETS.map(async (url) => {
      const have = await caches.match(url);
      if (have) await cache.put(url, have); else await cache.add(url);
    }));
    // What somebody has used offline before still works offline after an update.
    await Promise.all(LATER.map(async (url) => { const have = await caches.match(url); if (have) await cache.put(url, have); }));
  })());
});

/** Older versions go once no other page can still need their files. */
async function tidy() {
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (pages.length > 1) return;
  const names = await caches.keys();
  await Promise.all(names.filter((n) => n.startsWith('stagewrite-') && n !== SHELL && n !== SAMPLES).map((n) => caches.delete(n)));
}

self.addEventListener('activate', (e) => { e.waitUntil(tidy().then(() => self.clients.claim())); });

self.addEventListener('message', (e) => {
  if (e.data === 'use-now') void self.skipWaiting();
  if (e.data === 'tidy') e.waitUntil(tidy());
  if (e.data === 'files') e.ports[0]?.postMessage(ASSETS);
});

/** From this version, then from the network, then from anything older that is still kept. */
async function cached(req, name) {
  const own = await caches.open(name);
  const hit = await own.match(req);
  if (hit) return hit;
  const old = await caches.match(req);
  if (old) return old;
  const res = await fetch(req);
  if (res.status === 200) void own.put(req, res.clone()).catch(() => { /* storage is full; it still works online */ });
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const path = url.pathname.slice(new URL('./', self.registration.scope).pathname.length);
  if (req.mode === 'navigate') {
    if (path !== '' && path !== 'index.html') return;
    e.respondWith(caches.open(SHELL).then((c) => c.match(PAGE)).then((hit) => hit ?? fetch(req)));
  } else if (path.startsWith('samples/')) e.respondWith(cached(req, SAMPLES));
  else if (path.startsWith('assets/')) e.respondWith(cached(req, SHELL));
  else if (STATIC.includes(`./${path}`)) e.respondWith(caches.open(SHELL).then((c) => c.match(req)).then((hit) => hit ?? fetch(req)));
});
