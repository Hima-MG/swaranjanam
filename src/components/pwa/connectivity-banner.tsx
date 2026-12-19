"use client";

import { WifiOff } from "lucide-react";
import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** True while the browser reports no network connection. */
export function useIsOffline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => !navigator.onLine,
    () => false,
  );
}

/** Thin banner at the top of every page while the device is offline. */
export function ConnectivityBanner() {
  const offline = useIsOffline();
  if (!offline) return null;
  return (
    <div role="status" aria-live="polite" className="sticky top-0 z-[60] flex items-center justify-center gap-2 bg-brown px-4 py-2 text-center text-sm text-cream">
      <WifiOff className="size-4 shrink-0 text-gold" aria-hidden="true" />
      <span>You&apos;re offline. Nothing can be submitted or paid until your internet connection is back.</span>
    </div>
  );
}
