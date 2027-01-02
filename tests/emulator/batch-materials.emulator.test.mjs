// Firestore + Auth EMULATOR tests: batch-wise learning materials.
//
// Teachers add / edit / publish / reorder / delete materials through the real
// Server Actions; PDF and audio uploads are verified against a faked Cloudinary
// (no network). Students see only PUBLISHED materials of the batch they are an
// ACTIVE member of, cannot call the teacher actions, and the Firestore rules
// refuse direct client reads and writes outside that scope.
//
// Run with: npm run test:emulator
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

const PROJECT = "demo-swaranjanam";
const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!HOST || !AUTH_HOST) throw new Error("Run with `npm run test:emulator` (Firestore + Auth emulators).");

const CLOUD_SECRET = `secret-${randomUUID()}`;
Object.assign(process.env, {
  FIREBASE_ADMIN_PROJECT_ID: PROJECT,
  FIREBASE_ADMIN_CLIENT_EMAIL: "emulator@demo-swaranjanam.iam.gserviceaccount.com",
  FIREBASE_ADMIN_PRIVATE_KEY: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }),
  NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: "demo-cloud",
  CLOUDINARY_API_KEY: "demo-key",
  CLOUDINARY_API_SECRET: CLOUD_SECRET,
  CLOUDINARY_UPLOAD_FOLDER: "swaranjanam",
});

const { getAdminDb, getAdminAuth } = await import("@/lib/firebase/admin");
const { SESSION_COOKIE_NAME } = await import("@/lib/auth/constants");
const actions = await import("@/app/(account)/teacher/material-actions");
const { getOwnLearning, listBatchMaterials } = await import("@/lib/lms/server/materials");

const db = getAdminDb();
const auth = getAdminAuth();
const run = randomUUID().slice(0, 6);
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
  return { uid: user.uid, role, cookie, idToken };
}
const actAs = (who) => {
  globalThis.__testCookies = who ? { [SESSION_COOKIE_NAME]: who.cookie } : {};
};
const ok = (r) => {
  assert.equal(r.ok, true, r.ok ? "" : `action failed: ${r.error} ${JSON.stringify(r.fieldErrors ?? {})}`);
  return r.data;
};
const sessionFor = (who) => ({ uid: who.uid, role: who.role, email: null });

// Direct client access through the emulator's REST API (rules enforced).
const docUrl = (path) => `http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`;
const clientGet = (who, path) => realFetch(docUrl(path), { headers: who ? { Authorization: `Bearer ${who.idToken}` } : {} });
const clientPatch = (who, path) =>
  realFetch(docUrl(path), {
    method: "PATCH",
    headers: { Authorization: `Bearer ${who.idToken}`, "content-type": "application/json" },
    body: JSON.stringify({ fields: { status: { stringValue: "published" } } }),
  });

// Faked Cloudinary Admin API: records uploaded "assets" and serves their details.
const assets = new Map();
const destroyed = [];
function fakeUpload(ticket, format, bytes = 2048) {
  const version = 1700000000;
  assets.set(ticket.publicId, { public_id: ticket.publicId, resource_type: ticket.resourceType, format, bytes, secure_url: "https://res.cloudinary.com/demo-cloud/x", version, is_audio: format === "mp3" ? true : undefined });
  const signature = createHash("sha1").update(`public_id=${ticket.publicId}&version=${version}${CLOUD_SECRET}`).digest("hex");
  return { publicId: ticket.publicId, version, signature };
}

const course = `course-${run}`;
const batchA = `batchA-${run}`;
const batchB = `batchB-${run}`;
let teacher, studentA, studentB;
const details = (o = {}) => ({ title: "Lesson", description: "", module: "Basics", lessonNumber: "", status: "draft", ...o });

