import type { ResourceType } from "@/lib/lms/types";

// Upload rules shared by the browser (early feedback) and the server (the
// authoritative check, run against Cloudinary's own record of the asset).

const MB = 1024 * 1024;

export type UploadKind = ResourceType;

export type CloudinaryResourceType = "image" | "video" | "raw";

export interface UploadRule {
  /**
   * Cloudinary resource type the file is uploaded as. Audio uploads as
   * "video" (Cloudinary's audio handling); PDFs as "image" (page previews and
   * inline viewing); Word/PowerPoint/Excel/text files as "raw" (delivered
   * unchanged, with their file extension kept in the public id).
   */
  resourceType: CloudinaryResourceType;
  /** Formats Cloudinary must detect (signed as `allowed_formats`). */
  formats: string[];
  /** MIME types offered in the file picker. */
  accept: string[];
  maxBytes: number;
  label: string;
}

/**
 * Size limits stay at or below Cloudinary's free-plan per-file limits
 * (10 MB images and raw files, 100 MB video) because uploads are sent in a
 * single request.
 */
export const UPLOAD_RULES: Record<UploadKind, UploadRule> = {
  image: {
    resourceType: "image",
    formats: ["jpg", "jpeg", "png", "webp"],
    accept: ["image/jpeg", "image/png", "image/webp"],
    maxBytes: 10 * MB,
    label: "JPG, PNG or WebP image, up to 10 MB",
  },
  pdf: {
    resourceType: "image",
    formats: ["pdf"],
    accept: ["application/pdf"],
    maxBytes: 10 * MB,
    label: "PDF, up to 10 MB",
  },
  document: {
    resourceType: "raw",
    formats: ["doc", "docx", "ppt", "pptx", "xls", "xlsx", "odt", "rtf", "txt"],
    accept: [
      ".doc",
      ".docx",
      ".ppt",
      ".pptx",
      ".xls",
      ".xlsx",
      ".odt",
      ".rtf",
      ".txt",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.ms-powerpoint",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.oasis.opendocument.text",
      "application/rtf",
      "text/plain",
    ],
    maxBytes: 10 * MB,
    label: "Word, PowerPoint, Excel, ODT, RTF or text file, up to 10 MB",
  },
  audio: {
    resourceType: "video",
    // Cloudinary reports the detected container, not the file's extension:
    // M4A and AAC-in-MP4 files come back as "mp4", some MP3s as "mpga"/"mpeg".
    formats: ["mp3", "mpga", "mpeg", "m4a", "mp4", "aac", "wav", "ogg", "oga", "webm"],
    accept: [
      ".mp3",
      ".m4a",
      ".aac",
      ".wav",
      ".ogg",
      ".webm",
      "audio/mpeg",
      "audio/mp3",
      "audio/mp4",
      "audio/x-m4a",
      "audio/aac",
      "audio/wav",
      "audio/x-wav",
      "audio/ogg",
      "audio/webm",
    ],
    maxBytes: 50 * MB,
    label: "MP3, M4A, AAC, WAV or OGG audio, up to 50 MB",
  },
  video: {
    resourceType: "video",
    formats: ["mp4", "mov", "webm", "m4v"],
    accept: [".mp4", ".mov", ".webm", ".m4v", "video/mp4", "video/quicktime", "video/webm", "video/x-m4v"],
    maxBytes: 100 * MB,
    label: "MP4, MOV or WebM video, up to 100 MB",
  },
};

/**
 * What the browser checks a picked file against: its extension, and its MIME
 * type when the browser reports one. Browsers often report an empty type, a
 * generic one, or a variant (Windows: "audio/x-m4a"; Chrome: "video/mp4" for
 * .m4a), so a known extension with a same-family MIME type is accepted.
 */
