import "server-only";

import { FieldValue, type DocumentData, type DocumentSnapshot } from "firebase-admin/firestore";

import type { SessionUser } from "@/lib/auth/session";
import {
  DEFAULT_MODULE,
  isFileType,
  parseMaterialType,
  type MaterialDetails,
  type MaterialFile,
  type MaterialRecord,
  type MaterialType,
  type MaterialView,
} from "@/lib/lms/materials";
import { CLASS_BLOCK_MESSAGES } from "@/lib/lms/class-billing";
import { AccessError, enrolmentBlocks, isBillingSuspended } from "@/lib/lms/server/access";
import { mapBatch, mapMember, type BatchMemberRecord, type BatchRecord } from "@/lib/lms/server/batches";
import { col, db, toIso } from "@/lib/lms/server/db";
import { isValidId } from "@/lib/lms/validation";
import { deleteAsset, signedDeliveryUrl, type VerifiedAsset } from "@/lib/media/cloudinary";

// Batch learning materials. The Admin SDK bypasses Firestore rules, so the
// checks here ARE the security boundary (the rules also deny every client
// write and scope direct reads the same way — firestore.rules):
//   * teachers (the academy administrators — see access.ts) manage the
//     materials of any batch; canManageBatch() is the single place to narrow
//     that to a batch's assigned teacher if per-teacher roles are introduced;
//   * a student reads only PUBLISHED materials of batches they are an ACTIVE
//     member of, and nothing without an ACTIVE enrolment in that course or while
//     its billing is suspended;
//   * uploaded files are Cloudinary "authenticated" assets: the stored record
//     holds no URL, and a signed delivery URL is generated per authorised view.

const NOT_FOUND = "That batch could not be found.";
const MATERIAL_NOT_FOUND = "That material could not be found.";

export function canManageBatch(user: SessionUser, batch: BatchRecord | null): batch is BatchRecord {
  return user.role === "teacher" && batch !== null;
}

/** For teacher Server Actions: the batch, or an AccessError. */
export async function requireManagedBatch(user: SessionUser, batchId: unknown): Promise<BatchRecord> {
  if (!isValidId(batchId)) throw new AccessError(NOT_FOUND);
  const batch = mapBatch(await col("batches").doc(batchId).get());
  if (!canManageBatch(user, batch)) throw new AccessError(NOT_FOUND);
  return batch;
}

function mapFile(value: unknown): MaterialFile | null {
  if (!value || typeof value !== "object") return null;
  const f = value as Record<string, unknown>;
  if (typeof f.publicId !== "string" || typeof f.format !== "string" || typeof f.version !== "number") return null;
  const resourceType = f.resourceType === "video" || f.resourceType === "raw" ? f.resourceType : "image";
  return {
    publicId: f.publicId,
    resourceType,
    format: f.format,
    version: f.version,
    bytes: typeof f.bytes === "number" ? f.bytes : 0,
    fileName: typeof f.fileName === "string" ? f.fileName : null,
  };
}

export function mapMaterial(snapshot: DocumentSnapshot<DocumentData>): MaterialRecord | null {
  const d = snapshot.data();
  const type = parseMaterialType(d?.type);
  if (!d || !type) return null;
  return {
    id: snapshot.id,
    batchId: String(d.batchId ?? ""),
    courseId: String(d.courseId ?? ""),
    type,
    title: String(d.title ?? "Untitled"),
    description: typeof d.description === "string" ? d.description : "",
    module: typeof d.module === "string" && d.module ? d.module : DEFAULT_MODULE,
    lessonNumber: typeof d.lessonNumber === "number" ? d.lessonNumber : null,
    order: typeof d.order === "number" ? d.order : 0,
    status: d.status === "published" ? "published" : "draft",
    videoId: typeof d.videoId === "string" ? d.videoId : null,
    url: typeof d.url === "string" ? d.url : null,
    file: mapFile(d.file),
    createdAt: toIso(d.createdAt),
    updatedAt: toIso(d.updatedAt),
    publishedAt: toIso(d.publishedAt),
  };
}

/** Resolves files to signed URLs. Call only for a viewer already authorised for the material. */
function toView(m: MaterialRecord): MaterialView {
  const { file, ...rest } = m;
  let fileUrl: string | null = null;
  let downloadUrl: string | null = null;
  if (file) {
    try {
      fileUrl = signedDeliveryUrl(file);
      downloadUrl = signedDeliveryUrl(file, { attachment: true });
    } catch (error) {
      console.error("[materials] could not sign a file URL:", (error as Error).name);
    }
  }
  return { ...rest, fileUrl, downloadUrl, fileName: file?.fileName ?? null, bytes: file?.bytes ?? null };
}

async function readBatchMaterials(batchId: string): Promise<MaterialRecord[]> {
  const snap = await col("batchMaterials").where("batchId", "==", batchId).get();
  return snap.docs
    .map(mapMaterial)
    .filter((m): m is MaterialRecord => m !== null && m.batchId === batchId)
    .sort((a, b) => a.order - b.order);
}

/** Teacher: every material of the batch (drafts included). */
export async function listBatchMaterials(user: SessionUser, batchId: string): Promise<MaterialView[]> {
  await requireManagedBatch(user, batchId);
  return (await readBatchMaterials(batchId)).map(toView);
}

export interface StudentBatchLearning {
  batchId: string;
  batchName: string;
  courseId: string;
  courseTitle: string;
  teacherName: string;
  /** Set when access is paused (billing suspended, or no active enrolment); materials are then empty. */
  blockedReason: string | null;
  materials: MaterialView[];
}

