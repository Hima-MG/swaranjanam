// Batch learning materials (pure, no I/O): types, labels and input validation
// shared by the teacher forms (early feedback) and the Server Actions
// (authoritative). Stored in batchMaterials/{autoId}, server-only.

import { parseYouTubeVideoId, RECORDING_URL_ERROR } from "@/lib/lms/recordings";
import { cleanText, type FieldErrors } from "@/lib/lms/validation";

export const MATERIAL_TYPES = ["youtube", "pdf", "audio", "link"] as const;
export type MaterialType = (typeof MATERIAL_TYPES)[number];

/** Types backed by an uploaded file (Cloudinary, authenticated delivery). */
export type MaterialFileType = Extract<MaterialType, "pdf" | "audio">;

export const MATERIAL_STATUSES = ["draft", "published"] as const;
export type MaterialStatus = (typeof MATERIAL_STATUSES)[number];

export const MATERIAL_TYPE_LABELS: Record<MaterialType, string> = {
  youtube: "YouTube video",
  pdf: "PDF notes",
  audio: "Audio lesson",
  link: "External link",
};

export const MATERIAL_LIMITS = { title: 150, description: 2000, module: 80, url: 500, lessonNumber: 999 } as const;

/** Module shown for materials without one. */
export const DEFAULT_MODULE = "General";

export function isFileType(type: MaterialType): type is MaterialFileType {
  return type === "pdf" || type === "audio";
}

export interface MaterialFile {
  publicId: string;
  resourceType: "image" | "video" | "raw";
  format: string;
  version: number;
  bytes: number;
  fileName: string | null;
}

/** Teacher view of a material (never sent to students as is: files carry no URL). */
export interface MaterialRecord {
  id: string;
  batchId: string;
  courseId: string;
  type: MaterialType;
  title: string;
  description: string;
  module: string;
  lessonNumber: number | null;
  order: number;
  status: MaterialStatus;
  videoId: string | null;
  url: string | null;
  file: MaterialFile | null;
  createdAt: string | null;
  updatedAt: string | null;
  publishedAt: string | null;
}

/** What the browser receives: files resolved to signed delivery URLs on the server (the bare asset is not public). */
export interface MaterialView extends Omit<MaterialRecord, "file"> {
  fileUrl: string | null;
  downloadUrl: string | null;
  fileName: string | null;
  bytes: number | null;
}

export interface MaterialDetailsInput {
  title: unknown;
  description: unknown;
  module: unknown;
  lessonNumber: unknown;
  status: unknown;
  /** YouTube / external link URL (ignored for file types). */
  url?: unknown;
}

export interface MaterialDetails {
  title: string;
  description: string;
  module: string;
  lessonNumber: number | null;
  status: MaterialStatus;
}

export function parseMaterialType(value: unknown): MaterialType | null {
  return typeof value === "string" && (MATERIAL_TYPES as readonly string[]).includes(value) ? (value as MaterialType) : null;
}

/** External resource links: https only, no credentials. */
export function parseExternalUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw || raw.length > MATERIAL_LIMITS.url) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Validates the common fields, plus the URL for YouTube / link materials. */
export function parseMaterialInput(type: MaterialType, input: MaterialDetailsInput) {
  const errors: FieldErrors = {};
  const title = cleanText(input?.title, MATERIAL_LIMITS.title);
  if (!title) errors.title = "Enter a title.";
  const description = cleanText(input?.description, MATERIAL_LIMITS.description);
  const moduleName = cleanText(input?.module, MATERIAL_LIMITS.module) || DEFAULT_MODULE;

  let lessonNumber: number | null = null;
  const rawLesson = typeof input?.lessonNumber === "string" ? input.lessonNumber.trim() : input?.lessonNumber;
  if (rawLesson !== "" && rawLesson !== null && rawLesson !== undefined) {
    const n = Number(rawLesson);
    if (Number.isInteger(n) && n >= 1 && n <= MATERIAL_LIMITS.lessonNumber) lessonNumber = n;
    else errors.lessonNumber = `Lesson number must be a whole number from 1 to ${MATERIAL_LIMITS.lessonNumber}.`;
  }

  const status: MaterialStatus = input?.status === "published" ? "published" : "draft";

  let videoId: string | null = null;
  let url: string | null = null;
  if (type === "youtube") {
    videoId = parseYouTubeVideoId(input?.url);
    if (!videoId) errors.url = RECORDING_URL_ERROR;
  } else if (type === "link") {
    url = parseExternalUrl(input?.url);
    if (!url) errors.url = "Enter a full link starting with https://";
  }

  const value: MaterialDetails = { title, description, module: moduleName, lessonNumber, status };
  return { value, videoId, url, errors };
}

/** Groups materials into modules, in the order each module first appears; materials keep their order. */
export function groupByModule<T extends { module: string; order: number }>(materials: T[]): { module: string; items: T[] }[] {
  const sorted = [...materials].sort((a, b) => a.order - b.order);
  const groups = new Map<string, T[]>();
  for (const m of sorted) {
    const key = m.module || DEFAULT_MODULE;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  return [...groups].map(([module, items]) => ({ module, items }));
}
