// Firestore + Auth EMULATOR tests: only students the academy has enrolled may use the
// student area (docs/STUDENT_LOGIN_ACCESS_CONTROL_REPORT.md). The real sign-in route, guard,
// Server Actions, readers, API routes and security rules are used; nothing is mocked but cookies.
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
const { requireRole } = await import("@/lib/auth/session");
const { POST: signInRoute } = await import("@/app/api/auth/session/route");
const { GET: exportStudents } = await import("@/app/api/teacher/students/export/route");
const { GET: listUsers } = await import("@/app/api/admin/users/route");
const { requireEnrolledStudent } = await import("@/lib/lms/server/student-access");
const { getStudentCourseAccess } = await import("@/lib/lms/server/access");
const { getOwnBatches } = await import("@/lib/lms/server/batches");
const { listOwnClasses } = await import("@/lib/lms/server/classes");
const { getOwnLearning } = await import("@/lib/lms/server/materials");
const { setEnrollmentStatus } = await import("@/app/(account)/teacher/actions");
const { addBatchMember } = await import("@/app/(account)/teacher/batch-actions");
const { assignToBatch, confirmProgramme } = await import("@/app/(account)/teacher/registration-actions");
const { saveMyRegistration } = await import("@/app/(account)/dashboard/registration-actions");
const { setLessonCompleted } = await import("@/app/(account)/dashboard/actions");
const { createPracticeUpload } = await import("@/app/(account)/dashboard/practice-actions");
const { getMyNotifications } = await import("@/app/(account)/dashboard/notification-actions");
const { submitTestimonial } = await import("@/app/(account)/dashboard/testimonial-actions");
const { Timestamp } = await import("firebase-admin/firestore");

const db = getAdminDb();
const auth = getAdminAuth();
const run = randomUUID().slice(0, 6);
const PASSWORD = `Pw-${randomUUID()}`;
const course = `course-${run}`;
const batchA = `batch-a-${run}`;
const batchB = `batch-b-${run}`;
const MEET_A = "https://meet.google.com/aaa-aaaa-aaa";
const MEET_B = "https://meet.google.com/bbb-bbbb-bbb";

const clearAll = () => fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
const identity = async (method, body) => {
  const res = await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=fake-key`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, returnSecureToken: true }) });
  const json = await res.json();
  assert.equal(res.status, 200, JSON.stringify(json));
  return json;
};

/** POSTs an ID token to the real sign-in route, as the browser does; the cookie it sets becomes the session. */
async function signIn(idToken, extra = {}) {
  globalThis.__testCookies = {};
  const res = await signInRoute(
    new Request("http://localhost:3000/api/auth/session", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-host": "localhost:3000", "sec-fetch-site": "same-origin" },
      body: JSON.stringify({ idToken, ...extra }),
    }),
  );
  return { status: res.status, ...(await res.json()), cookie: globalThis.__testCookies[SESSION_COOKIE_NAME] };
}
/** An email + password account signed in through the route. Staff roles are set the way the academy does (custom claim). */
async function account(label, { claim } = {}) {
  const email = `${label}-${run}@example.test`;
  const user = await auth.createUser({ email, password: PASSWORD, displayName: label, emailVerified: true });
  if (claim) await auth.setCustomUserClaims(user.uid, { role: claim });
  const { idToken } = await identity("signInWithPassword", { email, password: PASSWORD });
  const session = await signIn(idToken);
  assert.equal(session.status, 200, session.error);
  return { uid: user.uid, email, idToken, role: session.role, cookie: session.cookie, redirectTo: session.redirectTo };
}
const googleToken = async (label) =>
  (await identity("signInWithIdp", {
    requestUri: "http://localhost:3000",
    postBody: new URLSearchParams({ providerId: "google.com", id_token: JSON.stringify({ sub: `g-${label}-${run}`, email: `${label}-${run}@example.test`, email_verified: true, name: label }) }).toString(),
  })).idToken;

const actAs = (who) => {
  globalThis.__testCookies = who ? { [SESSION_COOKIE_NAME]: who.cookie } : {};
};
const ok = (r) => {
  assert.equal(r.ok, true, r.ok ? "" : `action failed: ${r.error} ${JSON.stringify(r.fieldErrors ?? {})}`);
  return r.data;
};
const sessionOf = (who) => ({ uid: who.uid, role: "student", email: who.email, name: null });
/** What opening a guarded page does: "open", or the address the visitor is sent to. */
const openPage = async (who, options) => {
  actAs(who);
  return requireEnrolledStudent("/dashboard", options).then(() => "open", (e) => e.message.replace("redirect:", ""));
};
const firestore = (who, path, fields) =>
  fetch(`http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, {
    method: fields ? "PATCH" : "GET",
    headers: { Authorization: `Bearer ${who.idToken}`, "content-type": "application/json" },
    body: fields && JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])) }),
  }).then((r) => r.status);

