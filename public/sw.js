/* GeoSight service worker.
 *
 * Lets GeoSight open from the home screen with no signal, after one visit
 * with signal, and keeps map tiles for places you've already looked at.
 *
 * - Pages: network first, so a new deploy always wins when there is signal.
 *   On a slow or missing connection, the last copy of the page is used.
 * - App code (/_next/static, icons): cache first. These files never change
 *   under the same name.
 * - Map tiles (Esri, USGS, OpenFreeMap): cache first, capped, so recent
 *   areas still draw offline. Map style files are network first.
 * - Areas saved on purpose from the map go in their own cache, which is
 *   never trimmed (src/lib/offline-area.ts writes it).
 * - API calls are never cached here. The brief keeps its own saved copies.
 *
 * To switch it off for everyone, replace this file with one that calls
 * self.registration.unregister() in its activate handler.
 */

const VERSION = "v1";
const PAGES_CACHE = `geosight-pages-${VERSION}`;
const STATIC_CACHE = `geosight-static-${VERSION}`;
const TILES_CACHE = `geosight-tiles-${VERSION}`;
/** Areas saved on purpose from the map ("Save this area"). Never trimmed. */
const AREAS_CACHE = `geosight-areas-${VERSION}`;
const KNOWN_CACHES = [PAGES_CACHE, STATIC_CACHE, TILES_CACHE, AREAS_CACHE];

const LIMITS = {
  [PAGES_CACHE]: 20,
  [STATIC_CACHE]: 400,
  [TILES_CACHE]: 2500,
};

/** Pages worth having on the phone before the first trip. */
const SHELL_PAGES = ["/explore", "/", "/saved"];

/** How long a page request may take before the saved copy is used. */
const PAGE_TIMEOUT_MS = 4000;

const TILE_HOSTS = [
  "server.arcgisonline.com",
  "basemap.nationalmap.gov",
  "elevation.nationalmap.gov",
  "tiles.openfreemap.org",
  "demotiles.maplibre.org",
];

/**
 * Decide how a request is handled. Returns one of "page", "static",
 * "tile", "style" or null (left alone).
 */
function routeFor(request, origin) {
  if (request.method !== "GET") return null;
  let url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  if (url.origin === origin) {
    if (url.pathname.startsWith("/api/")) return null;
    // Next.js page data for client-side navigation; let it fail fast offline.
    if (url.searchParams.has("_rsc")) return null;
    if (request.mode === "navigate") return "page";
    if (
      url.pathname.startsWith("/_next/static/") ||
      url.pathname.startsWith("/icons/") ||
      url.pathname === "/favicon.svg" ||
      url.pathname === "/theme-init.js" ||
      url.pathname === "/manifest.webmanifest"
    ) {
      return "static";
    }
    return null;
  }

  if (TILE_HOSTS.includes(url.hostname)) {
    // Style and tile-index JSON points at versioned tiles, so keep it fresh.
    if (url.pathname.endsWith(".json") || url.pathname.includes("/styles/")) return "style";
    return "tile";
  }
  return null;
}

/** Pages are stored by path alone, so /explore?lat=… finds /explore. */
function pageKey(request) {
  const url = new URL(request.url);
  return new Request(url.origin + url.pathname);
}

const putsSinceTrim = {};

async function putAndTrim(cacheName, key, response) {
  const cache = await caches.open(cacheName);
  await cache.put(key, response);
  putsSinceTrim[cacheName] = (putsSinceTrim[cacheName] || 0) + 1;
  if (putsSinceTrim[cacheName] < 25) return;
  putsSinceTrim[cacheName] = 0;
  const keys = await cache.keys();
  const extra = keys.length - (LIMITS[cacheName] || 200);
  // Keys come back oldest first, so drop from the front.
  for (let i = 0; i < extra; i += 1) {
    await cache.delete(keys[i]);
  }
}

/**
 * Keep the worker alive for a cache write. Once the response has gone back to
 * the page, waitUntil can no longer be called, so just let the write finish.
 */
function keepAlive(event, promise) {
  const settled = promise.catch(() => undefined);
  try {
    event.waitUntil(settled);
  } catch (error) {
    // The event is already done; the write still runs.
  }
}

