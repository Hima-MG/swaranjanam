// Firestore EMULATOR tests for the notification centre: the new events, duplicate
// protection, and the security rules behind the real-time bell.
// Run with: npm run test:emulator (demo- project; never production; no email is sent).
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

const PROJECT = "demo-swaranjanam";
const HOST = process.env.FIRESTORE_EMULATOR_HOST;
if (!HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set: run these tests with `npm run test:emulator`.");
process.env.FIREBASE_ADMIN_PROJECT_ID = PROJECT;
process.env.FIREBASE_ADMIN_CLIENT_EMAIL = "emulator@demo-swaranjanam.iam.gserviceaccount.com";
process.env.FIREBASE_ADMIN_PRIVATE_KEY = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
delete process.env.RESEND_API_KEY;

const { getAdminDb } = await import("@/lib/firebase/admin");
const ev = await import("@/lib/notifications/events");
const svc = await import("@/lib/notifications/service");
const { Timestamp } = await import("firebase-admin/firestore");

const db = getAdminDb();
const run = randomUUID().slice(0, 8);
const id = (s) => `${s}-${run}`;
const course = id("course");
const clearAll = () => fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
before(clearAll);
after(clearAll);

const mine = async (uid, type) => (await db.collection("notifications").where("userId", "==", uid).get()).docs.map((d) => d.data()).filter((n) => !type || n.type === type);
async function student(uid) {
  await db.collection("users").doc(uid).set({ email: `${uid}@example.test`, role: "student", displayName: uid });
  return uid;
}
async function liveClass(classId, studentId, startMs, status = "scheduled") {
  await db.collection("liveClasses").doc(classId).set({
    studentId, title: "Varnam practice", status, startAt: Timestamp.fromMillis(startMs), endAt: Timestamp.fromMillis(startMs + 3600_000),
  });
}

describe("class events", () => {
  test("a new class notifies each learner once", async () => {
    const [a, b] = [await student(id("cs-a")), await student(id("cs-b"))];
    const targets = [{ classId: id("c1"), studentId: a }, { classId: id("c2"), studentId: b }];
    const info = { title: "Varnam practice", startAt: "2026-12-21T13:30:00.000Z", endAt: "2026-12-21T14:30:00.000Z" };
    await ev.notifyClassScheduled(targets, info);
    await ev.notifyClassScheduled(targets, info); // repeated call: nothing new
    for (const uid of [a, b]) {
      const list = await mine(uid, "class_scheduled");
      assert.equal(list.length, 1);
      assert.match(list[0].message, /Varnam practice/);
      assert.equal(list[0].link, "/dashboard#next-class");
    }
  });

  test("reminders: scheduled classes within the next day, once each", async () => {
    const uid = await student(id("rem"));
    const now = Date.now();
    await liveClass(id("soon"), uid, now + 3 * 3600_000);
    await liveClass(id("cancelled"), uid, now + 4 * 3600_000, "cancelled");
    await liveClass(id("later"), uid, now + 40 * 3600_000);
    await liveClass(id("past"), uid, now - 3600_000);
    await ev.notifyUpcomingClassReminders(now);
    const second = await ev.notifyUpcomingClassReminders(now + 60_000); // the job running again
    const reminders = await mine(uid, "class_reminder");
    assert.equal(reminders.length, 1);
    assert.equal(reminders[0].relatedRecordId, id("soon"));
    assert.equal(second.reminded, 0);
  });
});

describe("materials", () => {
  test("published material: active batch members only, once", async () => {
    const [active, left] = [await student(id("m-active")), await student(id("m-left"))];
    const batchId = id("batch");
    await db.collection("batchMembers").doc(`${batchId}_${active}`).set({ batchId, studentId: active, status: "active" });
    await db.collection("batchMembers").doc(`${batchId}_${left}`).set({ batchId, studentId: left, status: "removed" });
    const ref = db.collection("batchMaterials").doc(id("mat"));
    await ref.set({ batchId, courseId: course, title: "Sarali varisai notes", status: "draft" });
    await ev.notifyMaterialPublished(ref.id);
    assert.equal((await mine(active)).length, 0, "a draft notifies no one");
    await ref.update({ status: "published" });
    await ev.notifyMaterialPublished(ref.id);
    await ev.notifyMaterialPublished(ref.id); // edited while published / published again
    const list = await mine(active, "material_added");
    assert.equal(list.length, 1);
    assert.equal(list[0].link, `/dashboard/courses/${course}#my-learning`);
    assert.equal((await mine(left)).length, 0);
  });
});

describe("recordings", () => {
  test("submitted, correction requested, resubmitted, approved", async () => {
    const uid = await student(id("rec"));
    const ref = db.collection("submissions").doc(id("sub"));
    await ref.set({ studentId: uid, courseId: course, title: "Mayamalavagowla", status: "pending_review", attempts: [{ number: 1 }], feedback: [] });
    await ev.notifySubmissionReceived(ref.id);
    await ev.notifySubmissionReceived(ref.id); // retry
    await ref.update({ status: "needs_revision", feedback: [{ attempt: 1, status: "needs_revision" }] });
    await ev.notifySubmissionReviewed(ref.id);
    await ref.update({ status: "pending_review", attempts: [{ number: 1 }, { number: 2 }] });
    await ev.notifySubmissionReceived(ref.id);
    await ref.update({ status: "reviewed", feedback: [{ attempt: 1, status: "needs_revision" }, { attempt: 2, status: "reviewed" }] });
    await ev.notifySubmissionReviewed(ref.id);
    await ev.notifySubmissionReviewed(ref.id); // retry
    assert.deepEqual(
      (await mine(uid)).map((n) => n.type).sort(),
      ["recording_approved", "recording_correction", "recording_submitted", "recording_submitted"],
    );
    const approved = (await mine(uid, "recording_approved"))[0];
    assert.equal(approved.link, "/dashboard/submissions");
    assert.equal((await mine(uid, "recording_submitted")).filter((n) => n.title === "Corrected recording submitted").length, 1);
  });
});

describe("announcements", () => {
  test("course announcement: actively enrolled students only; drafts notify no one", async () => {
    const [enrolled, revoked, other] = [await student(id("an-in")), await student(id("an-rev")), await student(id("an-out"))];
    await db.collection("enrollments").doc(`${course}_${enrolled}`).set({ studentId: enrolled, courseId: course, status: "active" });
    await db.collection("enrollments").doc(`${course}_${revoked}`).set({ studentId: revoked, courseId: course, status: "revoked" });
    const ref = db.collection("announcements").doc(id("ann"));
    await ref.set({ title: "Navaratri concert", body: "…", courseId: course, published: false });
    await ev.notifyAnnouncementPublished(ref.id);
    assert.equal((await mine(enrolled)).length, 0);
    await ref.update({ published: true });
    await ev.notifyAnnouncementPublished(ref.id);
    await ev.notifyAnnouncementPublished(ref.id); // edited after publishing
    assert.equal((await mine(enrolled, "announcement")).length, 1);
    assert.equal((await mine(revoked)).length, 0);
    assert.equal((await mine(other)).length, 0);
  });

  test("academy-wide announcement reaches every enrolled student once, and nobody else", async () => {
    const [uid, notEnrolled] = [await student(id("an-all")), await student(id("an-none"))];
    for (const c of [course, id("second-course")]) await db.collection("enrollments").doc(`${c}_${uid}`).set({ studentId: uid, courseId: c, status: "active" });
    const ref = db.collection("announcements").doc(id("ann-all"));
    await ref.set({ title: "Holiday", body: "…", courseId: null, published: true });
    await ev.notifyAnnouncementPublished(ref.id);
    assert.equal((await mine(uid, "announcement")).length, 1);
    assert.equal((await mine(notEnrolled)).length, 0);
  });
});

describe("read state", () => {
  test("unread count, mark read, mark all read; only one's own", async () => {
    const [me, other] = [{ uid: await student(id("rs-me")), role: "student" }, { uid: await student(id("rs-other")), role: "student" }];
    await ev.notifyClassScheduled([{ classId: id("rs1"), studentId: me.uid }, { classId: id("rs2"), studentId: other.uid }], { title: "A", startAt: "2026-12-21T13:30:00.000Z", endAt: "2026-12-21T14:30:00.000Z" });
    await ev.notifyClassScheduled([{ classId: id("rs3"), studentId: me.uid }], { title: "B", startAt: "2026-12-22T13:30:00.000Z", endAt: "2026-12-22T14:30:00.000Z" });
    let view = await svc.listOwnNotifications(me);
    assert.equal(view.unreadCount, 2);
    await svc.markNotificationRead(me, view.items[0].id);
    assert.equal((await svc.listOwnNotifications(me)).unreadCount, 1);
    const [theirs] = (await svc.listOwnNotifications(other)).items;
    await assert.rejects(svc.markNotificationRead(me, theirs.id), /could not be found/);
    assert.equal(await svc.markAllNotificationsRead(me), 1);
    assert.equal((await svc.listOwnNotifications(me)).unreadCount, 0);
    assert.equal((await svc.listOwnNotifications(other)).unreadCount, 1, "another student's notifications are untouched");
  });
});

// --- Security rules (what the browser's real-time listener may do) ---------------------------------

function tokenFor(uid, claims = {}) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  return `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: uid, user_id: uid, aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, iat: now, exp: now + 3600, auth_time: now, firebase: { sign_in_provider: "custom", identities: {} }, ...claims })}.`;
}
const base = `http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;
const as = (uid, claims) => (uid ? { Authorization: `Bearer ${tokenFor(uid, claims)}` } : {});
const getDoc = (path, uid, claims) => fetch(`${base}/${path}`, { headers: as(uid, claims) }).then((r) => r.status);
const listBy = (filterUid, uid, claims) =>
  fetch(`${base}:runQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...as(uid, claims) },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "notifications" }],
        ...(filterUid ? { where: { fieldFilter: { field: { fieldPath: "userId" }, op: "EQUAL", value: { stringValue: filterUid } } } } : {}),
        limit: 50,
      },
    }),
  }).then((r) => r.status);

