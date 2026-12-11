// Firestore EMULATOR tests: a verified website registration payment is the
// student's first-class payment even when the academy placed the student from
// the batch page (addMemberTx without a registration), or when the student
// was already in a batch before the registration was paid
// (syncPaidRegistrationToBatchAccount, also used by the reconciliation script).
//
// Run with: npm run test:emulator
import assert from "node:assert/strict";
import { randomUUID, generateKeyPairSync } from "node:crypto";
import { after, before, describe, test } from "node:test";

const PROJECT = "demo-swaranjanam";
const HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (!HOST) throw new Error("Run with `npm run test:emulator` (Firestore emulator).");

Object.assign(process.env, {
  FIREBASE_ADMIN_PROJECT_ID: PROJECT,
  FIREBASE_ADMIN_CLIENT_EMAIL: "emulator@demo-swaranjanam.iam.gserviceaccount.com",
  FIREBASE_ADMIN_PRIVATE_KEY: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }),
});

const { getAdminDb } = await import("@/lib/firebase/admin");
const { addMemberTx, syncPaidRegistrationToBatchAccount } = await import("@/lib/lms/server/batches");
const { accountIdFor } = await import("@/lib/lms/class-billing");
const { FieldValue } = await import("firebase-admin/firestore");

const db = getAdminDb();
const run = randomUUID().slice(0, 6);
const id = (s) => `${s}-${run}`;
const clearAll = () => fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
const teacher = { uid: id("teacher"), email: "t@example.test", name: "Teacher", role: "teacher" };
const course = id("course");
let batchId;

async function enrolledStudent(label) {
  const uid = id(label);
  await Promise.all([
    db.collection("enrollments").doc(`${course}_${uid}`).set({ id: `${course}_${uid}`, studentId: uid, courseId: course, status: "active", agreedFee: null, currency: "INR" }),
    db.collection("legacyDues").doc(uid).set({ studentId: uid, status: "no_previous_dues", note: "test", verifiedBy: teacher.uid, verifiedByEmail: teacher.email, verifiedAt: FieldValue.serverTimestamp() }),
  ]);
  return uid;
}

/** A paid website registration with its payment record (verified unless overridden). */
async function paidRegistration(uid, payment = {}) {
  const regId = `${uid}_sf`;
  const paymentId = `rzp_pay_${uid.replace(/-/g, "")}`;
  await db.collection("payments").doc(paymentId).set({ studentId: uid, purpose: "registration", registrationId: regId, accountId: null, amountMinor: 40_000, currency: "INR", status: "paid", verified: true, source: "gateway", ...payment });
  await db.collection("registrations").doc(regId).set({
    studentId: uid, courseId: course, courseSlug: "sf", courseTitle: "Swara Foundation", mode: "batch", kind: "regular", status: "paid",
    paymentId, rateMinor: 40_000, initialAmountMinor: 40_000, batchId: null, accountId: null, learnerCount: 1, details: { learners: [{ fullName: uid }] },
  });
  return { regId, paymentId };
}

const account = async (uid) => (await db.collection("billingAccounts").doc(accountIdFor(uid, course, "batch")).get()).data();
const ledger = async (paymentId) => (await db.collection("advanceLedger").where("paymentId", "==", paymentId).get()).size;

before(async () => {
  await clearAll();
  await db.collection("courses").doc(course).set({ title: "Swara Foundation", slug: "sf", status: "published", pricing: { batchEnabled: true, batchMinor: 40_000, batchCapacity: 10 } });
  batchId = id("batch");
  await db.collection("batches").doc(batchId).set({ name: "Sat batch", courseId: course, courseTitle: "Swara Foundation", teacherId: teacher.uid, teacherName: "Teacher", schedule: "Sat 7 PM", meetUrl: "https://meet.google.com/abc-defg-hij", memberCount: 0, status: "active" });
});
after(clearAll);

describe("verified registration payments reach the batch billing account", () => {
  test("adding from the batch page uses the student's paid registration as the first-class payment", async () => {
    const uid = await enrolledStudent("added");
    const { regId, paymentId } = await paidRegistration(uid);
    const result = await addMemberTx(teacher, batchId, { uid, name: uid });
    assert.equal(result.firstClassPrepaid, true);
    const acc = await account(uid);
    assert.equal(acc.advance.status, "verified");
    assert.equal(acc.advance.paymentId, paymentId);
    const reg = (await db.collection("registrations").doc(regId).get()).data();
    assert.equal(reg.status, "assigned");
    assert.equal(reg.batchId, batchId);
    assert.equal(await ledger(paymentId), 1);
    // Nothing left for the sync to do: never applied twice.
    assert.equal((await syncPaidRegistrationToBatchAccount(regId)).outcome, "skipped");
    assert.equal(await ledger(paymentId), 1);
  });

  test("a student without a paid registration still owes the first-class payment", async () => {
    const uid = await enrolledStudent("unpaid");
    const result = await addMemberTx(teacher, batchId, { uid, name: uid });
    assert.equal(result.firstClassPrepaid, false);
    assert.equal((await account(uid)).advance.status, "awaiting");
  });

  test("already placed, then paid: dry run writes nothing, apply syncs once", async () => {
    const uid = await enrolledStudent("placed");
    await addMemberTx(teacher, batchId, { uid, name: uid });
    assert.equal((await account(uid)).advance.status, "awaiting");
    const { regId, paymentId } = await paidRegistration(uid);

    const dry = await syncPaidRegistrationToBatchAccount(regId, { apply: false });
    assert.equal(dry.outcome, "would_apply");
    assert.equal((await account(uid)).advance.status, "awaiting");
    assert.equal(await ledger(paymentId), 0);

    const applied = await syncPaidRegistrationToBatchAccount(regId);
    assert.equal(applied.outcome, "applied");
    const acc = await account(uid);
    assert.deepEqual(acc.advance, { status: "verified", amountMinor: 40_000, appliedMinor: 0, paymentId });
    assert.equal((await db.collection("payments").doc(paymentId).get()).get("accountId"), acc && accountIdFor(uid, course, "batch"));
    assert.equal((await db.collection("registrations").doc(regId).get()).get("status"), "assigned");

    assert.equal((await syncPaidRegistrationToBatchAccount(regId)).outcome, "skipped");
    assert.equal(await ledger(paymentId), 1);
  });

  test("no sync without verified evidence or with a different amount", async () => {
    for (const [label, payment] of [["unverified", { verified: false }], ["wrongamt", { amountMinor: 30_000 }], ["review", { needsReview: true }]]) {
      const uid = await enrolledStudent(label);
      await addMemberTx(teacher, batchId, { uid, name: uid });
      const { regId } = await paidRegistration(uid, payment);
      const r = await syncPaidRegistrationToBatchAccount(regId);
      assert.equal(r.outcome, "skipped", label);
      assert.equal((await account(uid)).advance.status, "awaiting", label);
    }
  });
});
