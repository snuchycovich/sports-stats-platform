const CACHE_PREFIX = "statika-shell-";

/** A short stable hash; the cache name changes whenever a built file name (a content hash) does. */
const versionOf = (precache: readonly string[]): string => {
  let hash = 5381;
  for (const character of precache.join("\n")) {
    hash = (Math.imul(hash, 33) + (character.codePointAt(0) ?? 0)) >>> 0;
  }
  return hash.toString(16);
};

/**
 * The source of the service worker for one build. It precaches `index.html` and the built
 * assets, serves the cached `index.html` for navigations that fail offline (ADR-006), and leaves
 * every other request, such as API and game data, to the network. A new version waits until the
 * pages using the old one are closed, so an update never interrupts an active game.
 * See docs/github-issues/024-offline-app-shell.md.
 */
export const createServiceWorkerSource = (precache: readonly string[]): string => `
const CACHE = ${JSON.stringify(`${CACHE_PREFIX}${versionOf(precache)}`)};
const PRECACHE = ${JSON.stringify(precache)};
const SHELL = "/index.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(${JSON.stringify(CACHE_PREFIX)}) && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }
  if (url.pathname.startsWith("/api/")) {
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.open(CACHE).then((cache) => cache.match(SHELL))),
    );
    return;
  }
  if (PRECACHE.includes(url.pathname)) {
    event.respondWith(
      caches
        .open(CACHE)
        .then((cache) => cache.match(url.pathname))
        .then((cached) => cached ?? fetch(request)),
    );
  }
});
`;