/** Student: published materials of each batch the student is an ACTIVE member of. */
export async function getOwnLearning(user: SessionUser): Promise<StudentBatchLearning[]> {
  if (user.role !== "student") return [];
  const membersSnap = await col("batchMembers").where("studentId", "==", user.uid).get();
  const active = membersSnap.docs.map(mapMember).filter((m): m is BatchMemberRecord => m !== null && m.status === "active" && m.studentId === user.uid);
  if (active.length === 0) return [];
  const [batchSnaps, enrolmentBlock] = await Promise.all([db().getAll(...active.map((m) => col("batches").doc(m.batchId))), enrolmentBlocks(user.uid)]);
  const batches = batchSnaps.map(mapBatch).filter((b): b is BatchRecord => b !== null && b.status === "active");
  return Promise.all(
    batches.map(async (b) => {
      const base = { batchId: b.id, batchName: b.name, courseId: b.courseId, courseTitle: b.courseTitle, teacherName: b.teacherName };
      const block = enrolmentBlock(b.courseId);
      if (block) return { ...base, blockedReason: CLASS_BLOCK_MESSAGES[block], materials: [] };
      if (await isBillingSuspended(user.uid, b.courseId)) {
        return { ...base, blockedReason: "Learning materials are paused until your overdue fee is paid.", materials: [] };
      }
      const materials = (await readBatchMaterials(b.id)).filter((m) => m.status === "published");
      return { ...base, blockedReason: null, materials: materials.map(toView) };
    }),
  );
}

// --- Teacher writes (callers have run requireManagedBatch) -------------------

async function nextOrder(batchId: string): Promise<number> {
  const existing = await readBatchMaterials(batchId);
  return existing.reduce((max, m) => Math.max(max, m.order), 0) + 1;
}

export async function createMaterial(
  user: SessionUser,
  batch: BatchRecord,
  type: MaterialType,
  details: MaterialDetails,
  extra: { videoId?: string | null; url?: string | null; asset?: VerifiedAsset; fileName?: string | null },
): Promise<string> {
  const ref = col("batchMaterials").doc();
  const file: MaterialFile | null =
    isFileType(type) && extra.asset
      ? { publicId: extra.asset.publicId, resourceType: extra.asset.resourceType, format: extra.asset.format, version: extra.asset.version, bytes: extra.asset.bytes, fileName: extra.fileName ?? null }
      : null;
  if (isFileType(type) && !file) throw new AccessError("Please upload a file.");
  await ref.set({
    batchId: batch.id,
    courseId: batch.courseId,
    type,
    ...details,
    order: await nextOrder(batch.id),
    videoId: type === "youtube" ? (extra.videoId ?? null) : null,
    url: type === "link" ? (extra.url ?? null) : null,
    file,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: user.uid,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: user.uid,
    publishedAt: details.status === "published" ? FieldValue.serverTimestamp() : null,
  });
  return ref.id;
}

export async function getBatchMaterial(batch: BatchRecord, materialId: unknown): Promise<MaterialRecord> {
  return materialOfBatch(batch.id, materialId);
}

async function materialOfBatch(batchId: string, materialId: unknown): Promise<MaterialRecord> {
  if (!isValidId(materialId)) throw new AccessError(MATERIAL_NOT_FOUND);
  const material = mapMaterial(await col("batchMaterials").doc(materialId).get());
  if (!material || material.batchId !== batchId) throw new AccessError(MATERIAL_NOT_FOUND);
  return material;
}

export async function updateMaterial(user: SessionUser, batch: BatchRecord, materialId: unknown, details: MaterialDetails, extra: { videoId?: string | null; url?: string | null }) {
  const existing = await materialOfBatch(batch.id, materialId);
  await col("batchMaterials").doc(existing.id).update({
    ...details,
    ...(existing.type === "youtube" && extra.videoId ? { videoId: extra.videoId } : {}),
    ...(existing.type === "link" && extra.url ? { url: extra.url } : {}),
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: user.uid,
    ...(details.status === "published" && existing.status !== "published" ? { publishedAt: FieldValue.serverTimestamp() } : {}),
  });
  return existing;
}

export async function setMaterialStatus(user: SessionUser, batch: BatchRecord, materialId: unknown, status: "draft" | "published") {
  const existing = await materialOfBatch(batch.id, materialId);
  await col("batchMaterials").doc(existing.id).update({
    status,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: user.uid,
    ...(status === "published" && existing.status !== "published" ? { publishedAt: FieldValue.serverTimestamp() } : {}),
  });
  return existing;
}

export async function deleteMaterial(batch: BatchRecord, materialId: unknown) {
  const existing = await materialOfBatch(batch.id, materialId);
  await col("batchMaterials").doc(existing.id).delete();
  if (existing.file) await deleteAsset(existing.file.publicId, existing.file.resourceType, "authenticated");
  return existing;
}

/** Swaps a material with its neighbour inside the same module. */
export async function moveMaterial(batch: BatchRecord, materialId: unknown, direction: "up" | "down") {
  const existing = await materialOfBatch(batch.id, materialId);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(col("batchMaterials").where("batchId", "==", batch.id));
    const siblings = snap.docs
      .map(mapMaterial)
      .filter((m): m is MaterialRecord => m !== null && m.module === existing.module)
      .sort((a, b) => a.order - b.order);
    const index = siblings.findIndex((m) => m.id === existing.id);
    const other = siblings[direction === "up" ? index - 1 : index + 1];
    if (index === -1 || !other) return;
    const self = siblings[index];
    // Equal orders (older data) still swap to a distinct position.
    const [a, b] = self.order === other.order ? [other.order + (direction === "up" ? -0.5 : 0.5), self.order] : [other.order, self.order];
    tx.update(col("batchMaterials").doc(self.id), { order: a });
    tx.update(col("batchMaterials").doc(other.id), { order: b });
  });
}
