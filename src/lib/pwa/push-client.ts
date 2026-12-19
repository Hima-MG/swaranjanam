"use client";

// Web Push, browser side. Prepared for when the academy switches push on (see
// docs/pwa.md); nothing calls subscribeToPush yet. It must only ever be called
// from a student's own click on "Turn on phone notifications": the browser's
// permission prompt is never shown automatically.

import { pushPublicKey } from "@/lib/notifications/push";

export type PushStatus = "unsupported" | "not-configured" | "default" | "granted" | "denied";

export function getPushStatus(): PushStatus {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (!pushPublicKey()) return "not-configured";
  return Notification.permission;
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** Asks permission (on the student's click only) and returns the subscription to save on the server. */
export async function subscribeToPush(): Promise<PushSubscriptionJSON | null> {
  const key = pushPublicKey();
  if (!key || getPushStatus() === "unsupported") return null;
  if ((await Notification.requestPermission()) !== "granted") return null;
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }));
  return subscription.toJSON();
}
