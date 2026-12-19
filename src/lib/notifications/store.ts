"use client";

// One shared notification state per page: the header bell and the history page
// read the same store, so there is a single listener and a single request.
// Real-time first; if that is unavailable it falls back to refreshing every
// minute and whenever the app comes back to the foreground.

import { getMyNotifications, markAllMyNotificationsRead, markMyNotificationRead } from "@/app/(account)/dashboard/notification-actions";
import { sortAndCount } from "@/lib/notifications/present";
import type { NotificationView } from "@/lib/notifications/types";

export interface NotificationState {
  items: NotificationView[];
  unreadCount: number;
  loaded: boolean;
  /** True while real-time updates are connected. */
  live: boolean;
}

const EMPTY: NotificationState = { items: [], unreadCount: 0, loaded: false, live: false };
let state = EMPTY;
const listeners = new Set<() => void>();
let users = 0;
let stop: (() => void) | null = null;

function publish(next: NotificationState) {
  state = next;
  listeners.forEach((l) => l());
  // Installed app: show the unread count on the app icon where supported.
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  if (next.loaded && nav.setAppBadge) void (next.unreadCount ? nav.setAppBadge(next.unreadCount) : nav.clearAppBadge?.())?.catch(() => undefined);
}

function setItems(items: NotificationView[], live = state.live) {
  publish({ ...sortAndCount(items), loaded: true, live });
}

export async function refreshNotifications() {
  const result = await getMyNotifications().catch(() => null);
  if (result?.ok) setItems(result.data.items);
}

function start() {
  let cancelled = false;
  const cleanups: (() => void)[] = [];
  const poll = () => {
    if (cancelled) return;
    publish({ ...state, live: false });
    const timer = window.setInterval(refreshNotifications, 60_000);
    const onVisible = () => document.visibilityState === "visible" && void refreshNotifications();
    document.addEventListener("visibilitychange", onVisible);
    cleanups.push(() => window.clearInterval(timer), () => document.removeEventListener("visibilitychange", onVisible));
  };
  void refreshNotifications();
  import("@/lib/notifications/realtime")
    .then(({ listenToOwnNotifications }) => listenToOwnNotifications((items) => setItems(items, true), poll))
    .then((unsubscribe) => (cancelled ? unsubscribe() : cleanups.push(unsubscribe)))
    .catch(poll);
  stop = () => {
    cancelled = true;
    cleanups.forEach((c) => c());
  };
}

export function subscribeNotifications(listener: () => void) {
  listeners.add(listener);
  if (users++ === 0) start();
  return () => {
    listeners.delete(listener);
    if (--users === 0) {
      stop?.();
      stop = null;
      state = EMPTY;
    }
  };
}

export const getNotificationState = () => state;
export const getServerNotificationState = () => EMPTY;

/** Optimistic; the server confirms ownership. Restores the real state if it fails. */
export async function markNotificationRead(id: string): Promise<boolean> {
  const target = state.items.find((n) => n.id === id);
  if (!target || target.isRead) return true;
  setItems(state.items.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
  const result = await markMyNotificationRead(id).catch(() => null);
  if (!result?.ok) void refreshNotifications();
  return Boolean(result?.ok);
}

export async function markAllNotificationsRead(): Promise<string | null> {
  const before = state.items;
  setItems(before.map((n) => ({ ...n, isRead: true })));
  const result = await markAllMyNotificationsRead().catch(() => null);
  if (result?.ok) return null;
  setItems(before);
  return result && !result.ok ? result.error : "Could not reach the server. Please try again.";
}
