// Firestore + Auth EMULATOR tests for the guest registration limits, through the real Server Action:
//   * changing the name, email, course or cookies does not reset the limit of a network;
//   * parallel requests cannot slip past it, and refused attempts write no registration;
//   * another network, and the same one after the wait, can register normally;
//   * browsers can never read or change the counters, and no IP address or email is stored.
//
// Run with: npm run test:emulator
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";

const PROJECT = "demo-swaranjanam";
const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!HOST || !AUTH_HOST) throw new Error("Run with `npm run test:emulator` (Firestore + Auth emulators).");

Object.assign(process.env, {
  VERCEL: "1",
  FIREBASE_ADMIN_PROJECT_ID: PROJECT,
  FIREBASE_ADMIN_CLIENT_EMAIL: "emulator@demo-swaranjanam.iam.gserviceaccount.com",
  FIREBASE_ADMIN_PRIVATE_KEY: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }),
});

const { getAdminDb } = await import("@/lib/firebase/admin");
const { saveGuestRegistrationAction } = await import("@/app/(public)/enrol/actions");
const { GUEST_REGISTRATION_LIMITS } = await import("@/lib/lms/rate-limit");
const { assertGuestRegistrationAllowed, deleteExpiredRateLimits } = await import("@/lib/lms/server/rate-limit");

const db = getAdminDb();
const NETWORK_MAX = GUEST_REGISTRATION_LIMITS.network[0].max;
const EMAIL_MAX = GUEST_REGISTRATION_LIMITS.email[0].max;
const IP = "203.0.113.7";
const slug = `course-${randomUUID().slice(0, 6)}`;
const clearAll = () => fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });

const visitor = (ip) => {
  globalThis.__testCookies = {};
  globalThis.__testHeaders = { "x-forwarded-for": ip };
};
const details = (over = {}) => ({
  fullName: "Asha Nair",
  age: "30",
  email: `asha-${randomUUID().slice(0, 8)}@example.test`,
  mobile: "9847000000",
  address: "12 Test Road, Thrissur",
  preferredDays: ["sat"],
  preferredTimes: [{ start: "07:00", end: "08:00" }],
  notes: "",
  ...over,
});
const register = (d = details(), s = slug) => saveGuestRegistrationAction(s, "batch", d);
const LIMITED = /too many registration attempts.*try again/i;
const registrations = async () => (await db.collection("registrations").count().get()).data().count;

before(() => assert.match(HOST, /^(127\.0\.0\.1|localhost)/));
beforeEach(async () => {
  await clearAll();
  await db.collection("courses").doc("c1").set({
    slug, title: "Swara Foundation", status: "published", availability: "open", teacherIds: [],
    pricing: { batchEnabled: true, individualEnabled: false, batchMinor: 40_000, individualMinor: null, sharedBatchMinor: null, sharedIndividualMinor: null, batchCapacity: 5 },
  });
  visitor(IP);
});
after(async () => {
  globalThis.__testHeaders = undefined;
  await clearAll();
});

describe("guest registration limits", () => {
  test("changing the form values, the course or the cookies does not reset the limit", async () => {
    for (let i = 0; i < NETWORK_MAX; i++) {
      visitor(IP); // a fresh browser each time
      // Attempts that fail validation, or name a course that does not exist, count as well.
      const r = i % 3 === 0 ? await register(details({ fullName: `Visitor ${i}` })) : i % 3 === 1 ? await register(details({ fullName: "" })) : await register(details(), `missing-${i}`);
      assert.equal(r.ok, i % 3 === 0, r.error);
      if (!r.ok) assert.doesNotMatch(r.error, LIMITED);
    }
    const before = await registrations();
    visitor(IP);
    const refused = await register(details({ fullName: "Somebody Else" }));
    assert.equal(refused.ok, false);
    assert.match(refused.error, LIMITED);
    assert.match(refused.error, /about \d+ minutes|about a minute/);
    assert.equal(await registrations(), before, "nothing is stored for a refused attempt");
    assert.deepEqual(globalThis.__testCookies, {}, "no checkout cookie is set");

    visitor("198.51.100.20");
    const other = await register();
    assert.equal(other.ok, true, other.error);
  });

  test("requests sent at the same time cannot slip past the limit", { timeout: 60_000 }, async () => {
    const results = await Promise.allSettled(Array.from({ length: NETWORK_MAX + 15 }, () => assertGuestRegistrationAllowed(details())));
    const allowed = results.filter((r) => r.status === "fulfilled").length;
    assert.ok(allowed <= NETWORK_MAX, `${allowed} attempts were allowed`);
    assert.ok(allowed > 0);
  });

  test("waiting works, and refused attempts do not make the wait longer", async () => {
    const start = Date.now();
    const window = GUEST_REGISTRATION_LIMITS.network[0].windowMs;
    for (let i = 0; i < NETWORK_MAX; i++) await assertGuestRegistrationAllowed(details(), start);
    for (const at of [start + 1, start + window - 1]) await assert.rejects(assertGuestRegistrationAllowed(details(), at), LIMITED);
    await assertGuestRegistrationAllowed(details(), start + window);
  });

  test("one email address is limited across networks, without blocking other emails", async () => {
    const email = "asha@example.test";
    for (let i = 0; i < EMAIL_MAX; i++) {
      visitor(`198.51.100.${i + 1}`);
      await assertGuestRegistrationAllowed({ email });
    }
    visitor("198.51.100.200");
    await assert.rejects(assertGuestRegistrationAllowed({ email: "  ASHA@example.test " }), LIMITED);
    await assertGuestRegistrationAllowed({ email: "ravi@example.test" });
  });

  test("a student who corrects the form several times can still register", async () => {
    const email = "patient@example.test";
    for (let i = 0; i < 5; i++) assert.equal((await register(details({ email, fullName: "" }))).ok, false);
    const r = await register(details({ email }));
    assert.equal(r.ok, true, r.error);
  });

  test("counters hold no IP address or email, and browsers cannot reach them", async () => {
    await assertGuestRegistrationAllowed({ email: "asha@example.test" });
    const snap = await db.collection("rateLimits").get();
    assert.equal(snap.size, 3);
    const stored = JSON.stringify(snap.docs.map((d) => [d.id, d.data()]));
    assert.ok(!stored.includes(IP) && !stored.includes("asha"));
    const url = `http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents/rateLimits/${snap.docs[0].id}`;
    assert.equal((await fetch(url)).status, 403);
    assert.equal((await fetch(url, { method: "DELETE" })).status, 403);
  });

  test("the daily job removes only counters whose window is over", async () => {
    const start = Date.now();
    await assertGuestRegistrationAllowed({ email: "asha@example.test" }, start);
    assert.equal(await deleteExpiredRateLimits(start + 61 * 60_000), 2);
    assert.equal((await db.collection("rateLimits").get()).size, 1);
  });
});
