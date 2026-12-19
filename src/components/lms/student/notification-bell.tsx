"use client";

import {
  AlarmClock,
  Bell,
  BookOpen,
  CalendarCheck,
  CalendarClock,
  CalendarX,
  CheckCheck,
  CircleAlert,
  CircleCheck,
  CreditCard,
  Megaphone,
  Mic,
  PencilLine,
  Receipt,
  UserCheck,
  Users,
  Video,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { groupNotifications, notificationTime } from "@/lib/notifications/present";
import {
  getNotificationState,
  getServerNotificationState,
  markAllNotificationsRead,
  markNotificationRead,
  subscribeNotifications,
} from "@/lib/notifications/store";
import type { NotificationType, NotificationView } from "@/lib/notifications/types";
import { cn } from "@/lib/utils";

const ICONS: Partial<Record<NotificationType, LucideIcon>> = {
  class_scheduled: CalendarCheck,
  class_reminder: AlarmClock,
  class_rescheduled: CalendarClock,
  class_cancelled: CalendarX,
  schedule_confirmed: CalendarCheck,
  individual_scheduled: CalendarCheck,
  batch_assigned: Users,
  material_added: BookOpen,
  recording_available: Video,
  recording_submitted: Mic,
  recording_approved: CircleCheck,
  recording_correction: PencilLine,
  announcement: Megaphone,
  payment_success: CreditCard,
  payment_received: CreditCard,
  payment_failed: CircleAlert,
  payment_due: Receipt,
  payment_overdue: CircleAlert,
  invoice_generated: Receipt,
  registration_submitted: UserCheck,
  registration_completed: UserCheck,
  registration_confirmed: UserCheck,
};

const ATTENTION: NotificationType[] = ["payment_failed", "payment_overdue", "recording_correction", "class_cancelled"];

export function useNotifications() {
  return useSyncExternalStore(subscribeNotifications, getNotificationState, getServerNotificationState);
}

function subscribeMinute(onTick: () => void) {
  const t = window.setInterval(onTick, 60_000);
  return () => window.clearInterval(t);
}
const currentMinute = () => Math.floor(Date.now() / 60_000);

/** Re-renders every minute so "5 min ago" stays true; null on the server (no server/device clock mismatch). */
function useNow(): Date | null {
  const minute = useSyncExternalStore(subscribeMinute, currentMinute, () => null);
  return minute === null ? null : new Date();
}

/** Grouped list (Today / Yesterday / Earlier) shared by the bell panel and the history page. */
export function NotificationList({ items, onOpen, limit }: { items: NotificationView[]; onOpen?: () => void; limit?: number }) {
  const router = useRouter();
  const now = useNow();
  const [, startTransition] = useTransition();
  if (!now) return null;
  const groups = groupNotifications(limit ? items.slice(0, limit) : items, now);

  function open(n: NotificationView) {
    startTransition(async () => {
      await markNotificationRead(n.id);
      onOpen?.();
      router.push(n.link);
    });
  }

  return (
    <div className="flex flex-col">
      {groups.map((group) => (
        <section key={group.label} aria-label={group.label}>
          <h3 className="sticky top-0 z-[1] bg-card/95 px-4 pt-3 pb-1 font-sans text-xs font-semibold tracking-wide text-muted-foreground uppercase backdrop-blur">
            {group.label}
          </h3>
          <ul>
            {group.items.map((n) => {
              const Icon = ICONS[n.type] ?? Bell;
              const attention = ATTENTION.includes(n.type);
              return (
                <li key={n.id} className="border-b border-border/70 last:border-b-0">
                  <div className={cn("flex gap-3 px-4 py-3 transition-colors", !n.isRead && "bg-gold-soft/30")}>
                    <span
                      aria-hidden
                      className={cn(
                        "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full",
                        attention ? "bg-maroon-soft text-maroon" : "bg-ivory text-gold ring-1 ring-gold/30",
                      )}
                    >
                      <Icon className="size-4" />
                    </span>
                    <button
                      type="button"
                      onClick={() => open(n)}
                      className="min-w-0 flex-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60 active:opacity-80"
                    >
                      <span className="flex items-start gap-2">
                        <span className={cn("block min-w-0 flex-1 text-sm text-brown", !n.isRead && "font-semibold")}>{n.title}</span>
                        {!n.isRead && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-maroon" aria-label="Unread" />}
                      </span>
                      <span className="mt-0.5 block text-sm break-words text-muted-foreground">{n.message}</span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        <time dateTime={n.createdAt ?? undefined}>{notificationTime(n.createdAt, now)}</time>
                      </span>
                    </button>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => void markNotificationRead(n.id)}
                        className="shrink-0 self-start rounded-md px-1 py-0.5 text-xs text-muted-foreground underline-offset-2 hover:text-maroon hover:underline"
                        aria-label={`Mark “${n.title}” as read`}
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function EmptyNotifications() {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm text-muted-foreground">
      <Bell className="size-6 text-gold" aria-hidden />
      <p className="font-medium text-brown">You&apos;re all caught up</p>
      <p>Class updates, new materials, recording feedback, announcements and payments will appear here.</p>
    </div>
  );
}

export function MarkAllReadButton({ disabled }: { disabled: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={pending || disabled}
        onClick={() => startTransition(async () => setError(await markAllNotificationsRead()))}
      >
        <CheckCheck data-icon="inline-start" />
        Mark all as read
      </Button>
      {error && (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}

/** Header bell for students: unread badge and a panel with the latest notifications. */
export function NotificationBell() {
  const { items, unreadCount, loaded } = useNotifications();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => rootRef.current && !rootRef.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}
        className="relative rounded-full text-brown hover:bg-gold-soft/50"
      >
        <Bell aria-hidden />
        {unreadCount > 0 && (
          <span
            aria-hidden
            className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-maroon px-1 text-[11px] font-semibold text-cream ring-2 ring-cream"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Notifications"
          className="fixed inset-x-3 top-[4.75rem] z-50 flex max-h-[min(75vh,36rem)] flex-col overflow-hidden rounded-2xl border border-gold/30 bg-card shadow-[0_18px_40px_-12px_rgba(74,18,28,0.35)] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-[26rem]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <p className="font-heading text-lg font-semibold text-brown">Notifications</p>
            <MarkAllReadButton disabled={unreadCount === 0} />
          </div>
          <div className="overflow-y-auto overscroll-contain">
            {!loaded ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">Loading…</p>
            ) : items.length === 0 ? (
              <EmptyNotifications />
            ) : (
              <NotificationList items={items} limit={20} onOpen={() => setOpen(false)} />
            )}
          </div>
          <Link
            href="/dashboard/notifications"
            onClick={() => setOpen(false)}
            className="border-t border-border px-4 py-3 text-center text-sm font-medium text-maroon hover:bg-gold-soft/30"
          >
            View all notifications
          </Link>
        </div>
      )}
    </div>
  );
}
