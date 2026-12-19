"use client";

// Real-time listener for the signed-in student's own notifications.
//
// The app's session is an HttpOnly cookie; the browser's Firebase SDK is
// normally signed out. For this listener only, the server issues a short-lived
// sign-in token for the student (getMyRealtimeToken), used in a separate,
// in-memory Firebase app. The Firestore rules let it read nothing but that
// student's notifications; it can write nothing. All loading is lazy.

import { getMyRealtimeToken } from "@/app/(account)/dashboard/notification-actions";
import { firebaseConfig, isFirebaseClientConfigured } from "@/lib/firebase/client";
import { NOTIFICATION_TYPES, safeNotificationLink, type NotificationType, type NotificationView } from "@/lib/notifications/types";

const APP_NAME = "notifications";
let emulatorsConnected = false;

export async function listenToOwnNotifications(onItems: (items: NotificationView[]) => void, onError: () => void): Promise<() => void> {
  if (!isFirebaseClientConfigured()) throw new Error("firebase/not-configured");
  const ticket = await getMyRealtimeToken();
  if (!ticket.ok) throw new Error("realtime/not-authorised");
  const [{ getApp, getApps, initializeApp }, authSdk, fs] = await Promise.all([import("firebase/app"), import("firebase/auth"), import("firebase/firestore")]);
  const app = getApps().some((a) => a.name === APP_NAME) ? getApp(APP_NAME) : initializeApp(firebaseConfig, APP_NAME);
  const auth = authSdk.getAuth(app);
  const db = fs.getFirestore(app);
  // Local testing only (npm run dev:emulator): never set in production.
  if (!emulatorsConnected) {
    const authHost = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST;
    const dbHost = process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST;
    if (authHost) authSdk.connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
    if (dbHost) {
      const [host, port] = dbHost.split(":");
      fs.connectFirestoreEmulator(db, host, Number(port));
    }
    emulatorsConnected = true;
  }
  await authSdk.setPersistence(auth, authSdk.inMemoryPersistence);
  await authSdk.signInWithCustomToken(auth, ticket.data.token);
  const unsubscribe = fs.onSnapshot(
    fs.query(fs.collection(db, "notifications"), fs.where("userId", "==", ticket.data.uid), fs.limit(300)),
    (snap) =>
      onItems(
        snap.docs.map((doc) => {
          const d = doc.data();
          const createdAt = d.createdAt && typeof d.createdAt.toDate === "function" ? (d.createdAt.toDate() as Date).toISOString() : null;
          return {
            id: doc.id,
            type: (NOTIFICATION_TYPES as readonly string[]).includes(d.type) ? (d.type as NotificationType) : "registration_submitted",
            title: String(d.title ?? ""),
            message: String(d.message ?? ""),
            link: safeNotificationLink(d.link),
            isRead: d.isRead === true,
            createdAt,
          };
        }),
      ),
    () => onError(),
  );
  return () => {
    unsubscribe();
    void authSdk.signOut(auth).catch(() => undefined);
  };
}
