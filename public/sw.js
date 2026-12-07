/* Cache the public app shell and immutable assets, never API or financial responses. */
const CACHE_NAME = "astra-ledger-shell-v4";
const SHELL = "/";
const PUBLIC_ASSETS = ["/manifest.webmanifest", "/icon.svg", "/icon.png", "/icon-512.png", "/favicon.ico"];
function isStatic(url) {
  return url.origin === self.location.origin &&
    (url.pathname.startsWith("/_next/static/") || PUBLIC_ASSETS.includes(url.pathname));
}
self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE_NAME).then(cache =>
    Promise.allSettled(PUBLIC_ASSETS.map(path => cache.add(path))))) ;
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    // Only delete this application's earlier caches, not unrelated origin caches.
    await Promise.all(keys.filter(k => k.startsWith("astra-ledger-shell-") && k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener("message", event => {
  if (event.data?.type !== "ASTRA_CACHE_LOADED_ASSETS" || !Array.isArray(event.data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const urls = event.data.urls.slice(0, 200).filter(value => {
      try { return typeof value === "string" && isStatic(new URL(value, self.location.origin)); } catch { return false; }
    });
    await Promise.allSettled(urls.map(async url => {
      if (!(await cache.match(url))) await cache.add(url);
    }));
    // Home route contains only the public shell; finance records live in IndexedDB.
    if (!(await cache.match(SHELL))) await cache.add(SHELL).catch(() => undefined);
  })());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate" && url.pathname === "/") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const fallback = await cache.match(SHELL);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), fallback ? 3500 : 15000);
      try {
        const response = await fetch(request, { signal: controller.signal });
        if (response.ok && response.headers.get("content-type")?.includes("text/html")) {
          await cache.put(SHELL, response.clone()).catch(() => undefined);
        }
        return response.ok ? response : (fallback || response);
      } catch {
        return fallback || new Response("Open Astra Ledger once while online to prepare offline access.", { status: 503, headers: { "Content-Type": "text/plain" } });
      } finally { clearTimeout(timer); }
    })());
    return;
  }
  if (isStatic(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => undefined);
      return response;
    })());
  }
});
