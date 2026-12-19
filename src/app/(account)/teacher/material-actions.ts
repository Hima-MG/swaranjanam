"use server";

import { refresh } from "next/cache";

import { isFileType, MATERIAL_TYPE_LABELS, parseMaterialInput, parseMaterialType, type MaterialDetailsInput } from "@/lib/lms/materials";
import { writeAudit } from "@/lib/lms/server/audit";
import { AccessError, requireActionUser, runAction } from "@/lib/lms/server/access";
import { createMaterial, deleteMaterial, getBatchMaterial, moveMaterial, requireManagedBatch, setMaterialStatus, updateMaterial } from "@/lib/lms/server/materials";
import type { ActionResult } from "@/lib/lms/types";
import { cleanText } from "@/lib/lms/validation";
import { createBatchMaterialTicket, verifyBatchMaterialAsset, type UploadReceipt, type UploadTicket } from "@/lib/media/cloudinary";
import { notifyMaterialPublished } from "@/lib/notifications/events";

// Teacher-only batch learning materials. Every action re-verifies the teacher
// session and the batch on the server (the batch id comes from the URL and is
// never trusted), validates input and is audited.

async function authorize(batchId: unknown) {
  const user = await requireActionUser("teacher");
  const batch = await requireManagedBatch(user, batchId);
  return { user, batch };
}

function fileKind(type: unknown): "pdf" | "audio" {
  const parsed = parseMaterialType(type);
  if (!parsed || !isFileType(parsed)) throw new AccessError("Choose PDF notes or an audio lesson.");
  return parsed;
}

function invalid(errors: Record<string, string>) {
  if (Object.keys(errors).length) throw new AccessError("Please fix the highlighted fields.", errors);
}

/** YouTube video or external link. */
export async function addLinkMaterial(batchId: string, type: unknown, input: MaterialDetailsInput): Promise<ActionResult> {
  return runAction("addLinkMaterial", async () => {
    const { user, batch } = await authorize(batchId);
    const kind = parseMaterialType(type);
    if (kind !== "youtube" && kind !== "link") throw new AccessError("Choose a YouTube video or an external link.");
    const parsed = parseMaterialInput(kind, input);
    invalid(parsed.errors);
    const id = await createMaterial(user, batch, kind, parsed.value, { videoId: parsed.videoId, url: parsed.url });
    if (parsed.value.status === "published") await notifyMaterialPublished(id);
    await writeAudit(user, { action: "batch.material.create", targetType: "batch", targetId: batch.id, summary: `Added ${MATERIAL_TYPE_LABELS[kind]} "${parsed.value.title}" (${parsed.value.status}) to ${batch.name} [${id}]` });
    refresh();
    return null;
  });
}

/** Step 1 of a file upload: validates the details first so a bad form never uploads. */
export async function createMaterialUpload(batchId: string, type: unknown, input: MaterialDetailsInput): Promise<ActionResult<UploadTicket>> {
  return runAction("createMaterialUpload", async () => {
    const { batch } = await authorize(batchId);
    const kind = fileKind(type);
    invalid(parseMaterialInput(kind, input).errors);
    return createBatchMaterialTicket(batch.id, kind);
  });
}

/** Step 2: verifies the upload with Cloudinary (in this batch's folder) and saves the material. */
export async function addFileMaterial(batchId: string, type: unknown, input: MaterialDetailsInput, fileName: unknown, receipt: UploadReceipt): Promise<ActionResult> {
  return runAction("addFileMaterial", async () => {
    const { user, batch } = await authorize(batchId);
    const kind = fileKind(type);
    const parsed = parseMaterialInput(kind, input);
    invalid(parsed.errors);
    const asset = await verifyBatchMaterialAsset(batch.id, kind, receipt);
    const id = await createMaterial(user, batch, kind, parsed.value, { asset, fileName: cleanText(fileName, 200) || null });
    if (parsed.value.status === "published") await notifyMaterialPublished(id);
    await writeAudit(user, { action: "batch.material.create", targetType: "batch", targetId: batch.id, summary: `Uploaded ${MATERIAL_TYPE_LABELS[kind]} "${parsed.value.title}" (${parsed.value.status}) to ${batch.name} [${id}]` });
    refresh();
    return null;
  });
}

export async function editMaterial(batchId: string, materialId: string, input: MaterialDetailsInput): Promise<ActionResult> {
  return runAction("editMaterial", async () => {
    const { user, batch } = await authorize(batchId);
    const existing = await getBatchMaterial(batch, materialId);
    // The type comes from the stored record. File materials keep their file; YouTube / link URLs are editable.
    const parsed = parseMaterialInput(existing.type, input);
    invalid(parsed.errors);
    await updateMaterial(user, batch, existing.id, parsed.value, { videoId: parsed.videoId, url: parsed.url });
    if (parsed.value.status === "published") await notifyMaterialPublished(existing.id);
    await writeAudit(user, { action: "batch.material.update", targetType: "batch", targetId: batch.id, summary: `Edited material "${parsed.value.title}" (${parsed.value.status}) in ${batch.name} [${existing.id}]` });
    refresh();
    return null;
  });
}

export async function publishMaterial(batchId: string, materialId: string, publish: boolean): Promise<ActionResult> {
  return runAction("publishMaterial", async () => {
    const { user, batch } = await authorize(batchId);
    const existing = await setMaterialStatus(user, batch, materialId, publish ? "published" : "draft");
    if (publish) await notifyMaterialPublished(existing.id);
    await writeAudit(user, { action: publish ? "batch.material.publish" : "batch.material.unpublish", targetType: "batch", targetId: batch.id, summary: `${publish ? "Published" : "Moved to draft"} "${existing.title}" in ${batch.name} [${existing.id}]` });
    refresh();
    return null;
  });
}

export async function removeMaterial(batchId: string, materialId: string): Promise<ActionResult> {
  return runAction("removeMaterial", async () => {
    const { user, batch } = await authorize(batchId);
    const existing = await deleteMaterial(batch, materialId);
    await writeAudit(user, { action: "batch.material.delete", targetType: "batch", targetId: batch.id, summary: `Deleted material "${existing.title}" from ${batch.name} [${existing.id}]` });
    refresh();
    return null;
  });
}

export async function reorderMaterial(batchId: string, materialId: string, direction: "up" | "down"): Promise<ActionResult> {
  return runAction("reorderMaterial", async () => {
    const { batch } = await authorize(batchId);
    if (direction !== "up" && direction !== "down") throw new AccessError("Invalid direction.");
    await moveMaterial(batch, materialId, direction);
    refresh();
    return null;
  });
}
