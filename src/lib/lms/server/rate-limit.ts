import "server-only";

import { createHash, createHmac } from "node:crypto";

import { Timestamp } from "firebase-admin/firestore";
import { headers } from "next/headers";

import { siteConfig } from "@/config/site";
import { clientNetwork, GUEST_REGISTRATION_LIMITS, waitLabel, type RateLimitRule } from "@/lib/lms/rate-limit";
import { AccessError } from "@/lib/lms/server/access";
import { col, db } from "@/lib/lms/server/db";

// Server-side limits for the public (signed-out) registration form.
//
// The counters live in Firestore (rateLimits/{hash}, server only: covered by the
// catch-all deny in firestore.rules), because serverless instances share no memory.
// Reads and increments happen in one transaction, so parallel requests cannot slip past.
//
//   * Per network: the visitor's IP address as set by Vercel. It does not depend on
//     anything in the form or on cookies, so changing the name, email or course, or
//     clearing cookies, does not reset it. Generous, because families, schools and
//     mobile networks share one address.
//   * Per email address: slows down attempts on one email from many networks.
//
// Every submission counts, including ones the form validation then refuses. While
// a limit is reached, further attempts are refused without being counted, so waiting
// always works. Only keyed hashes are stored, never an IP address or an email.

/** Keyed, so stored ids cannot be turned back into an IP address by trying them all. */
function counterId(rule: RateLimitRule, subject: string): string {
  const key = createHash("sha256").update(`rate-limit:${process.env.FIREBASE_ADMIN_PRIVATE_KEY ?? ""}`).digest();
  return `${rule.id}_${createHmac("sha256", key).update(subject).digest("hex").slice(0, 40)}`;
}

/** Counts one attempt against every rule, or returns how long to wait when any limit is reached. */
export async function consumeRateLimit(checks: readonly { rule: RateLimitRule; subject: string }[], nowMs = Date.now()): Promise<{ allowed: true } | { allowed: false; retryAfterMs: number }> {
  if (checks.length === 0) return { allowed: true };
  const refs = checks.map(({ rule, subject }) => col("rateLimits").doc(counterId(rule, subject)));
  return db().runTransaction(async (tx) => {
    const snaps = await tx.getAll(...refs);
    const states = snaps.map((snap, i) => {
      const expiresAtMs = (snap.get("expiresAt") as Timestamp | undefined)?.toMillis() ?? 0;
      const open = expiresAtMs > nowMs;
      return { count: open ? Number(snap.get("count")) || 0 : 0, expiresAtMs: open ? expiresAtMs : nowMs + checks[i].rule.windowMs };
    });
    const reached = states.filter((s, i) => s.count >= checks[i].rule.max);
    if (reached.length > 0) return { allowed: false as const, retryAfterMs: Math.max(...reached.map((s) => s.expiresAtMs - nowMs)) };
    states.forEach((s, i) => tx.set(refs[i], { count: s.count + 1, expiresAt: Timestamp.fromMillis(s.expiresAtMs) }));
    return { allowed: true as const };
  });
}

/**
 * Call before any other work in the guest registration action. If the counters cannot be
 * read the error is not swallowed: the registration needs the same database anyway.
 */
export async function assertGuestRegistrationAllowed(details: unknown, nowMs = Date.now()): Promise<void> {
  const network = clientNetwork(await headers());
  const rawEmail = (details as { email?: unknown } | null)?.email;
  const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase().slice(0, 254) : "";
  const result = await consumeRateLimit(
    [
      ...(network ? GUEST_REGISTRATION_LIMITS.network.map((rule) => ({ rule, subject: network })) : []),
      ...(email ? GUEST_REGISTRATION_LIMITS.email.map((rule) => ({ rule, subject: email })) : []),
    ],
    nowMs,
  );
  if (!result.allowed) {
    console.warn("[enrolment] guest registration limit reached");
    throw new AccessError(
      `We have received too many registration attempts. Please wait ${waitLabel(result.retryAfterMs)} and try again, or contact the academy on WhatsApp at ${siteConfig.contact.whatsapp} and we will help you enrol.`,
    );
  }
}

/** Removes counters whose window is over (daily scheduled job). Bounded, so it can never run long. */
export async function deleteExpiredRateLimits(nowMs = Date.now(), max = 400): Promise<number> {
  const snap = await col("rateLimits").where("expiresAt", "<=", Timestamp.fromMillis(nowMs)).limit(max).get();
  if (snap.empty) return 0;
  const batch = db().batch();
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
  return snap.size;
}