describe("security rules for notifications", () => {
  test("only the owner can read; nobody can write from the browser", async () => {
    const owner = await student(id("rules-owner"));
    await ev.notifyClassScheduled([{ classId: id("rules-c"), studentId: owner }], { title: "R", startAt: "2026-12-21T13:30:00.000Z", endAt: "2026-12-21T14:30:00.000Z" });
    const [doc] = (await db.collection("notifications").where("userId", "==", owner).get()).docs;
    const path = `notifications/${doc.id}`;
    assert.equal(await getDoc(path, owner), 200, "owner reads own");
    assert.equal(await listBy(owner, owner), 200, "owner lists own");
    assert.equal(await getDoc(path, "someone-else"), 403, "another student");
    assert.equal(await getDoc(path, "a-teacher", { role: "teacher" }), 403, "a teacher");
    assert.equal(await getDoc(path, null), 403, "signed out");
    assert.equal(await listBy(null, owner), 403, "an unfiltered list");
    assert.equal(await listBy(owner, "someone-else"), 403, "listing another student's");
    const patch = await fetch(`${base}/${path}?updateMask.fieldPaths=isRead`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...as(owner) },
      body: JSON.stringify({ fields: { isRead: { booleanValue: true } } }),
    });
    assert.equal(patch.status, 403, "no client writes, even by the owner");
  });
});
