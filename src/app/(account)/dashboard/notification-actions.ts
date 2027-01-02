"use server";

import { getAdminAuth } from "@/lib/firebase/admin";
import { runAction } from "@/lib/lms/server/access";
import { requireEnrolledActionUser } from "@/lib/lms/server/student-access";
import type { ActionResult } from "@/lib/lms/types";
import { listOwnNotifications, markAllNotificationsRead, markNotificationRead } from "@/lib/notifications/service";
import type { NotificationView } from "@/lib/notifications/types";

// Student notification bell (enrolled students; a suspended one still sees fee notices). The session uid is the only identity used: a
// student can read and update only their own notifications (checked on the
// server for every call; client SDK access is denied by the security rules).

export async function getMyNotifications(): Promise<ActionResult<{ items: NotificationView[]; unreadCount: number }>> {
  return runAction("getMyNotifications", async () => listOwnNotifications(await requireEnrolledActionUser({ allowSuspended: true })));
}

/**
 * A short-lived Firebase sign-in token for the signed-in student, used only to
 * listen to their own notifications in real time (the Firestore rules allow a
 * user to read nothing but their own notifications). The session cookie stays
 * the only credential for everything else.
 */
export async function getMyRealtimeToken(): Promise<ActionResult<{ uid: string; token: string }>> {
  return runAction("getMyRealtimeToken", async () => {
    const user = await requireEnrolledActionUser({ allowSuspended: true });
    return { uid: user.uid, token: await getAdminAuth().createCustomToken(user.uid) };
  });
}

export async function markMyNotificationRead(id: unknown): Promise<ActionResult> {
  return runAction("markMyNotificationRead", async () => {
    await markNotificationRead(await requireEnrolledActionUser({ allowSuspended: true }), id);
    return null;
  });
}

export async function markAllMyNotificationsRead(): Promise<ActionResult<{ updated: number }>> {
  return runAction("markAllMyNotificationsRead", async () => ({ updated: await markAllNotificationsRead(await requireEnrolledActionUser({ allowSuspended: true })) }));
}
