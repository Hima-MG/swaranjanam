// Firestore + Auth EMULATOR tests: admin-controlled batch allocation.
//
// Students see each course's batch timings and seats left but never choose,
// request or reserve a batch. After their (Test Mode, faked locally) payment is
// verified, the registration waits "pending batch allocation" until an
// administrator/teacher assigns it from the dashboard. Seats left are
// recalculated from Batch Management on every assignment, removal and transfer,
// and can never go negative or overbook — even if a batch's counter drifted.
//
// Walks the academy's acceptance workflow end to end with the real Server
// Actions, transactions and readers. No network, no real money.
//
// Run with: npm run test:emulator
import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync, randomUUID } from "node:crypto";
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
const { addMemberTx, getOwnBatches, publicBatchesForCourse, listBatches } = await import("@/lib/lms/server/batches");
const batchActions = await import("@/app/(account)/teacher/batch-actions");
const registrationActions = await import("@/app/(account)/teacher/registration-actions");
const regs = await import("@/lib/lms/server/registrations");
const gateway = await import("@/lib/lms/server/gateway");
const { seatsLeftLabel } = await import("@/lib/lms/batch-availability");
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
  await auth.setCustomUserClaims(user.uid, { role });
  await db.collection("users").doc(user.uid).set({ email, displayName: label, role });
  const res = await realFetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-key`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  });
  const { idToken } = await res.json();
  const cookie = await auth.createSessionCookie(idToken, { expiresIn: 60 * 60 * 1000 });
  return { uid: user.uid, email, name: label, role, cookie };
}
const actAs = (who) => {
  globalThis.__testCookies = who ? { [SESSION_COOKIE_NAME]: who.cookie } : {};
};
const ok = (result) => {
  assert.equal(result.ok, true, result.ok ? "" : `action failed: ${result.error} ${JSON.stringify(result.fieldErrors ?? {})}`);
  return result.data;
};

// --- Razorpay Test Mode, faked locally (fake test credentials; no network) ---
const ENV = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "RAZORPAY_TEST_FIREBASE_PROJECTS"];
const savedEnv = {};
const KEY_SECRET = `fake_${randomUUID()}`;
const razorpay = { orders: 0, payments: new Map() };
const sign = (orderId, paymentId) => createHmac("sha256", KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");

const course = id("swara");
const slug = `swara-${run}`;
const otherCourse = id("little");
const NOW = new Date().toISOString();
const details = (overrides = {}) => ({
  fullName: "Anjali Menon",
  email: "anjali@example.test",
  mobile: "+919847000000",
  age: "34",
  address: "12 Temple Road, Thrissur",
  notes: "",
  ...overrides,
});

let teacher;
const enrolled = async (studentId) => {
  await Promise.all([
    db.collection("enrollments").doc(`${course}_${studentId}`).set({ id: `${course}_${studentId}`, studentId, courseId: course, status: "active", agreedFee: null, currency: "INR" }),
    clearDues(studentId),
  ]);
};
const clearDues = (studentId) =>
  db.collection("legacyDues").doc(studentId).set({ studentId, status: "no_previous_dues", note: "test", verifiedBy: teacher.uid, verifiedByEmail: teacher.email, verifiedAt: FieldValue.serverTimestamp() });
const publicView = async (batchId) => (await publicBatchesForCourse(course)).find((b) => b.id === batchId);

before(async () => {
  await clearAll();
  await realFetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  for (const k of ENV) savedEnv[k] = process.env[k];
  Object.assign(process.env, { RAZORPAY_KEY_ID: "rzp_test_FakeKey123", RAZORPAY_KEY_SECRET: KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: `whsec_${randomUUID()}`, RAZORPAY_TEST_FIREBASE_PROJECTS: "" });
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (!u.startsWith("https://api.razorpay.com/")) return realFetch(url, init);
    if (u.endsWith("/v1/orders") && init?.method === "POST") {
      const body = JSON.parse(init.body);
      razorpay.orders++;
      return Response.json({ id: `order_Alloc${run}${razorpay.orders}`, amount: body.amount, currency: body.currency, receipt: body.receipt, status: "created" });
    }
    const m = u.match(/\/v1\/payments\/(pay_[A-Za-z0-9]+)$/);
    if (m && razorpay.payments.has(m[1])) return Response.json(razorpay.payments.get(m[1]));
    const o = u.match(/\/v1\/orders\/(order_[A-Za-z0-9]+)\/payments$/);
    if (o) return Response.json({ items: [...razorpay.payments.values()].filter((p) => p.order_id === o[1]) });
    return new Response("{}", { status: 404 });
  };
  teacher = await account("teacher", "teacher");
  // The course's "Maximum batch capacity" (Classes & pricing) is what every batch of it is held to: 10 here.
  const pricing = { batchEnabled: true, batchMinor: 40_000, individualEnabled: true, individualMinor: 75_000, batchCapacity: 10 };
  await db.collection("courses").doc(course).set({ id: course, slug, title: "Swara Foundation", description: "", status: "published", availability: "open", teacherIds: [teacher.uid], pricing });
  await db.collection("courses").doc(otherCourse).set({ id: otherCourse, slug: `little-${run}`, title: "Little Swaras", description: "", status: "published", availability: "open", teacherIds: [teacher.uid], pricing });
});
after(async () => {
  globalThis.fetch = realFetch;
  for (const k of ENV) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  delete globalThis.__testCookies;
  await clearAll();
});

describe("admin-controlled batch allocation — acceptance workflow", () => {
  let batchId;
  let otherBatchId;
  const assigned = [];

  test("1–2. a batch created in Batch Management appears under the correct public course only, as a New batch", async () => {
    actAs(teacher);
    ({ batchId } = ok(
      await batchActions.createBatch({ name: "Wednesday evening", courseId: course, teacherId: teacher.uid, days: ["wed"], startTime: "19:00", endTime: "20:00", meetUrl: "https://meet.google.com/abc-defg-hij", status: "active" }),
    ));
    const view = await publicView(batchId);
    assert.deepEqual(
      { schedule: view.schedule, capacity: view.capacity, seats: view.seatsAvailable, status: view.status },
      { schedule: "Wednesday, 7–8 PM IST", capacity: 10, seats: 10, status: "new" },
    );
    assert.equal((await publicBatchesForCourse(otherCourse)).length, 0, "not shown under another course");
    // Nothing private leaves the server.
    for (const key of ["meetUrl", "teacherId", "teacherName", "name", "members"]) assert.equal(key in view, false, key);
  });

  test("3–4. five students assigned to a capacity-10 batch → 5 seats left", async () => {
    for (let i = 0; i < 5; i++) {
      const uid = id(`s${i}`);
      await enrolled(uid);
      await addMemberTx(teacher, batchId, { uid, name: uid });
      assigned.push(uid);
    }
    const view = await publicView(batchId);
    assert.equal(seatsLeftLabel(view.seatsAvailable), "5 seats left");
    assert.equal(view.status, "open");
  });

  test("5. one more student → 4 seats left", async () => {
    const sixth = await account("sixth", "student");
    await enrolled(sixth.uid);
    actAs(teacher);
    ok(await batchActions.addBatchMember(batchId, sixth.uid));
    assigned.push(sixth.uid);
    assert.equal(seatsLeftLabel((await publicView(batchId)).seatsAvailable), "4 seats left");
  });

  test("6. filling the batch shows Full; one more is refused (no overbooking, never negative)", async () => {
    for (let i = 6; i < 10; i++) {
      const uid = id(`s${i}`);
      await enrolled(uid);
      await addMemberTx(teacher, batchId, { uid, name: uid });
      assigned.push(uid);
    }
    const view = await publicView(batchId);
    assert.deepEqual([view.seatsAvailable, view.full, seatsLeftLabel(view.seatsAvailable)], [0, true, "Full"]);
    const extra = id("extra");
    await enrolled(extra);
    await assert.rejects(addMemberTx(teacher, batchId, { uid: extra, name: extra }), /full/);
    assert.equal((await db.collection("batches").doc(batchId).get()).get("memberCount"), 10);
    const listed = (await listBatches(teacher)).find((b) => b.id === batchId);
    assert.deepEqual([listed.occupied, listed.capacity, listed.seatsAvailable], [10, 10, 0]);
  });

  test("removal and transfer free seats immediately; the target batch is capacity-checked", async () => {
    actAs(teacher);
    ({ batchId: otherBatchId } = ok(
      await batchActions.createBatch({ name: "Saturday afternoon", courseId: course, teacherId: teacher.uid, days: ["sat"], startTime: "15:00", endTime: "16:00", meetUrl: "https://meet.google.com/abc-defg-hij", status: "active" }),
    ));
    ok(await batchActions.removeBatchMember(batchId, assigned[0], "left the course"));
    assert.equal((await publicView(batchId)).seatsAvailable, 1);
    ok(await batchActions.transferBatchMember(batchId, assigned[1], otherBatchId));
    assert.equal((await publicView(batchId)).seatsAvailable, 2);
    assert.equal((await publicView(otherBatchId)).seatsAvailable, 9);
    // Membership history is kept (removed / transferred, never deleted).
    const statuses = (await db.collection("batchMembers").where("batchId", "==", batchId).get()).docs.map((d) => d.get("status"));
    assert.equal(statuses.filter((s) => s === "removed").length, 1);
    assert.equal(statuses.filter((s) => s === "transferred").length, 1);
  });

  test("a drifted counter never overbooks: seats are checked against the active member records too", async () => {
    // Simulate a counter that fell behind (e.g. a manual edit): 8 active members, counter says 3.
    await db.collection("batches").doc(batchId).update({ memberCount: 3 });
    const view = await publicView(batchId);
    assert.deepEqual([view.occupied, view.seatsAvailable], [8, 2], "public view uses the real occupancy");
    const fill = [id("d1"), id("d2"), id("d3")];
    await Promise.all(fill.map(enrolled));
    await addMemberTx(teacher, batchId, { uid: fill[0], name: fill[0] });
    await addMemberTx(teacher, batchId, { uid: fill[1], name: fill[1] });
    await assert.rejects(addMemberTx(teacher, batchId, { uid: fill[2], name: fill[2] }), /full/, "10 real members: the 11th is refused");
    // Put the counter back the way the transactions keep it.
    await db.collection("batches").doc(batchId).update({ memberCount: 10 });
  });

  let registrationId;
  let student;
  test("7. a student cannot choose or reserve a batch: any batch sent with the enrolment is ignored", async () => {
    student = await account("learner", "student");
    const saved = await regs.saveRegistration(
      student,
      { slug, mode: "batch", details: details({ email: student.email, preferredBatchId: otherBatchId, preferredDays: ["sat"], preferredTimes: [{ start: "15:00", end: "16:00" }] }) },
      NOW,
    );
    registrationId = saved.registrationId;
    const r = regs.mapRegistration(await db.collection("registrations").doc(registrationId).get());
    assert.equal(r.details.preferredBatchId, null);
    assert.deepEqual([r.details.preferredDays, r.details.preferredTimes, r.batchId], [[], [], null]);
    // And a student session cannot use the academy's assignment actions.
    actAs(student);
    assert.equal((await registrationActions.assignToBatch(registrationId, otherBatchId)).ok, false);
    assert.equal((await batchActions.addBatchMember(otherBatchId, student.uid)).ok, false);
    assert.equal((await publicView(otherBatchId)).seatsAvailable, 9, "nothing was reserved");
  });

  let paymentDocId;
  test("8. Test Mode payment is verified on the server; the enrolment is recorded as pending batch allocation (no automatic placement)", async () => {
    // Even an OLDER registration that stored a batch from the removed picker is never auto-placed.
    await db.collection("registrations").doc(registrationId).update({ "details.preferredBatchId": otherBatchId });
    const order = await gateway.createOrderForStudent(student, { kind: "registration", registrationId });
    assert.equal(order.amountMinor, 40_000);
    const paymentId = `pay_Alloc${run}`;
    razorpay.payments.set(paymentId, { id: paymentId, order_id: order.orderId, amount: order.amountMinor, currency: "INR", status: "captured" });
    const result = await gateway.confirmCheckoutPayment(student, { orderId: order.orderId, paymentId, signature: sign(order.orderId, paymentId) });
    assert.equal(result.status, "recorded");
    paymentDocId = `rzp_${paymentId}`;
    const r = regs.mapRegistration(await db.collection("registrations").doc(registrationId).get());
    assert.deepEqual([r.status, r.batchId], ["paid", null]);
    assert.equal((await db.collection("batchMembers").where("studentId", "==", student.uid).get()).size, 0, "not placed automatically");
    assert.equal((await publicView(otherBatchId)).seatsAvailable, 9);
    const awaiting = await regs.listAwaitingBatchAllocation(teacher);
    assert.ok(awaiting.some((a) => a.id === registrationId), "listed for the academy to allocate");
  });

  test("9. the academy sees capacity before assigning, cannot pick a full batch, and assigns from the dashboard", async () => {
    await clearDues(student.uid);
    const detail = await regs.getRegistrationDetail(teacher, registrationId);
    const full = detail.batches.find((b) => b.id === batchId);
    const open = detail.batches.find((b) => b.id === otherBatchId);
    assert.deepEqual([full.seatsAvailable, open.capacity, open.seatsAvailable], [0, 10, 9]);
    actAs(teacher);
    const refused = await registrationActions.assignToBatch(registrationId, batchId);
    assert.equal(refused.ok, false);
    assert.match(refused.error, /full/);
    const paymentBefore = (await db.collection("payments").doc(paymentDocId).get()).data();
    ok(await registrationActions.assignToBatch(registrationId, otherBatchId));
    const r = regs.mapRegistration(await db.collection("registrations").doc(registrationId).get());
    assert.deepEqual([r.status, r.batchId], ["assigned", otherBatchId]);
    assert.equal((await publicView(otherBatchId)).seatsAvailable, 8);
    assert.ok(!(await regs.listAwaitingBatchAllocation(teacher)).some((a) => a.id === registrationId));
    // The payment record keeps its amount, status and verification; only the account link is added (as before).
    const paymentAfter = (await db.collection("payments").doc(paymentDocId).get()).data();
    for (const key of ["amountMinor", "status", "verified", "registrationId", "purpose", "gatewayPaymentId", "mode"]) {
      assert.deepEqual(paymentAfter[key], paymentBefore[key], `payment.${key} unchanged`);
    }
  });

  test("10. the student's dashboard shows the allocated batch", async () => {
    const own = await getOwnBatches(student);
    assert.equal(own.length, 1);
    assert.equal(own[0].id, otherBatchId);
    assert.match(own[0].schedule, /Saturday, 15:00–16:00 IST/);
    assert.equal(own[0].teacherName.length > 0, true);
  });

  test("11. teacher-only permissions hold and earlier records are preserved", async () => {
    actAs(student);
    assert.equal((await batchActions.createBatch({ name: "x", courseId: course, teacherId: teacher.uid, days: ["mon"], startTime: "10:00", endTime: "11:00", meetUrl: null, status: "active" })).ok, false);
    assert.equal((await batchActions.removeBatchMember(otherBatchId, student.uid, "x")).ok, false);
    assert.equal((await batchActions.transferBatchMember(otherBatchId, student.uid, batchId)).ok, false);
    await assert.rejects(regs.listAwaitingBatchAllocation(student), /Only the academy/);
    // Both batches still exist with their teacher; nothing was duplicated or deleted.
    const batches = (await db.collection("batches").where("courseId", "==", course).get()).docs;
    assert.equal(batches.length, 2);
    assert.ok(batches.every((b) => b.get("teacherId") === teacher.uid));
    assert.equal((await db.collection("payments").where("registrationId", "==", registrationId).get()).size, 1);
  });
});
