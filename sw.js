// (2.3.2) OCTIVE's website service worker: repeat visits load the site's own files from this browser instead of the
// network (players on Chromebooks said the site was slow).
// - app.js and style.css with a key made from their contents (?v=h…, written by Tools/site_build.py at release): kept by
//   their full address, so a release (a new key) is a new file and never an old one; the old keys are thrown away once
//   the new one is here. Hand-made keys (?v=3.4-2) are treated like the pictures below.
// - The site's pictures (logo, badges, icons): shown from here at once, refreshed in the background.
// - Pages: always from the network (this copy only when offline), so a page never points at old files.
// - Never: the Worker's API, other sites, anything but GET, the browser version of the game (play/), this file.
const CACHE = "octive-site-1"; // bump to start over (old caches are removed when this one takes over)
const SCOPE = new URL(self.registration.scope);
const STATIC = /\.(?:png|jpe?g|webp|gif|svg|ico|woff2?)$/i;

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // the shell: the front page and the versioned files it names
    try {
      const res = await fetch(SCOPE.href, { cache: "no-cache" });
      if (res.ok) {
        const html = await res.clone().text();
        await cache.put(SCOPE.href, res);
        const urls = [...html.matchAll(/(?:href|src)="([^"]+\?v=[^"]+)"/g)].map((m) => new URL(m[1], SCOPE.href)).filter((u) => u.origin === SCOPE.origin).map((u) => u.href);
        await Promise.all([...new Set(urls), new URL("logo.svg", SCOPE.href).href].map((u) => cache.add(u).catch(() => {})));
      }
    } catch { /* offline: it fills up as the site is used */ }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("octive-site-") && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

/** A versioned file: from here, else the network (and the same file's older keys go). */
async function versioned(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === "basic") {
    await cache.put(req, res.clone());
    const url = new URL(req.url);
    for (const old of await cache.keys()) {
      const o = new URL(old.url);
      if (o.pathname === url.pathname && o.search !== url.search) await cache.delete(old);
    }
  }
  return res;
}

/** A picture: from here at once when there is one, and fetched again in the background. */
async function staleWhileRevalidate(req, wait) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const fresh = fetch(req).then((res) => { if (res.ok && res.type === "basic") cache.put(req, res.clone()); return res; }).catch(() => null);
  if (hit) { wait(fresh); return hit; }
  return (await fresh) || Response.error();
}

/** A page: the network first (the site's 404.html answers as they are). Offline, the front page's copy (every page of
 *  the site is the same page that reads its address, so it opens the right one). */
async function page(req) {
  const cache = await caches.open(CACHE);
  try {
    // asked again every time (GitHub Pages gives pages 10 minutes, so a release would show late; with an ETag it's a tiny 304)
    const res = await fetch(new Request(req, { cache: "no-cache" }));
    if (res.ok && res.type === "basic" && req.url === SCOPE.href) cache.put(SCOPE.href, res.clone());
    return res;
  } catch {
    return (await cache.match(SCOPE.href)) || Response.error();
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || req.headers.has("range")) return;
  const url = new URL(req.url);
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return; // the API, fonts, other sites
  const rest = url.pathname.slice(SCOPE.pathname.length);
  if (rest === "play" || rest.startsWith("play/") || rest === "sw.js") return; // the game in the browser has its own caching (not touched at all)
  if (req.mode === "navigate") { e.respondWith(page(req)); return; }
  // a key made from the file's contents (Tools/site_build.py writes them: ?v=h1a2b…) can't go stale; a hand-made key
  // (?v=3.4-2, the source folder) is shown from here and checked again in the background, like the pictures
  if (/^h[0-9a-f]{8,}$/.test(url.searchParams.get("v") || "")) { e.respondWith(versioned(req)); return; }
  if (url.searchParams.has("v") || STATIC.test(url.pathname)) e.respondWith(staleWhileRevalidate(req, (p) => e.waitUntil(p)));
});