const enrol = (uid, status = "active") => db.collection("enrollments").doc(`${course}_${uid}`).set({ studentId: uid, courseId: course, status, enrolledAt: Timestamp.now(), currency: "INR" });
const register = (uid, status) => db.collection("registrations").doc(`reg-${uid}`).set({ studentId: uid, courseId: course, courseSlug: course, courseTitle: "Swara Foundation", mode: "batch", kind: "regular", status, createdAt: Timestamp.now() });
async function placeInBatch(uid, batchId) {
  const accountId = `ba_${uid}_${course}_batch`;
  await db.collection("batchMembers").doc(`${batchId}_${uid}`).set({ batchId, studentId: uid, courseId: course, studentName: "Student", status: "active", accountId, seats: 1 });
  await db.collection("billingAccounts").doc(accountId).set({
    studentId: uid, courseId: course, mode: "batch", status: "active", batchId,
    advance: { status: "verified", amountMinor: 40_000, appliedMinor: 0, paymentId: "p1" }, suspension: { active: false, since: null, invoiceIds: [], liftedAt: null },
  });
}
/** A student must not reach the dashboard, any reader, any action or any document. */
async function assertLockedOut(who, message) {
  assert.equal(await openPage(who), "/account-status");
  for (const call of [() => getMyNotifications(), () => submitTestimonial({})]) {
    const r = await call();
    assert.equal(r.ok, false);
    assert.match(r.error, message);
  }
  for (const call of [() => setLessonCompleted(course, "lesson1", true), () => createPracticeUpload(course, "audio")]) assert.equal((await call()).ok, false);
  assert.equal(await getStudentCourseAccess(sessionOf(who), course), null);
  for (const b of await getOwnBatches(sessionOf(who))) assert.deepEqual([b.meetUrl, b.upcoming.length], [null, 0]);
  for (const c of (await listOwnClasses(sessionOf(who))).classes) assert.equal(c.meetUrl, null);
  for (const l of await getOwnLearning(sessionOf(who))) assert.equal(l.materials.length, 0);
  for (const path of [`batchMaterials/mat-a-${run}`, `batchMaterials/mat-b-${run}`, `courses/${course}/lessons/lesson1`]) assert.equal(await firestore(who, path), 403, path);
}

let teacher;
before(async () => {
  await clearAll();
  await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  teacher = await account("teacher", { claim: "teacher" });
  await db.collection("courses").doc(course).set({
    slug: course, title: "Swara Foundation", status: "published", availability: "open", teacherIds: [teacher.uid],
    pricing: { batchEnabled: true, individualEnabled: false, batchMinor: 40_000, individualMinor: null, sharedBatchMinor: null, sharedIndividualMinor: null, batchCapacity: 5 },
  });
  await db.collection("courses").doc(course).collection("lessons").doc("lesson1").set({ title: "Lesson", status: "published", courseId: course, order: 1 });
  for (const [id, key, meetUrl] of [[batchA, "a", MEET_A], [batchB, "b", MEET_B]]) {
    await db.collection("batches").doc(id).set({ name: `Batch ${key}`, courseId: course, courseTitle: "Swara Foundation", teacherId: teacher.uid, teacherName: "teacher", schedule: "Saturday, 07:00–08:00 IST", days: ["sat"], startTime: "07:00", endTime: "08:00", meetUrl, status: "active", memberCount: 0 });
    await db.collection("batchMaterials").doc(`mat-${key}-${run}`).set({ batchId: id, courseId: course, type: "link", title: `Notes ${key}`, url: "https://example.test/notes", module: "Basics", order: 1, status: "published" });
  }
});
after(async () => {
  delete globalThis.__testCookies;
  await clearAll();
});