const FILE_CHECKS: Record<UploadKind, { extensions: string[]; mimeTypes: string[]; families: string[] }> = {
  image: { extensions: ["jpg", "jpeg", "png", "webp"], mimeTypes: ["image/jpeg", "image/png", "image/webp"], families: ["image/"] },
  pdf: { extensions: ["pdf"], mimeTypes: ["application/pdf", "application/x-pdf"], families: [] },
  document: { extensions: UPLOAD_RULES.document.formats, mimeTypes: [], families: ["application/", "text/"] },
  audio: {
    // "webm": recordings made in the browser (Chrome/Firefox MediaRecorder).
    extensions: ["mp3", "m4a", "aac", "wav", "ogg", "webm"],
    mimeTypes: ["audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/wav", "audio/x-wav", "audio/ogg", "audio/webm"],
    families: ["audio/", "video/mp4", "video/webm", "application/ogg"],
  },
  video: {
    extensions: ["mp4", "mov", "webm", "m4v"],
    mimeTypes: ["video/mp4", "video/quicktime", "video/webm", "video/x-m4v"],
    families: ["video/"],
  },
};

const GENERIC_MIME = new Set(["", "application/octet-stream", "binary/octet-stream"]);

export function fileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot === -1 ? "" : fileName.slice(dot + 1).toLowerCase();
}

/** True when the file's extension and reported MIME type both fit `kind`. */
export function isAcceptedFileType(kind: UploadKind, file: { name: string; type?: string }): boolean {
  const check = FILE_CHECKS[kind];
  const ext = fileExtension(file.name);
  const mime = (file.type ?? "").toLowerCase().split(";")[0].trim();
  const mimeKnown = check.mimeTypes.includes(mime);
  const mimeFits = mimeKnown || GENERIC_MIME.has(mime) || check.families.some((f) => mime.startsWith(f));
  if (check.extensions.includes(ext)) return mimeFits;
  // No usable extension: fall back to an exact, known MIME type.
  return (ext === "" || ext.length > 5) && mimeKnown;
}

/** Browser-side pre-check. Returns an error message, or null when the file looks acceptable. */
export function checkFileForUpload(kind: UploadKind, file: { name: string; size: number; type?: string }): string | null {
  const rule = UPLOAD_RULES[kind];
  if (file.size === 0) return "That file is empty.";
  if (file.size > rule.maxBytes) {
    return `That file is ${formatBytes(file.size)}. The limit is ${formatBytes(rule.maxBytes)}.`;
  }
  if (!isAcceptedFileType(kind, file)) {
    return `Unsupported file type. Please choose a ${rule.label}.`;
  }
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`;
}

// --- External video links ----------------------------------------------------

/**
 * Only YouTube and Vimeo links are accepted as external video. They are
 * converted to the provider's embed URL so students never leave the lesson.
 * Returns null for anything else.
 */
export function toApprovedVideoEmbed(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^www\.|^m\./, "");
  const idPattern = /^[A-Za-z0-9_-]{6,20}$/;

  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const id =
      url.pathname === "/watch"
        ? url.searchParams.get("v")
        : url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1];
    return id && idPattern.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === "youtu.be") {
    const id = url.pathname.slice(1);
    return idPattern.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = url.pathname.match(/^\/(?:video\/)?(\d{5,12})(?:\/|$)/)?.[1];
    return id ? `https://player.vimeo.com/video/${id}` : null;
  }
  return null;
}

/** Hosts the lesson player will load in an iframe. */
export const EMBED_HOSTS = ["www.youtube-nocookie.com", "player.vimeo.com"];

/**
 * Download URL for a Cloudinary file: asks Cloudinary to send it as an
 * attachment. Raw files (documents) do not accept delivery flags and are
 * returned unchanged; browsers download them anyway.
 */
export function attachmentUrl(url: string): string {
  if (url.includes("/raw/upload/")) return url;
  return url.replace("/upload/", "/upload/fl_attachment/");
}

/** Resource kinds students may be allowed to download (documents always are). */
export function isDownloadableKind(kind: string): boolean {
  return kind === "pdf" || kind === "image" || kind === "document";
}
