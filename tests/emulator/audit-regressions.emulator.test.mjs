// Firestore + Auth EMULATOR regression tests for the website audit (docs/COMPLETE_WEBSITE_AUDIT.md):
//   * revoking a course enrolment removes the student's batch access too (Meet link, classes,
//     batch materials) while keeping the membership, so restoring brings everything back;
//   * a student can never choose their own batch at enrolment, even with a crafted request;
//   * two teachers assigning the last seat at the same time can never overbook a batch.
//
// Run with: npm run test:emulator
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

const PROJECT = "demo-swaranjanam";
const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!HOST || !AUTH_HOST) throw new Error("Run with `npm run test:emulator` (Firestore + Auth emulators).");

Object.assign(process.env, {
  FIREBASE_ADMIN_PROJECT_ID: PROJECT,
  FIREBASE_ADMIN_CLIENT_EMAIL: "emulator@demo-swaranjanam.iam.gserviceaccount.com",
  FIREBASE_ADMIN_PRIVATE_KEY: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }),
});

const { getAdminDb, getAdminAuth } = await import("@/lib/firebase/admin");
const { SESSION_COOKIE_NAME } = await import("@/lib/auth/constants");
const { setEnrollmentStatus } = await import("@/app/(account)/teacher/actions");
const { addBatchMember } = await import("@/app/(account)/teacher/batch-actions");
const { confirmSchedule } = await import("@/app/(account)/teacher/registration-actions");
const { saveMyRegistration } = await import("@/app/(account)/dashboard/registration-actions");
const { saveGuestRegistrationAction } = await import("@/app/(public)/enrol/actions");
const { getOwnBatches } = await import("@/lib/lms/server/batches");
const { listOwnClasses } = await import("@/lib/lms/server/classes");
const { getOwnLearning } = await import("@/lib/lms/server/materials");
const { Timestamp } = await import("firebase-admin/firestore");

const db = getAdminDb();
const auth = getAdminAuth();
const run = randomUUID().slice(0, 6);
const PASSWORD = `Pw-${randomUUID()}`;
const clearAll = () => fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });

async function account(label, role) {
  const email = `${label}-${run}@example.test`;
  const user = await auth.createUser({ email, password: PASSWORD, displayName: label, emailVerified: true });
  await auth.setCustomUserClaims(user.uid, { role });
  await db.collection("users").doc(user.uid).set({ email, displayName: label, role });
  const res = await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-key`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  });
  const { idToken } = await res.json();
  return { uid: user.uid, email, role, idToken, cookie: await auth.createSessionCookie(idToken, { expiresIn: 3_600_000 }) };
}
const actAs = (who) => {
  globalThis.__testCookies = who ? { [SESSION_COOKIE_NAME]: who.cookie } : {};
};
const ok = (r) => {
  assert.equal(r.ok, true, r.ok ? "" : `action failed: ${r.error} ${JSON.stringify(r.fieldErrors ?? {})}`);
  return r.data;
};
const sessionFor = (who) => ({ uid: who.uid, role: who.role, email: who.email, name: null });
const clientGet = (who, path) =>
  fetch(`http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, { headers: { Authorization: `Bearer ${who.idToken}` } });

const course = `course-${run}`;
const batch = `batch-${run}`;
const material = `material-${run}`;
const MEET = "https://meet.google.com/abc-defg-hij";
let teacher, student, applicant, rivalA, rivalB;

const enrol = (uid) => db.collection("enrollments").doc(`${course}_${uid}`).set({ studentId: uid, courseId: course, status: "active", enrolledAt: Timestamp.now(), currency: "INR" });