describe("students without an approved enrolment", () => {
  test("1. an account that never enrolled is denied", async () => {
    const who = await account("unenrolled");
    assert.equal(who.redirectTo, "/account-status");
    await assertLockedOut(who, /only after the academy has verified your enrolment/);
  });
  test("2. a registration the academy has not verified yet is denied, also after payment", async () => {
    const who = await account("unverified");
    await register(who.uid, "paid");
    await assertLockedOut(who, /as soon as the academy has verified/);
  });
  test("3. a registration waiting for payment is denied", async () => {
    const who = await account("unpaid");
    await register(who.uid, "pending_payment");
    await assertLockedOut(who, /after your payment is verified/);
  });
  test("a batch membership without an enrolment opens nothing", async () => {
    const who = await account("stray");
    await placeInBatch(who.uid, batchA);
    await assertLockedOut(who, /verified your enrolment/);
  });
  test("8. a revoked student is denied everywhere, even while still a batch member", async () => {
    const who = await account("revoked");
    await enrol(who.uid);
    await placeInBatch(who.uid, batchA);
    assert.equal(await openPage(who), "open");
    actAs(teacher);
    ok(await setEnrollmentStatus(course, who.uid, "revoked"));
    await assertLockedOut(who, /withdrawn/);
  });
  test("9. a suspended student is denied, but can open the fee page; a disabled account loses its session", async () => {
    const who = await account("suspended");
    await enrol(who.uid);
    await placeInBatch(who.uid, batchA);
    // Suspended by the billing rules (class-billing tests cover how an overdue invoice does this).
    await db.collection("billingAccounts").doc(`ba_${who.uid}_${course}_batch`).update({ "suspension.active": true, "suspension.invoiceIds": ["inv"] });
    assert.equal(await openPage(who), "/account-status");
    assert.equal(await openPage(who, { allowSuspended: true }), "open");
    actAs(who);
    assert.match((await submitTestimonial({})).error, /unpaid after its payment deadline/);
    assert.equal(await getStudentCourseAccess(sessionOf(who), course), null);
    assert.equal(await firestore(who, `batchMaterials/mat-a-${run}`), 403);
    await auth.updateUser(who.uid, { disabled: true });
    assert.match(await openPage(who, { allowSuspended: true }), /^\/login/);
  });
});