before(async () => {
  await clearAll();
  await realFetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (!u.startsWith("https://api.cloudinary.com/")) return realFetch(url, init);
    const m = u.match(/\/resources\/(image|video|raw)\/authenticated\/(.+)$/);
    if (m) {
      const asset = assets.get(decodeURIComponent(m[2]));
      return asset ? Response.json(asset) : new Response("{}", { status: 404 });
    }
    if (u.endsWith("/destroy")) {
      const body = new URLSearchParams(String(init.body));
      destroyed.push({ publicId: body.get("public_id"), type: body.get("type") });
      return Response.json({ result: "ok" });
    }
    return new Response("{}", { status: 404 });
  };
  [teacher, studentA, studentB] = await Promise.all([account("teacher", "teacher"), account("studentA", "student"), account("studentB", "student")]);
  await db.collection("courses").doc(course).set({ id: course, title: "Swara Foundation", status: "published", teacherIds: [teacher.uid] });
  for (const [batchId, name, student] of [
    [batchA, "Morning batch", studentA],
    [batchB, "Evening batch", studentB],
  ]) {
    await db.collection("batches").doc(batchId).set({ name, courseId: course, courseTitle: "Swara Foundation", teacherId: teacher.uid, teacherName: "teacher", schedule: "Mon 7am", status: "active", memberCount: 1 });
    await db.collection("enrollments").doc(`${course}_${student.uid}`).set({ studentId: student.uid, courseId: course, status: "active" });
    await db.collection("batchMembers").doc(`${batchId}_${student.uid}`).set({ batchId, studentId: student.uid, courseId: course, studentName: "s", status: "active", accountId: `ba_${student.uid}_${course}_batch`, seats: 1 });
  }
});
after(async () => {
  globalThis.fetch = realFetch;
  delete globalThis.__testCookies;
  await clearAll();
});

