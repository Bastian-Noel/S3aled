const CACHE = "s3aled-shell-v2";
const SAFE_DESTINATIONS = new Set(["style", "script", "font", "image"]);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(new Request("/", { cache: "reload" }))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/v2/")) return;
  const safeAsset = SAFE_DESTINATIONS.has(event.request.destination) && (url.pathname.startsWith("/assets/") || url.pathname === "/favicon.svg");
  const safeNavigation = event.request.mode === "navigate" && url.pathname === "/" && !url.search && !url.hash;
  if (!safeAsset && !safeNavigation) return;
  event.respondWith(fetch(event.request).then((response) => {
    if (response.ok && response.type === "basic" && !response.headers.has("set-cookie")) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(event.request, copy)));
    }
    return response;
  }).catch(async () => (await caches.match(event.request)) || (safeNavigation ? caches.match("/") : undefined)));
});
