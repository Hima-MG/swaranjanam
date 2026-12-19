// Web push: the contract between a future authorised sender and public/sw.js.
//
// Nothing here sends a push. Sending needs VAPID keys, a place to keep each
// student's subscription and a server-side sender, none of which exist yet
// (see docs/pwa.md). In-app and email notifications are unchanged.
// Shared by server and client; no server-only imports.

import { safeNotificationLink, type NotificationType } from "@/lib/notifications/types";

/** What a student may be pushed about. */
export const PUSH_TOPICS = {
  upcoming_class: "Upcoming classes",
  new_material: "New learning materials",
  recording_feedback: "Recording feedback",
  recording_correction: "Recording corrections",
  announcement: "Academy announcements",
} as const;

export type PushTopic = keyof typeof PUSH_TOPICS;

/** Existing in-app notification types that would also go out as a push. */
export const PUSH_TOPIC_FOR_TYPE: Partial<Record<NotificationType, PushTopic>> = {
  batch_assigned: "upcoming_class",
  individual_scheduled: "upcoming_class",
  schedule_confirmed: "upcoming_class",
  class_rescheduled: "upcoming_class",
  class_cancelled: "upcoming_class",
  recording_available: "new_material",
  class_scheduled: "upcoming_class",
  class_reminder: "upcoming_class",
  material_added: "new_material",
  recording_approved: "recording_feedback",
  recording_correction: "recording_correction",
  announcement: "announcement",
};

/** The JSON body public/sw.js reads in its "push" handler. */
export interface PushPayload {
  title: string;
  body: string;
  /** Same-site path opened on tap. */
  url: string;
  /** Replaces an earlier notification with the same tag instead of stacking. */
  tag: string;
}

/**
 * Builds a push body. Keep it short and free of private details (fees, amounts,
 * feedback text): lock screens show it to anyone holding the phone.
 */
export function buildPushPayload(input: { topic: PushTopic; title: string; body?: string; link?: string; eventKey: string }): PushPayload {
  return {
    title: input.title.trim().slice(0, 120) || "Swaraanjanam",
    body: (input.body ?? "").trim().slice(0, 300),
    url: safeNotificationLink(input.link),
    tag: `${input.topic}:${input.eventKey}`.slice(0, 100),
  };
}

/** The VAPID public key, or null while push is not set up. */
export function pushPublicKey(): string | null {
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  return key ? key : null;
}