before(async () => {
  await clearAll();
  await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  [teacher, student, applicant, rivalA, rivalB] = await Promise.all([
    account("teacher", "teacher"),
    account("student", "student"),
    account("applicant", "student"),
    account("rivala", "student"),
    account("rivalb", "student"),
  ]);
  await db.collection("courses").doc(course).set({
    slug: course, title: "Swara Foundation", status: "published", availability: "open", teacherIds: [teacher.uid],
    pricing: { batchEnabled: true, individualEnabled: false, batchMinor: 40_000, individualMinor: null, sharedBatchMinor: null, sharedIndividualMinor: null, batchCapacity: 2 },
  });
  await db.collection("batches").doc(batch).set({ name: "Morning batch", courseId: course, courseTitle: "Swara Foundation", teacherId: teacher.uid, teacherName: "teacher", schedule: "Saturday, 07:00–08:00 IST", days: ["sat"], startTime: "07:00", endTime: "08:00", meetUrl: MEET, status: "active", memberCount: 1 });
  const accountId = `ba_${student.uid}_${course}_batch`;
  await enrol(student.uid);
  await db.collection("batchMembers").doc(`${batch}_${student.uid}`).set({ batchId: batch, studentId: student.uid, courseId: course, studentName: "Student", status: "active", accountId, seats: 1 });
  await db.collection("batchMembershipLocks").doc(`${student.uid}_${course}`).set({ batchId: batch, studentId: student.uid, courseId: course });
  await db.collection("billingAccounts").doc(accountId).set({
    studentId: student.uid, courseId: course, mode: "batch", status: "active", batchId: batch,
    advance: { status: "verified", amountMinor: 40_000, appliedMinor: 0, paymentId: "p1" }, suspension: { active: false, since: null, invoiceIds: [], liftedAt: null },
  });
  const start = Date.now() + 5 * 60_000;
  await db.collection("liveClasses").doc(`class-${run}`).set({
    studentId: student.uid, title: "Sarali varisai", startAt: Timestamp.fromMillis(start), endAt: Timestamp.fromMillis(start + 3_600_000), date: "2026-01-01", startTime: "07:00", endTime: "08:00",
    meetUrl: MEET, status: "scheduled", batchId: batch, sessionKey: `session-${run}`, billingAccountId: accountId, createdBy: teacher.uid,
  });
  await db.collection("batchMaterials").doc(material).set({ batchId: batch, courseId: course, type: "link", title: "Notes", url: "https://example.test/notes", module: "Basics", order: 1, status: "published" });
});
after(async () => {
  delete globalThis.__testCookies;
  await clearAll();
});

describe("revoking an enrolment", () => {
  const view = async () => {
    const me = sessionFor(student);
    const [[own], { classes }, [learning], direct] = await Promise.all([getOwnBatches(me), listOwnClasses(me), getOwnLearning(me), clientGet(student, `batchMaterials/${material}`)]);
    return { own, cls: classes[0], learning, direct: direct.status };
  };

  test("an active student has the Meet link, the class link and the materials", async () => {
    const v = await view();
    assert.equal(v.own.meetUrl, MEET);
    assert.equal(v.own.upcoming.length, 1);
    assert.equal(v.cls.meetUrl, MEET);
    assert.equal(v.learning.materials.length, 1);
    assert.equal(v.direct, 200);
  });

  test("a revoked student loses all of them at once, and restoring brings them back", async () => {
    actAs(teacher);
    ok(await setEnrollmentStatus(course, student.uid, "revoked"));
    const revoked = await view();
    assert.equal(revoked.own.meetUrl, null, "batch Meet link");
    assert.equal(revoked.own.upcoming.length, 0, "upcoming batch classes");
    assert.match(revoked.own.blockedReason, /access to this course/i);
    assert.equal(revoked.cls.meetUrl, null, "class Meet link");
    assert.match(revoked.cls.blockedReason, /access to this course/i);
    assert.equal(revoked.learning.materials.length, 0, "batch materials");
    assert.match(revoked.learning.blockedReason, /access to this course/i);
    assert.equal(revoked.direct, 403, "security rules refuse the direct read");
    // Nothing is deleted: the seat, membership and billing account are untouched.
    assert.equal((await db.collection("batchMembers").doc(`${batch}_${student.uid}`).get()).get("status"), "active");
    assert.equal((await db.collection("billingAccounts").doc(`ba_${student.uid}_${course}_batch`).get()).get("status"), "active");

    ok(await setEnrollmentStatus(course, student.uid, "active"));
    const restored = await view();
    assert.equal(restored.own.meetUrl, MEET);
    assert.equal(restored.cls.meetUrl, MEET);
    assert.equal(restored.learning.materials.length, 1);
    assert.equal(restored.direct, 200);
  });
});