describe("students the academy has enrolled", () => {
  test("4. registering and paying is not enough; the academy's batch assignment opens access", async () => {
    const who = await account("journey");
    actAs(who);
    const details = { fullName: "Learner", age: "30", mobile: "9847000000", address: "12 Test Road, Thrissur", preferredDays: ["sat"], preferredTimes: [{ start: "07:00", end: "08:00" }], notes: "" };
    const { registrationId } = ok(await saveMyRegistration(course, "batch", details));
    assert.equal(await openPage(who), "/account-status");
    await db.collection("registrations").doc(registrationId).update({ status: "paid" });
    assert.equal(await openPage(who), "/account-status");
    actAs(who);
    assert.equal((await assignToBatch(registrationId, batchA)).ok, false, "a student cannot assign themselves");
    // The academy first confirms there are no old dues (existing rule), then assigns the batch.
    await db.collection("legacyDues").doc(who.uid).set({ studentId: who.uid, status: "no_previous_dues", verifiedBy: teacher.uid, verifiedAt: Timestamp.now() });
    actAs(teacher);
    ok(await assignToBatch(registrationId, batchA));
    assert.equal(await openPage(who), "open");
    const again = await signIn((await identity("signInWithPassword", { email: who.email, password: PASSWORD })).idToken, { next: "/dashboard/submissions" });
    assert.equal(again.redirectTo, "/dashboard/submissions");
    assert.equal((await getOwnBatches(sessionOf(who))).length, 1);
  });
  test("5. enrolled but not in a batch: the dashboard opens without any batch content", async () => {
    const who = await account("unassigned");
    await enrol(who.uid);
    assert.equal(await openPage(who), "open");
    assert.ok(await getStudentCourseAccess(sessionOf(who), course));
    assert.deepEqual(await getOwnBatches(sessionOf(who)), []);
    assert.deepEqual(await getOwnLearning(sessionOf(who)), []);
    for (const key of ["a", "b"]) assert.equal(await firestore(who, `batchMaterials/mat-${key}-${run}`), 403);
  });
  test("6 + 7. an assigned student reaches their own batch and no other", async () => {
    const who = await account("assigned");
    await enrol(who.uid);
    await placeInBatch(who.uid, batchA);
    const start = Timestamp.fromMillis(Date.now() + 5 * 60_000);
    const cls = { studentId: who.uid, title: "Class", startAt: start, endAt: Timestamp.fromMillis(start.toMillis() + 3_600_000), date: "2026-01-01", startTime: "07:00", endTime: "08:00", status: "scheduled", billingAccountId: `ba_${who.uid}_${course}_batch`, createdBy: teacher.uid };
    await db.collection("liveClasses").doc(`own-${run}`).set({ ...cls, batchId: batchA, meetUrl: MEET_A, sessionKey: "a" });
    await db.collection("liveClasses").doc(`other-${run}`).set({ ...cls, batchId: batchB, meetUrl: MEET_B, sessionKey: "b" });
    assert.deepEqual((await getOwnBatches(sessionOf(who))).map((b) => [b.id, b.meetUrl]), [[batchA, MEET_A]]);
    assert.deepEqual((await getOwnLearning(sessionOf(who))).map((l) => l.materials.map((m) => m.title)), [["Notes a"]]);
    const links = new Map((await listOwnClasses(sessionOf(who))).classes.map((c) => [c.id, c.meetUrl]));
    assert.deepEqual([links.get(`own-${run}`), links.get(`other-${run}`)], [MEET_A, null]);
    assert.equal(await firestore(who, `batchMaterials/mat-a-${run}`), 200);
    assert.equal(await firestore(who, `batchMaterials/mat-b-${run}`), 403);
    assert.equal(await firestore(who, `batches/${batchB}`), 403, "the batch record holds the Meet link");
  });
});

describe("staff", () => {
  const staffWorks = async (who) => {
    assert.deepEqual([who.role, who.redirectTo], ["teacher", "/teacher"]);
    actAs(who);
    assert.equal((await requireRole("teacher", "/teacher")).uid, who.uid);
    assert.equal((await exportStudents(new Request("http://localhost:3000/api/teacher/students/export"))).status, 200);
    assert.equal((await listUsers()).status, 200);
  };
  test("10. a teacher signs in without any enrolment", () => staffWorks(teacher));
  test("11. an admin (the legacy `admin` claim) signs in as staff", async () => staffWorks(await account("admin", { claim: "admin" })));
  test("12. the academy owner: an account whose staff role is stored on its profile keeps full access", async () => {
    // There is no separate "super admin" role in this application; the owner is a teacher/admin account.
    const email = `owner-${run}@example.test`;
    const user = await auth.createUser({ email, password: PASSWORD, emailVerified: true });
    await db.collection("users").doc(user.uid).set({ email, role: "teacher" });
    const s = await signIn((await identity("signInWithPassword", { email, password: PASSWORD })).idToken);
    await staffWorks({ uid: user.uid, ...s });
  });
  test("a staff account is never treated as an enrolled student", async () => assert.equal(await openPage(teacher), "/teacher"));
});

