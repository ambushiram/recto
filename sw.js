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
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.searchParams.has("v")) event.respondWith(url.pathname.includes("/covers/") ? versioned(req, COVERS, MAX_COVERS) : versioned(req));
  else event.respondWith(networkFirst(req, req.mode === "navigate" || url.pathname.endsWith(".html") ? PAGES : FILES));
});

async function versioned(req, name = FILES, max = MAX_FILES) {
  const cache = await caches.open(name);
  const kept = await cache.match(req);
  if (kept) return kept;
  const res = await fetch(req);
  if (res.ok) {
    await cache.put(req, res.clone());
    const all = await cache.keys();                     // oldest first
    for (const old of all.slice(0, Math.max(0, all.length - max))) await cache.delete(old);
  }
  return res;
}

async function networkFirst(req, name) {
  const cache = await caches.open(name);
  try {
    const res = await fetch(req);
    if (res.ok && res.type === "basic") {
      await cache.put(req, res.clone());
      if (name === PAGES) {                              // keep the most recent pages only
        const all = await cache.keys();
        for (const old of all.slice(0, Math.max(0, all.length - MAX_PAGES))) await cache.delete(old);
      }
    }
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
