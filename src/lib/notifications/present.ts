// How notifications are grouped and dated in the notification centre.
// Pure functions (no React, no Firebase): shared by the bell and the history page.

import type { NotificationView } from "@/lib/notifications/types";

export type NotificationGroupLabel = "Today" | "Yesterday" | "Earlier";

function dayKey(date: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Today / Yesterday / Earlier in the given (default: the device's) time zone, newest first. */
export function groupNotifications(items: NotificationView[], now: Date, timeZone?: string): { label: NotificationGroupLabel; items: NotificationView[] }[] {
  const today = dayKey(now, timeZone);
  const yesterday = dayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000), timeZone);
  const groups: Record<NotificationGroupLabel, NotificationView[]> = { Today: [], Yesterday: [], Earlier: [] };
  const sorted = [...items].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  for (const n of sorted) {
    const key = n.createdAt ? dayKey(new Date(n.createdAt), timeZone) : today;
    groups[key === today ? "Today" : key === yesterday ? "Yesterday" : "Earlier"].push(n);
  }
  return (["Today", "Yesterday", "Earlier"] as const).filter((label) => groups[label].length).map((label) => ({ label, items: groups[label] }));
}

/** "Just now", "12 min ago", "3 h ago" today; a time yesterday; a date before that. */
export function notificationTime(iso: string | null, now: Date, timeZone?: string): string {
  if (!iso) return "Just now";
  const at = new Date(iso);
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60000);
  const time = new Intl.DateTimeFormat("en-IN", { timeZone, hour: "numeric", minute: "2-digit" }).format(at);
  if (dayKey(at, timeZone) === dayKey(now, timeZone)) {
    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes} min ago`;
    return `${Math.floor(minutes / 60)} h ago`;
  }
  if (dayKey(at, timeZone) === dayKey(new Date(now.getTime() - 86400000), timeZone)) return `Yesterday, ${time}`;
  return `${new Intl.DateTimeFormat("en-IN", { timeZone, day: "numeric", month: "short", year: at.getFullYear() === now.getFullYear() ? undefined : "numeric" }).format(at)}, ${time}`;
}

export function sortAndCount(items: NotificationView[]): { items: NotificationView[]; unreadCount: number } {
  const sorted = [...items].sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  return { items: sorted, unreadCount: sorted.filter((n) => !n.isRead).length };
}
