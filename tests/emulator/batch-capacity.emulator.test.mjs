// Firestore + Auth EMULATOR tests: batch capacity is set per course (its
// "Maximum batch capacity" pricing setting, 1-100), not a fixed per-batch
// field. Exercises the real transaction (addMemberTx/removeMemberTx), the
// real teacher Server Actions (createBatch/addBatchMember/removeBatchMember),
// the teacher-dashboard readers (listBatches/getBatchDetail), and the public
// seat-counting read (publicBatchesForCourse) at scale (1, 50, 100 students)
// and at the capacity boundary.
//
// Run with: npm run test:emulator
import assert from "node:assert/strict";
import { randomUUID, generateKeyPairSync } from "node:crypto";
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
const { addMemberTx, removeMemberTx, createBatchRecord, mapBatch, listBatches, listTeachers, getBatchDetail, publicBatchesForCourse } = await import("@/lib/lms/server/batches");
const batchActions = await import("@/app/(account)/teacher/batch-actions");
const { FieldValue } = await import("firebase-admin/firestore");

const db = getAdminDb();
const auth = getAdminAuth();
const run = randomUUID().slice(0, 6).replace(/-/g, "");
const id = (s) => `${s}-${run}`;
const realFetch = globalThis.fetch;
const clearAll = () => realFetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });

