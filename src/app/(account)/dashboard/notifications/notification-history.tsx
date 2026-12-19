"use client";

import { BellRing, Smartphone } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";

import { EmptyNotifications, MarkAllReadButton, NotificationList, useNotifications } from "@/components/lms/student/notification-bell";
import { cn } from "@/lib/utils";
import { getPushStatus, type PushStatus } from "@/lib/pwa/push-client";

const PUSH_TEXT: Record<PushStatus, string> = {
  unsupported: "This browser can't show phone notifications. Every update still appears here and on the bell.",
  "not-configured": "Phone notifications aren't switched on by the academy yet. Every update appears here and on the bell, including in the installed app.",
  default: "Phone notifications aren't switched on by the academy yet. Every update appears here and on the bell.",
  granted: "Phone notifications aren't switched on by the academy yet. Every update appears here and on the bell.",
  denied: "Notifications are blocked for this site in your browser settings. Every update still appears here and on the bell.",
};

const noSubscribe = () => () => undefined;

/** Full notification history with an unread filter. */
export function NotificationHistory() {
  const { items, unreadCount, loaded, live } = useNotifications();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  // Read in the browser only; the permission prompt is never shown from here.
  const push = useSyncExternalStore(noSubscribe, getPushStatus, () => null);
  const shown = filter === "unread" ? items.filter((n) => !n.isRead) : items;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-8 sm:py-10">
      <div className="flex flex-col gap-1">
        <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-maroon">
          ← Back to dashboard
        </Link>
        <h1 className="font-heading text-3xl font-semibold text-brown">Notifications</h1>
        <p className="text-sm text-muted-foreground">
          {unreadCount ? `${unreadCount} unread` : "All read"}
          {loaded && <span className="ml-2">{live ? "· Updating live" : "· Refreshes every minute"}</span>}
        </p>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
          <div role="group" aria-label="Show" className="flex gap-1">
            {(["all", "unread"] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "rounded-full px-3 py-1.5 text-sm font-medium transition-colors",
                  filter === f ? "bg-maroon text-cream" : "text-brown hover:bg-gold-soft/50",
                )}
              >
                {f === "all" ? "All" : `Unread${unreadCount ? ` (${unreadCount})` : ""}`}
              </button>
            ))}
          </div>
          <MarkAllReadButton disabled={unreadCount === 0} />
        </div>
        {!loaded ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">Loading…</p>
        ) : shown.length === 0 ? (
          filter === "unread" && items.length ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">No unread notifications.</p>
          ) : (
            <EmptyNotifications />
          )
        ) : (
          <NotificationList items={shown} />
        )}
      </div>

      {push && (
        <div className="flex gap-3 rounded-2xl border border-gold/30 bg-ivory p-4 text-sm text-brown">
          {push === "unsupported" ? <Smartphone className="mt-0.5 size-5 shrink-0 text-gold" aria-hidden /> : <BellRing className="mt-0.5 size-5 shrink-0 text-gold" aria-hidden />}
          <div>
            <p className="font-medium">Phone notifications</p>
            <p className="mt-1 text-muted-foreground">{PUSH_TEXT[push]}</p>
          </div>
        </div>
      )}
    </div>
  );
}
