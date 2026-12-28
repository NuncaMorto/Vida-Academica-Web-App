/* ==========================================================================
   Vida Acadêmica UFOP Web App · Offline-First Service Worker
   ========================================================================== */
const CACHE_NAME = "va-ufop-web-v1.2.0";

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/tokens.css",
  "./css/app.css",
  "./js/theme-boot.js",
  "./js/storage.js",
  "./js/title-case.js",
  "./js/curriculum-engine.js",
  "./js/planner-engine.js",
  "./js/pwa.js",
  "./js/app.js",
  "./assets/icons/brand-icon.svg",
  "./assets/icons/icon-32.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-maskable-192.png",
  "./assets/icons/icon-maskable-512.png",
  "./assets/icons/apple-touch-icon.png",
  "./assets/fonts/Onest-Regular.ttf",
  "./assets/fonts/Onest-Medium.ttf",
  "./assets/fonts/Onest-SemiBold.ttf",
  "./assets/fonts/Onest-Bold.ttf",
  "./assets/fonts/Onest-ExtraBold.ttf",
  "./assets/data/ufop_matrizes_2026_2.json",
  "./assets/data/ufop_matrizes_antigas.json",
  "./assets/data/ufop_ofertas_2026_2.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        // Bypass browser HTTP cache on deploy so new versions never precache stale files
        cache.addAll(PRECACHE_URLS.map((u) => new Request(u, { cache: "reload" })))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname === "/healthz" ||
    url.pathname.startsWith("/api/") ||
    url.pathname === "/mcp" ||
    url.pathname.startsWith("/mcp/")
  ) {
    return;
  }

  // Navigation requests: network-first with offline cache fallback
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
          }
          return resp;
        })
        .catch(() => caches.match("./index.html").then((hit) => hit || caches.match("./")))
    );
    return;
  }

  const isImmutable =
    url.pathname.includes("/assets/fonts/") || url.pathname.includes("/assets/icons/");

  // Immutable fonts & icons: pure cache-first
  if (isImmutable) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((resp) => {
          if (resp && resp.ok && resp.type === "basic") {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return resp;
        });
      })
    );
    return;
  }

  // App shell (CSS, JS, manifest) and UFOP JSON datasets: stale-while-revalidate
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request, { ignoreSearch: true }).then((cached) => {
        const networkPromise = fetch(request)
          .then((resp) => {
            if (resp && resp.ok && resp.type === "basic") {
              cache.put(request, resp.clone());
            }
            return resp;
          })
          .catch(() => cached);

        return cached || networkPromise;
      })
    )
  );
});