function cacheable(response) {
  return !!response && response.ok && (response.type === "basic" || response.type === "cors");
}

function offlinePage(exploreSaved) {
  const message = exploreSaved
    ? `This page isn't saved on your phone yet. The explorer and your saved briefs are.</p><p><a href="/explore" style="color:#38bdf8">Open the explorer</a>`
    : `GeoSight needs signal the first time it opens. After one visit, it opens without signal and shows your saved briefs.`;
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GeoSight needs signal</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#07111D;color:#e5eef7;font:16px/1.5 system-ui,sans-serif;padding:24px;text-align:center}button{margin-top:16px;padding:12px 20px;border-radius:999px;border:0;background:#38bdf8;color:#07111D;font-weight:600;font-size:16px}</style></head><body><div><h1 style="font-size:20px">No signal</h1><p>${message}</p><button onclick="location.reload()">Try again</button></div></body></html>`,
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

async function handlePage(event) {
  const key = pageKey(event.request);
  const network = fetch(event.request).then((response) => {
    if (cacheable(response) && response.type === "basic") {
      keepAlive(event, putAndTrim(PAGES_CACHE, key, response.clone()));
    }
    return response;
  });

  const cached = await caches.match(key, { cacheName: PAGES_CACHE });
  if (!cached) {
    try {
      return await network;
    } catch (error) {
      const explore = await caches.match(new Request(new URL("/explore", event.request.url)), {
        cacheName: PAGES_CACHE,
      });
      return offlinePage(!!explore);
    }
  }

  // With a saved copy, wait a short while for the network, then use the copy.
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), PAGE_TIMEOUT_MS));
  try {
    const winner = await Promise.race([network, timeout]);
    if (winner) return winner;
    network.catch(() => undefined);
    return cached;
  } catch (error) {
    return cached;
  }
}

async function handleCacheFirst(event, cacheName) {
  // Tiles saved on purpose live in their own cache; look there first.
  if (cacheName === TILES_CACHE) {
    const saved = await caches.match(event.request, { cacheName: AREAS_CACHE, ignoreVary: true });
    if (saved) return saved;
  }
  const cached = await caches.match(event.request, { cacheName, ignoreVary: cacheName === TILES_CACHE });
  if (cached) return cached;
  const response = await fetch(event.request);
  if (cacheable(response)) {
    keepAlive(event, putAndTrim(cacheName, event.request, response.clone()));
  }
  return response;
}

async function handleNetworkFirst(event, cacheName) {
  try {
    const response = await fetch(event.request);
    if (cacheable(response)) {
      keepAlive(event, putAndTrim(cacheName, event.request, response.clone()));
    }
    return response;
  } catch (error) {
    const cached = await caches.match(event.request, { cacheName });
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PAGES_CACHE);
      await Promise.all(
        SHELL_PAGES.map(async (path) => {
          try {
            const response = await fetch(path, { credentials: "same-origin" });
            if (cacheable(response)) await cache.put(new Request(new URL(path, self.location.origin)), response);
          } catch (error) {
            // No signal while installing: the page is saved on the next visit.
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("geosight-") && !KNOWN_CACHES.includes(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

/** The page sends the app files it loaded before this worker took over. */
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "geosight:warm" || !Array.isArray(data.urls)) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      for (const href of data.urls.slice(0, 200)) {
        try {
          const url = new URL(href, self.location.origin);
          if (url.origin !== self.location.origin || !url.pathname.startsWith("/_next/static/")) continue;
          if (await cache.match(url.href)) continue;
          const response = await fetch(url.href);
          if (cacheable(response)) await cache.put(url.href, response);
        } catch (error) {
          // Skip files that can't be fetched right now.
        }
      }
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const route = routeFor(event.request, self.location.origin);
  if (route === "page") event.respondWith(handlePage(event));
  else if (route === "static") event.respondWith(handleCacheFirst(event, STATIC_CACHE));
  else if (route === "tile") event.respondWith(handleCacheFirst(event, TILES_CACHE));
  else if (route === "style") event.respondWith(handleNetworkFirst(event, TILES_CACHE));
});

// Exposed for unit tests; harmless in the browser.
self.__geosightRouteFor = routeFor;
