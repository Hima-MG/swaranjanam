import { Download, ExternalLink, FileText, Headphones, Link2, PlayCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format-date";
import { MATERIAL_TYPE_LABELS, type MaterialType, type MaterialView } from "@/lib/lms/materials";
import { youTubeEmbedUrl, youTubeWatchUrl } from "@/lib/lms/recordings";
import { formatBytes } from "@/lib/media/config";

const ICONS: Record<MaterialType, typeof FileText> = { youtube: PlayCircle, pdf: FileText, audio: Headphones, link: Link2 };

export function MaterialTypeIcon({ type, className }: { type: MaterialType; className?: string }) {
  const Icon = ICONS[type];
  return <Icon className={className ?? "size-4 text-maroon"} aria-label={MATERIAL_TYPE_LABELS[type]} />;
}

/** Heading line: "Lesson 3 · Title". */
export function materialHeading(m: Pick<MaterialView, "lessonNumber" | "title">): string {
  return m.lessonNumber ? `Lesson ${m.lessonNumber} · ${m.title}` : m.title;
}

/** The viewer for one material: YouTube embed, PDF preview + download, audio player or external link. */
export function MaterialContent({ material }: { material: MaterialView }) {
  const m = material;
  return (
    <div className="flex flex-col gap-3">
      {m.description && <p className="text-sm whitespace-pre-line text-muted-foreground">{m.description}</p>}

      {m.type === "youtube" && m.videoId && (
        <div className="flex flex-col gap-2">
          <div className="aspect-video w-full overflow-hidden rounded-xl border border-border bg-black">
            <iframe
              src={youTubeEmbedUrl(m.videoId)}
              title={m.title}
              className="size-full"
              loading="lazy"
              allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
          <a href={youTubeWatchUrl(m.videoId)} target="_blank" rel="noopener noreferrer" className="self-start text-xs font-semibold text-maroon hover:underline">
            Open on YouTube
          </a>
        </div>
      )}

      {m.type === "pdf" &&
        (m.fileUrl ? (
          <div className="flex flex-col gap-2">
            <iframe src={m.fileUrl} title={m.title} className="hidden h-[28rem] w-full rounded-xl border border-border bg-white sm:block" loading="lazy" />
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline">
                <a href={m.fileUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink data-icon="inline-start" />
                  Open PDF
                </a>
              </Button>
              {m.downloadUrl && (
                <Button asChild size="sm" variant="ghost">
                  <a href={m.downloadUrl} download={m.fileName ?? undefined}>
                    <Download data-icon="inline-start" />
                    Download{m.bytes ? ` (${formatBytes(m.bytes)})` : ""}
                  </a>
                </Button>
              )}
            </div>
          </div>
        ) : (
          <p className="text-sm text-destructive">This file is unavailable right now. Please try again later.</p>
        ))}

      {m.type === "audio" &&
        (m.fileUrl ? (
          <audio controls preload="none" src={m.fileUrl} className="w-full" controlsList="nodownload">
            Your browser does not support audio playback.
          </audio>
        ) : (
          <p className="text-sm text-destructive">This file is unavailable right now. Please try again later.</p>
        ))}

      {m.type === "link" && m.url && (
        <Button asChild size="sm" variant="outline" className="self-start">
          <a href={m.url} target="_blank" rel="noopener noreferrer nofollow">
            <ExternalLink data-icon="inline-start" />
            Open resource
          </a>
        </Button>
      )}

      {(m.publishedAt ?? m.createdAt) && <p className="text-xs text-muted-foreground">Added {formatDate(m.publishedAt ?? m.createdAt)}</p>}
    </div>
  );
}