describe("batch learning materials", () => {
  const titles = async (who) => (await getOwnLearning(sessionFor(who))).flatMap((b) => b.materials.map((m) => m.title));

  test("teacher creates YouTube, link, PDF and audio materials scoped to the batch", async () => {
    actAs(teacher);
    ok(await actions.addLinkMaterial(batchA, "youtube", details({ title: "Sarali varisai", lessonNumber: "1", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", status: "published" })));
    ok(await actions.addLinkMaterial(batchA, "link", details({ title: "Raga reference", url: "https://example.com/raga" })));

    const pdfTicket = ok(await actions.createMaterialUpload(batchA, "pdf", details({ title: "Notes" })));
    assert.equal(pdfTicket.fields.type, "authenticated", "files are uploaded as authenticated assets");
    assert.ok(pdfTicket.publicId.startsWith(`swaranjanam/batches/${batchA}/materials/`));
    ok(await actions.addFileMaterial(batchA, "pdf", details({ title: "Notes", module: "Theory", status: "published" }), "notes.pdf", fakeUpload(pdfTicket, "pdf")));

    const audioTicket = ok(await actions.createMaterialUpload(batchA, "audio", details({ title: "Shruti" })));
    ok(await actions.addFileMaterial(batchA, "audio", details({ title: "Shruti practice", status: "published" }), "shruti.mp3", fakeUpload(audioTicket, "mp3")));

    const list = await listBatchMaterials(sessionFor(teacher), batchA);
    assert.equal(list.length, 4);
    assert.ok(list.every((m) => m.batchId === batchA && m.courseId === course));
    const pdf = list.find((m) => m.type === "pdf");
    assert.match(pdf.fileUrl, /\/image\/authenticated\/s--[A-Za-z0-9_-]{8}--\/v1700000000\/.+\.pdf$/);
    const stored = (await db.collection("batchMaterials").doc(pdf.id).get()).data();
    assert.equal(stored.url, null, "no file URL is stored");
    assert.equal(list.find((m) => m.type === "youtube").videoId, "dQw4w9WgXcQ");
  });

  test("a PDF uploaded for another batch's folder is refused", async () => {
    actAs(teacher);
    const ticket = ok(await actions.createMaterialUpload(batchB, "pdf", details()));
    const r = await actions.addFileMaterial(batchA, "pdf", details(), "x.pdf", fakeUpload(ticket, "pdf"));
    assert.equal(r.ok, false);
  });

  test("invalid YouTube links are rejected with a field error", async () => {
    actAs(teacher);
    const r = await actions.addLinkMaterial(batchA, "youtube", details({ url: "https://vimeo.com/1234567" }));
    assert.equal(r.ok, false);
    assert.ok(r.fieldErrors.url);
  });

  test("students see only published materials of their own batch", async () => {
    assert.deepEqual((await titles(studentA)).sort(), ["Notes", "Sarali varisai", "Shruti practice"]);
    assert.deepEqual(await titles(studentB), [], "another batch's materials are never shown");
    const [a] = await getOwnLearning(sessionFor(studentA));
    assert.equal(a.batchName, "Morning batch");
  });

  test("edit, publish, reorder and delete", async () => {
    actAs(teacher);
    const list = await listBatchMaterials(sessionFor(teacher), batchA);
    const link = list.find((m) => m.type === "link");
    ok(await actions.editMaterial(batchA, link.id, details({ title: "Raga reference (updated)", url: "https://example.com/raga2", lessonNumber: "2" })));
    ok(await actions.publishMaterial(batchA, link.id, true));
    assert.ok((await titles(studentA)).includes("Raga reference (updated)"));

    // Reorder inside module "Basics": the link moves above the YouTube video.
    ok(await actions.reorderMaterial(batchA, link.id, "up"));
    const basics = (await listBatchMaterials(sessionFor(teacher), batchA)).filter((m) => m.module === "Basics").sort((x, y) => x.order - y.order);
    assert.equal(basics[0].id, link.id);

    ok(await actions.publishMaterial(batchA, link.id, false));
    assert.ok(!(await titles(studentA)).includes("Raga reference (updated)"), "a draft is hidden again");

    const pdf = list.find((m) => m.type === "pdf");
    ok(await actions.removeMaterial(batchA, pdf.id));
    assert.ok(destroyed.some((d) => d.type === "authenticated" && pdf.id && d.publicId?.includes(`/batches/${batchA}/`)), "the file is deleted from Cloudinary");
    assert.equal((await db.collection("batchMaterials").doc(pdf.id).get()).exists, false);
  });

  test("a material id from another batch cannot be edited through this batch", async () => {
    actAs(teacher);
    ok(await actions.addLinkMaterial(batchB, "link", details({ title: "B only", url: "https://example.com/b" })));
    const bMaterial = (await listBatchMaterials(sessionFor(teacher), batchB))[0];
    const r = await actions.removeMaterial(batchA, bMaterial.id);
    assert.equal(r.ok, false);
  });

  test("students cannot call the teacher actions", async () => {
    actAs(studentA);
    const list = await listBatchMaterials(sessionFor(teacher), batchA);
    for (const r of [
      await actions.addLinkMaterial(batchA, "link", details({ url: "https://example.com" })),
      await actions.createMaterialUpload(batchA, "pdf", details()),
      await actions.editMaterial(batchA, list[0].id, details({ title: "hacked" })),
      await actions.publishMaterial(batchA, list[0].id, true),
      await actions.removeMaterial(batchA, list[0].id),
      await actions.reorderMaterial(batchA, list[0].id, "down"),
    ]) {
      assert.equal(r.ok, false);
    }
    actAs(null);
    assert.equal((await actions.addLinkMaterial(batchA, "link", details({ url: "https://example.com" }))).ok, false);
  });

  test("billing suspension pauses materials", async () => {
    await db.collection("billingAccounts").doc(`ba_${studentA.uid}_${course}_batch`).set({ studentId: studentA.uid, courseId: course, suspension: { active: true } });
    const [a] = await getOwnLearning(sessionFor(studentA));
    assert.equal(a.materials.length, 0);
    assert.ok(a.blockedReason);
    await db.collection("billingAccounts").doc(`ba_${studentA.uid}_${course}_batch`).delete();
  });

  test("Firestore rules: direct client reads are scoped and every client write is refused", async () => {
    const list = await listBatchMaterials(sessionFor(teacher), batchA);
    const published = list.find((m) => m.status === "published");
    const draft = list.find((m) => m.status === "draft");
    const path = (m) => `batchMaterials/${m.id}`;

    assert.equal((await clientGet(studentA, path(published))).status, 200, "own batch, published");
    assert.equal((await clientGet(studentA, path(draft))).status, 403, "own batch, draft");
    assert.equal((await clientGet(studentB, path(published))).status, 403, "another batch");
    assert.equal((await clientGet(null, path(published))).status, 403, "signed out");
    assert.equal((await clientGet(teacher, path(draft))).status, 200, "teacher");
    assert.equal((await clientPatch(studentA, path(draft))).status, 403, "student write");
    assert.equal((await clientPatch(teacher, path(draft))).status, 403, "no client writes at all");
    const listRes = await realFetch(docUrl("batchMaterials"), { headers: { Authorization: `Bearer ${studentA.idToken}` } });
    assert.equal(listRes.status, 403, "listing is refused");
  });
});