describe("13. Google sign-in", () => {
  test("a new Google account gets a session but no student access, and no enrolment is created", async () => {
    const s = await signIn(await googleToken("newgoogle"));
    assert.deepEqual([s.status, s.role, s.redirectTo], [200, "student", "/account-status"]);
    const { uid } = await auth.verifySessionCookie(s.cookie);
    assert.equal((await db.collection("users").doc(uid).get()).get("role"), "student");
    for (const c of ["enrollments", "batchMembers", "registrations"]) assert.equal((await db.collection(c).where("studentId", "==", uid).get()).size, 0, c);
    assert.equal(await openPage(s), "/account-status");
    // It can still register for a course.
    assert.equal((await signIn(await googleToken("newgoogle"), { next: `/dashboard/enrol/${course}` })).redirectTo, `/dashboard/enrol/${course}`);
    // Enrolled by the academy: the same Google sign-in now opens the dashboard; revoked: closed again.
    await enrol(uid);
    assert.equal((await signIn(await googleToken("newgoogle"))).redirectTo, "/dashboard");
    await enrol(uid, "revoked");
    assert.equal((await signIn(await googleToken("newgoogle"))).redirectTo, "/account-status");
  });
  test("a teacher's Google account goes to the staff area", async () => {
    const first = await signIn(await googleToken("gteacher"));
    const { uid } = await auth.verifySessionCookie(first.cookie);
    await auth.setCustomUserClaims(uid, { role: "teacher" });
    const s = await signIn(await googleToken("gteacher"));
    assert.deepEqual([s.role, s.redirectTo], ["teacher", "/teacher"]);
  });
});

describe("14 + 15. direct requests and changed values", () => {
  test("API routes and staff actions refuse students and visitors", async () => {
    const who = await account("caller");
    await enrol(who.uid);
    for (const [caller, status] of [[who, 403], [null, 401]]) {
      actAs(caller);
      assert.equal((await exportStudents(new Request("http://localhost:3000/api/teacher/students/export"))).status, status);
      assert.equal((await listUsers()).status, status);
      for (const call of [() => assignToBatch(`reg-${who.uid}`, batchB), () => confirmProgramme(`reg-${who.uid}`), () => setEnrollmentStatus(course, who.uid, "active"), () => addBatchMember(batchB, who.uid)]) {
        assert.equal((await call()).ok, false);
      }
    }
    assert.equal((await db.collection("batchMembers").where("studentId", "==", who.uid).get()).size, 0);
  });
  test("role, enrolment or redirect values sent to the sign-in route are ignored", async () => {
    const who = await account("forger");
    const { idToken } = await identity("signInWithPassword", { email: who.email, password: PASSWORD });
    const s = await signIn(idToken, { role: "teacher", status: "active", profile: { displayName: "x", role: "teacher", enrolled: true }, next: "/teacher" });
    assert.deepEqual([s.role, s.redirectTo], ["student", "/account-status"]);
    assert.equal((await db.collection("users").doc(who.uid).get()).get("role"), "student");
    actAs({ cookie: "forged.session.cookie" });
    assert.match(await requireEnrolledStudent("/dashboard").catch((e) => e.message), /redirect:\/login/);
  });
  test("the security rules refuse every self-granted right and other people's records", async () => {
    const who = await account("writer");
    const other = await account("other");
    await register(other.uid, "paid");
    await register(who.uid, "pending_payment");
    await enrol(other.uid);
    const writes = [
      [`users/${who.uid}`, { role: "teacher" }],
      [`enrollments/${course}_${who.uid}`, { studentId: who.uid, courseId: course, status: "active" }],
      [`batchMembers/${batchA}_${who.uid}`, { studentId: who.uid, batchId: batchA, courseId: course, status: "active" }],
      [`registrations/reg-${who.uid}`, { status: "paid" }],
      [`payments/fake-${run}`, { studentId: who.uid, status: "verified" }],
      [`billingAccounts/ba_${who.uid}_${course}_batch`, { studentId: who.uid, status: "active" }],
      [`batches/${batchA}`, { teacherId: who.uid }],
    ];
    for (const [path, fields] of writes) assert.equal(await firestore(who, path, fields), 403, `write ${path}`);
    for (const path of [`users/${other.uid}`, `enrollments/${course}_${other.uid}`, `registrations/reg-${other.uid}`, `batches/${batchA}`]) assert.equal(await firestore(who, path), 403, `read ${path}`);
    assert.equal(await openPage(who), "/account-status");
  });
});
