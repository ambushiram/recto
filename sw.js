// sw.js - lets incunable install as an app and open pages you've visited without a connection
// (decided 18 Dec 2026). Only files from incunable itself are kept (since 18 Dec 2026 that includes the
// supabase-js library and the covers kept on incunable); Supabase and Open Library always go to the network.
//   Pages (.html): network first, the kept copy only when offline.
//   Fingerprinted files (?v=..., see stamp.py): kept copy first; a new fingerprint is a new file.
//   Covers (covers/38.webp?v=... and covers/small/, host_covers.py): the same, in their own store of up to MAX_COVERS,
//   so browsing many covers never pushes the site's scripts and data out.
//   Older fingerprints stay (pages kept for offline use still name them in their import map) until
//   the cache holds MAX_FILES files; then the oldest kept go first.
//   Anything else of ours: network first.
// To switch this off for everyone: replace this file with one that only calls
// self.registration.unregister() and deletes its caches, then publish.
const PAGES = "recto-pages-v1", FILES = "recto-files-v1", COVERS = "recto-covers-v1", MAX_PAGES = 80, MAX_FILES = 400, MAX_COVERS = 1500;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith("recto-") && ![PAGES, FILES, COVERS].includes(name)) await caches.delete(name);
    // the browser asks for a page while it's still starting this worker
    await self.registration.navigationPreload?.enable();
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.searchParams.has("v")) event.respondWith(url.pathname.includes("/covers/") ? versioned(event, COVERS, MAX_COVERS) : versioned(event));
  else event.respondWith(networkFirst(event, req.mode === "navigate" || url.pathname.endsWith(".html") ? PAGES : FILES));
});

// Keeps a copy after the page has its answer, so nothing waits for the disk (slow on older computers)
function keep(event, cache, res, max) {
  const copy = res.clone();
  event.waitUntil((async () => {
    await cache.put(event.request, copy);
    if (max >= 100 && Math.random() > 0.04) return;      // counting a big store takes a moment: about every 25th file is enough
    const all = await cache.keys();                       // oldest first
    for (const old of all.slice(0, Math.max(0, all.length - max))) await cache.delete(old);
  })().catch(() => {}));                                  // no room left: the page works without a copy
}

async function versioned(event, name = FILES, max = MAX_FILES) {
  const req = event.request, cache = await caches.open(name);
  const kept = await cache.match(req);
  if (kept) return kept;
  const res = await fetch(req);
  if (res.ok) keep(event, cache, res, max);
  return res;
}

async function networkFirst(event, name) {
  const req = event.request, cache = await caches.open(name);
  try {
    const res = await event.preloadResponse || await fetch(req);
    if (res.ok && res.type === "basic") keep(event, cache, res, name === PAGES ? MAX_PAGES : MAX_FILES);
    return res;
  } catch (error) {
    const kept = await cache.match(req);
    if (kept) return kept;
    if (req.mode === "navigate") return new Response(OFFLINE, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    throw error;
  }
}

const OFFLINE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline · incunable</title><body style="background:#12201a;color:#e4dfd1;font:16px system-ui,sans-serif;padding:40px 24px">
<h1 style="font:bold 22px Georgia,serif">You're offline</h1>
<p>This page hasn't been opened on this device before, so there's no copy of it. Pages you've visited still work.</p>
<p><a href="./" style="color:#d8b562">Front page</a></p></body>`;