describe("the academy, not the student, assigns the batch", () => {
  const details = (o = {}) => ({ fullName: "Applicant", age: "30", mobile: "9847000000", address: "12 Test Road, Thrissur", preferredDays: ["sat"], preferredTimes: [{ start: "07:00", end: "08:00" }], notes: "", ...o });

  test("a batch id sent with a signed-in registration is ignored", async () => {
    actAs(applicant);
    const { registrationId } = ok(await saveMyRegistration(course, "batch", details({ preferredBatchId: batch })));
    assert.equal((await db.collection("registrations").doc(registrationId).get()).get("details.preferredBatchId"), null);
  });

  test("a batch id cannot stand in for the preferred days and times", async () => {
    actAs(applicant);
    const result = await saveMyRegistration(course, "batch", details({ preferredBatchId: batch, preferredDays: [], preferredTimes: [] }));
    assert.equal(result.ok, false);
    assert.deepEqual(Object.keys(result.fieldErrors).sort(), ["preferredDays", "preferredTimes"]);
  });

  test("a batch id sent with a guest registration is ignored", async () => {
    actAs(null);
    const { registrationId } = ok(await saveGuestRegistrationAction(course, "batch", details({ email: `guest-${run}@example.test`, preferredBatchId: batch })));
    assert.equal((await db.collection("registrations").doc(registrationId).get()).get("details.preferredBatchId"), null);
  });
});

describe("a course's web address can change", () => {
  test("a paid registration made under the old address still finds its course and can be scheduled", async () => {
    const other = `solo-${run}`;
    const registration = `reg-${run}`;
    // The course was renamed (its address changed while unpublished) after this registration was paid.
    await db.collection("courses").doc(other).set({ slug: `renamed-${run}`, title: "Solo", status: "published", availability: "open", teacherIds: [teacher.uid], pricing: { batchEnabled: false, individualEnabled: true, individualMinor: 75_000 } });
    await db.collection("legacyDues").doc(applicant.uid).set({ studentId: applicant.uid, status: "no_previous_dues", note: "test", verifiedBy: teacher.uid, verifiedAt: Timestamp.now() });
    await db.collection("registrations").doc(registration).set({
      studentId: applicant.uid, courseId: other, courseSlug: `old-address-${run}`, courseTitle: "Solo", mode: "individual", enrolmentType: "individual", kind: "regular", status: "paid", initialAmountMinor: 75_000, sessionMinor: 75_000,
      details: { fullName: "Applicant", email: applicant.email, mobile: "+919847000000", age: 30, address: "12 Test Road", preferredDays: ["sat"], preferredTimes: [{ start: "07:00", end: "08:00" }], learners: [{ fullName: "Applicant", age: 30 }] },
    });
    actAs(teacher);
    ok(await confirmSchedule(registration, { days: ["wed"], start: "18:00", end: "19:00", note: "" }));
    assert.equal((await db.collection("enrollments").doc(`${other}_${applicant.uid}`).get()).get("status"), "active");
  });
});

describe("concurrent assignment", () => {
  test("two assignments racing for the last seat: exactly one succeeds and the count stays at capacity", async () => {
    for (const who of [rivalA, rivalB]) {
      await enrol(who.uid);
      await db.collection("legacyDues").doc(who.uid).set({ studentId: who.uid, status: "no_previous_dues", note: "test", verifiedBy: teacher.uid, verifiedAt: Timestamp.now() });
    }
    actAs(teacher);
    const results = await Promise.all([addBatchMember(batch, rivalA.uid), addBatchMember(batch, rivalB.uid)]);
    assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results));
    assert.equal((await db.collection("batches").doc(batch).get()).get("memberCount"), 2);
    const active = await db.collection("batchMembers").where("batchId", "==", batch).where("status", "==", "active").get();
    assert.equal(active.size, 2);
  });
});