const PASSWORD = `Pw-${randomUUID()}`;
async function account(label, role) {
  const email = `${label}-${run}@example.test`;
  const user = await auth.createUser({ email, password: PASSWORD, displayName: label, emailVerified: true });
  if (role === "teacher") await auth.setCustomUserClaims(user.uid, { role: "teacher" });
  await db.collection("users").doc(user.uid).set({ email, displayName: label, role });
  const res = await realFetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-key`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  });
  const { idToken } = await res.json();
  const cookie = await auth.createSessionCookie(idToken, { expiresIn: 60 * 60 * 1000 });
  return { uid: user.uid, email, cookie };
}
const actAs = (who) => { globalThis.__testCookies = who ? { [SESSION_COOKIE_NAME]: who.cookie } : {}; };
const ok = (result) => { assert.equal(result.ok, true, result.ok ? "" : `action failed: ${result.error} ${JSON.stringify(result.fieldErrors ?? {})}`); return result.data; };

// synthetic (no real Auth account) learners, like the capacity tests in class-billing.emulator.test.mjs
const course = id("course");
async function enroll(studentId) {
  await Promise.all([
    db.collection("enrollments").doc(`${course}_${studentId}`).set({ id: `${course}_${studentId}`, studentId, courseId: course, status: "active", agreedFee: null, currency: "INR" }),
    db.collection("legacyDues").doc(studentId).set({ studentId, status: "no_previous_dues", note: "test", verifiedBy: teacher.uid, verifiedByEmail: teacher.email, verifiedAt: FieldValue.serverTimestamp() }),
  ]);
}
async function newBatch(name, opts = {}) {
  const ref = db.collection("batches").doc(id(name));
  await ref.set({ name, courseId: course, courseTitle: "Swara Foundation", teacherId: teacher.uid, teacherName: "Teacher", schedule: "Sat 7 PM", meetUrl: "https://meet.google.com/abc-defg-hij", memberCount: 0, status: "active", ...opts });
  return ref.id;
}
/** Adds `count` fresh synthetic learners to `batchId`, one at a time (as a teacher would), returning their uids. */
async function addLearners(batchId, count, prefix) {
  const uids = Array.from({ length: count }, (_, i) => id(`${prefix}${i}`));
  await Promise.all(uids.map(enroll));
  for (const uid of uids) await addMemberTx(teacher, batchId, { uid, name: uid });
  return uids;
}

let teacher;
before(async () => {
  await clearAll();
  await realFetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  teacher = await account("teacher", "teacher");
  teacher.role = "teacher";
  // Capacity is set to the maximum (100) so the large-batch tests below keep exercising scale.
  await db.collection("courses").doc(course).set({
    title: "Swara Foundation", slug: id("sf"), status: "published", teacherIds: [teacher.uid],
    pricing: { batchEnabled: true, batchMinor: 40_000, individualEnabled: true, individualMinor: 75_000, batchCapacity: 100 },
  });
});
after(async () => { delete globalThis.__testCookies; await clearAll(); });

describe("batch capacity is set by the course, not a fixed per-batch limit", () => {
  test("a batch can be created and hold exactly 1 student, through the real Server Actions", async () => {
    actAs(teacher);
    const student = await account(`solo-${run}`, "student");
    await enroll(student.uid);
    const { batchId } = ok(await batchActions.createBatch({ name: "Solo batch", courseId: course, teacherId: teacher.uid, days: ["sat"], startTime: "19:00", endTime: "20:00", meetUrl: "https://meet.google.com/abc-defg-hij", status: "active" }));
    ok(await batchActions.addBatchMember(batchId, student.uid));
    const detail = await getBatchDetail(teacher, batchId);
    assert.equal(detail.batch.memberCount, 1);
    assert.equal(detail.members.filter((m) => m.status === "active").length, 1);
    assert.equal((await listBatches(teacher)).find((b) => b.id === batchId).memberCount, 1);
  });

  test("a batch can hold 50 students, added one at a time, with the count correct at every step", async () => {
    const batchId = await newBatch("fifty");
    const uids = Array.from({ length: 50 }, (_, i) => id(`fifty${i}`));
    await Promise.all(uids.map(enroll));
    for (let i = 0; i < uids.length; i++) {
      await addMemberTx(teacher, batchId, { uid: uids[i], name: uids[i] });
      if (i === 0 || i === 24 || i === 49) {
        assert.equal((await db.collection("batches").doc(batchId).get()).get("memberCount"), i + 1, `memberCount after adding student ${i + 1}`);
      }
    }
    const detail = await getBatchDetail(teacher, batchId);
    assert.equal(detail.batch.memberCount, 50);
    assert.equal(detail.members.length, 50);
    assert.equal((await listBatches(teacher)).find((b) => b.id === batchId).memberCount, 50);
  });

  test("a batch can hold up to the course's configured capacity (100 here), and the 101st student is rejected", async () => {
    const batchId = await newBatch("hundred");
    await addLearners(batchId, 100, "h");
    assert.equal((await db.collection("batches").doc(batchId).get()).get("memberCount"), 100);
    const detail = await getBatchDetail(teacher, batchId);
    assert.equal(detail.batch.memberCount, 100);
    assert.equal(detail.members.length, 100);
    assert.equal(detail.batch.capacity, 100);
    assert.equal(detail.batch.seatsAvailable, 0);

    // A batch already at the course's configured capacity refuses one more, through the real Server Action.
    actAs(teacher);
    const student1 = await account(`more1-${run}`, "student");
    await enroll(student1.uid);
    const rejected = await batchActions.addBatchMember(batchId, student1.uid);
    assert.equal(rejected.ok, false);
    assert.match(rejected.error, /full/);

    // Removing a student frees a seat; the freed seat can then be filled.
    const [first] = (await getBatchDetail(teacher, batchId)).members;
    ok(await batchActions.removeBatchMember(batchId, first.studentId, "test cleanup"));
    const afterRemove = await getBatchDetail(teacher, batchId);
    assert.equal(afterRemove.batch.memberCount, 99);
    assert.equal(afterRemove.batch.seatsAvailable, 1);
    ok(await batchActions.addBatchMember(batchId, student1.uid));
    assert.equal((await getBatchDetail(teacher, batchId)).batch.memberCount, 100);

    // Duplicate assignment is still refused, even in a batch this large.
    await assert.rejects(addMemberTx(teacher, batchId, { uid: student1.uid, name: student1.uid }), /already in this batch/);

    // The teacher batches list and the batch detail page agree on the actual count.
    assert.equal((await listBatches(teacher)).find((b) => b.id === batchId).memberCount, 100);
  });

  test("a small-capacity course rejects an add past its configured capacity, with a clear error", async () => {
    const smallCourse = id("small-course");
    await db.collection("courses").doc(smallCourse).set({
      title: "Little Swaras", slug: id("ls"), status: "published", teacherIds: [teacher.uid],
      pricing: { batchEnabled: true, batchMinor: 40_000, individualEnabled: true, individualMinor: 75_000, batchCapacity: 2 },
    });
    const ref = db.collection("batches").doc(id("small-batch"));
    await ref.set({ name: "Tiny batch", courseId: smallCourse, courseTitle: "Little Swaras", teacherId: teacher.uid, teacherName: "Teacher", schedule: "Sun 5 PM", meetUrl: "https://meet.google.com/abc-defg-hij", memberCount: 0, status: "active" });
    const batchId = ref.id;
    async function enrollInSmallCourse(studentId) {
      await Promise.all([
        db.collection("enrollments").doc(`${smallCourse}_${studentId}`).set({ id: `${smallCourse}_${studentId}`, studentId, courseId: smallCourse, status: "active", agreedFee: null, currency: "INR" }),
        db.collection("legacyDues").doc(studentId).set({ studentId, status: "no_previous_dues", note: "test", verifiedBy: teacher.uid, verifiedByEmail: teacher.email, verifiedAt: FieldValue.serverTimestamp() }),
      ]);
    }
    const [a, b, c] = [id("tiny-a"), id("tiny-b"), id("tiny-c")];
    await Promise.all([a, b, c].map(enrollInSmallCourse));
    await addMemberTx(teacher, batchId, { uid: a, name: a });
    await addMemberTx(teacher, batchId, { uid: b, name: b });
    assert.equal((await db.collection("batches").doc(batchId).get()).get("memberCount"), 2);
    await assert.rejects(addMemberTx(teacher, batchId, { uid: c, name: c }), /full \(2 learners\)/);

    // publicBatchesForCourse (the public website's read) agrees: 0 seats left, marked full.
    const [publicBatch] = await publicBatchesForCourse(smallCourse);
    assert.equal(publicBatch.capacity, 2);
    assert.equal(publicBatch.seatsAvailable, 0);
    assert.equal(publicBatch.full, true);

    // Freeing a seat is reflected immediately in both reads.
    await removeMemberTx(teacher, batchId, a, "test cleanup");
    assert.equal((await publicBatchesForCourse(smallCourse))[0].seatsAvailable, 1);
    assert.equal((await publicBatchesForCourse(smallCourse))[0].full, false);
  });

  test("a batch's own stale `capacity` field (written by an older version) is ignored; the course's setting is what's enforced", async () => {
    // Simulates a pre-existing Firestore document from before capacity moved to the
    // course level. That stale field says "full at 5" — it is never read; the course's
    // configured capacity (100, from `before()`) is what's actually checked.
    const batchId = await newBatch("legacy", { capacity: 5, memberCount: 5 });
    const uid = id("legacy-extra");
    await enroll(uid);
    await addMemberTx(teacher, batchId, { uid, name: uid });
    const stored = await db.collection("batches").doc(batchId).get();
    assert.equal(stored.get("memberCount"), 6);
    assert.equal(stored.get("capacity"), 5, "the old field is left exactly as it was — existing data is never modified");
    assert.equal(mapBatch(stored).memberCount, 6);
  });

  test("createBatchRecord never writes a capacity field", async () => {
    const batchId = await createBatchRecord(teacher, {
      name: "No capacity field",
      course: { id: course, title: "Swara Foundation" },
      teacher: { uid: teacher.uid, name: "Teacher" },
      weekly: { days: ["sun"], start: "10:00", end: "11:00" },
      meetUrl: null,
      active: true,
    });
    assert.equal((await db.collection("batches").doc(batchId).get()).get("capacity"), undefined);
  });
});

// Reproduces "the teacher dropdown shows a name, but submitting rejects it with
// 'Choose a teacher.'": listTeachers() (the dropdown) and teacherFor() (the
// Server Action's validation) must always agree on who counts as a teacher.
describe("teacher assignment: dropdown and validation agree on who is a valid teacher", () => {
  test("a teacher promoted by writing the Firestore profile role directly (no custom claim) is listed and assignable", async () => {
    const user = await auth.createUser({ email: `profile-only-${run}@example.test`, displayName: "Profile Only Teacher" });
    await db.collection("users").doc(user.uid).set({ email: user.email, displayName: "Profile Only Teacher", role: "teacher" });
    const teachers = await listTeachers(teacher);
    assert.ok(teachers.some((t) => t.uid === user.uid), "listed as a selectable teacher");
    actAs(teacher);
    const { batchId } = ok(
      await batchActions.createBatch({ name: "Profile-only teacher's batch", courseId: course, teacherId: user.uid, days: ["sun"], startTime: "09:00", endTime: "10:00", meetUrl: null, status: "active" }),
    );
    assert.equal((await db.collection("batches").doc(batchId).get()).get("teacherId"), user.uid);
  });

  test("an account whose Auth custom claim disagrees with its Firestore profile ('student' claim, 'teacher' profile) is not listed, and is rejected if assigned anyway", async () => {
    const user = await auth.createUser({ email: `claim-conflict-${run}@example.test`, displayName: "Swaraanjanam Music academy" });
    // Signed up as a student first (claim set), then promoted by editing the Firestore
    // profile directly instead of running `npm run set-role` (which would also update the claim).
    await auth.setCustomUserClaims(user.uid, { role: "student" });
    await db.collection("users").doc(user.uid).set({ email: user.email, displayName: "Swaraanjanam Music academy", role: "teacher" });
    const teachers = await listTeachers(teacher);
    assert.ok(!teachers.some((t) => t.uid === user.uid), "not offered as a selectable teacher while the claim disagrees");
    actAs(teacher);
    const result = await batchActions.createBatch({ name: "Should not be created", courseId: course, teacherId: user.uid, days: ["sun"], startTime: "09:00", endTime: "10:00", meetUrl: null, status: "active" });
    assert.equal(result.ok, false);
    assert.equal(result.fieldErrors?.teacherId, "Choose a teacher.");
  });

  test("a Firestore profile with role 'teacher' but no matching Firebase Auth account is not listed, and is rejected if assigned anyway", async () => {
    const orphanId = id("orphan-teacher-doc");
    await db.collection("users").doc(orphanId).set({ displayName: "Swaraanjanam Music academy", role: "teacher" });
    const teachers = await listTeachers(teacher);
    assert.ok(!teachers.some((t) => t.uid === orphanId), "not offered: no real account backs this profile");
    actAs(teacher);
    const result = await batchActions.createBatch({ name: "Should not be created", courseId: course, teacherId: orphanId, days: ["sun"], startTime: "09:00", endTime: "10:00", meetUrl: null, status: "active" });
    assert.equal(result.ok, false);
    assert.equal(result.fieldErrors?.teacherId, "Choose a teacher.");
  });
});
