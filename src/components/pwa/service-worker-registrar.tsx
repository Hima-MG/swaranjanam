"use client";

import { useEffect } from "react";

/**
 * Registers /sw.js in production builds only, so `next dev` (hot reload) and
 * local testing are never served stale files. The worker caches static assets
 * only; sign-in, payments and Server Actions always use the network.
 */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch((error: Error) => {
        console.error("[pwa] service worker registration failed:", error.name);
      });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);
  return null;
}
