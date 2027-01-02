import type { Metadata } from "next";
import { Suspense } from "react";

import { NotificationHistory } from "@/app/(account)/dashboard/notifications/notification-history";
import { requireEnrolledStudent } from "@/lib/lms/server/student-access";

export const metadata: Metadata = { title: "Notifications" };

async function Guarded() {
  // Server-side guard; the list itself is read through the student's own session.
  await requireEnrolledStudent("/dashboard/notifications", { allowSuspended: true });
  return <NotificationHistory />;
}

export default function NotificationsPage() {
  return (
    <Suspense fallback={<p className="px-4 py-16 text-center text-sm text-muted-foreground">Loading…</p>}>
      <Guarded />
    </Suspense>
  );
}
