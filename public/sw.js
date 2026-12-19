/* Swaraanjanam service worker.
 *
 * Caching is deliberately narrow:
 *  - Cached: build assets under /_next/static (content-hashed), the app icons,
 *    the logo, the manifest and the public /offline page.
 *  - Never cached: page HTML, React Server Component payloads, /api/*, Server
 *    Actions and any non-GET request, cross-origin requests (Firebase,
 *    Cloudinary, Razorpay, Google). These always go to the network, so no
 *    student data, payment details or authenticated response is ever stored.
 *  - When a page navigation fails because the device is offline, the cached
 *    /offline page is shown instead. Nothing is queued or replayed later.
 *
 * Push: handlers below display notifications sent by a future authorised
 * sender (see docs/pwa.md). This file sends nothing itself.
 */

const VERSION = "v2";
const STATIC_CACHE = `swaraanjanam-static-${VERSION}`;
const OFFLINE_URL = "/offline";
const PRECACHE = [OFFLINE_URL, "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/images/swaraanjanam-logo.jpeg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await cache.addAll(PRECACHE.map((url) => new Request(url, { cache: "reload", credentials: "omit" })));
      // Also keep the stylesheet and scripts the offline page needs, so it is styled offline.
      try {
        const html = await (await cache.match(OFFLINE_URL)).text();
        const assets = [...new Set(html.match(/\/_next\/static\/[\w\-./]+\.(?:css|js|woff2)/g) || [])];
        await cache.addAll(assets);
      } catch {
        // The offline page still works unstyled.
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("swaraanjanam-") && k !== STATIC_CACHE).map((k) => caches.delete(k)));
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/images/swaraanjanam-logo.jpeg" ||
    url.pathname === "/manifest.webmanifest"
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return; // Server Actions, uploads, payments: network only.
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Firebase, Cloudinary, Razorpay, YouTube: untouched.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/__/")) return; // API and Firebase sign-in pages: untouched.

  // Page loads: always from the network (pages carry private data). Offline page on failure.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const preloaded = await event.preloadResponse;
          return preloaded || (await fetch(request));
        } catch {
          const offline = await caches.match(OFFLINE_URL);
          return offline || new Response("You are offline.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        }
      })(),
    );
    return;
  }

  // RSC payloads and prefetches carry signed-in data: never cached.
  if (request.headers.get("RSC") || url.searchParams.has("_rsc")) return;

  // Hashed build assets and icons: cache first.
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok && response.type === "basic") {
              const copy = response.clone();
              event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy)));
            }
            return response;
          }),
      ),
    );
  }
});

// --- Push notifications (displayed only; sending needs an authorised backend) ---------

/** Only same-site paths may be opened from a notification. */
function safePath(value) {
  return typeof value === "string" && /^\/(?!\/)[A-Za-z0-9/_\-?=&.%#]*$/.test(value) ? value : "/dashboard";
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title.slice(0, 120) : "Swaraanjanam";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body.slice(0, 300) : "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: typeof data.tag === "string" ? data.tag.slice(0, 100) : undefined,
      data: { url: safePath(data.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(safePath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          await client.focus();
          if ("navigate" in client) await client.navigate(target);
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
