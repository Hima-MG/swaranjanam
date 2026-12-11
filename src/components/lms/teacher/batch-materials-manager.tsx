"use client";

import { Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { addFileMaterial, addLinkMaterial, createMaterialUpload, editMaterial, publishMaterial, removeMaterial, reorderMaterial } from "@/app/(account)/teacher/material-actions";
import { FormAlert } from "@/components/forms/form-alert";
import { FormField } from "@/components/forms/form-field";
import { ConfirmDialog } from "@/components/lms/confirm-dialog";
import { MaterialContent, materialHeading, MaterialTypeIcon } from "@/components/lms/material-content";
import { ReorderButtons } from "@/components/lms/teacher/reorder-buttons";
import { UploadProgress } from "@/components/lms/teacher/upload-progress";
import { useMediaUpload } from "@/components/lms/teacher/use-media-upload";
import { useServerAction } from "@/components/lms/use-server-action";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/loading-state";
import { Modal } from "@/components/ui/modal";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { DEFAULT_MODULE, groupByModule, isFileType, MATERIAL_LIMITS, MATERIAL_TYPE_LABELS, MATERIAL_TYPES, type MaterialDetailsInput, type MaterialType, type MaterialView } from "@/lib/lms/materials";
import { youTubeWatchUrl } from "@/lib/lms/recordings";
import { UPLOAD_RULES } from "@/lib/media/config";

function FieldError({ message }: { message?: string }) {
  return message ? <p className="text-xs text-destructive">{message}</p> : null;
}

/** Add (no `existing`) or edit one material. Submitting with "Save draft" or "Publish" sets the status. */
function MaterialFormDialog({ batchId, modules, existing }: { batchId: string; modules: string[]; existing?: MaterialView }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<MaterialType>(existing?.type ?? "youtube");
  const action = useServerAction();
  const media = useMediaUpload();
  const busy = action.pending || media.busy;
  const prefix = existing ? `material-${existing.id}` : "material-new";
  const errors = action.fieldErrors;
  const defaultUrl = existing?.type === "youtube" && existing.videoId ? youTubeWatchUrl(existing.videoId) : (existing?.url ?? "");

  function submit(form: HTMLFormElement, status: "draft" | "published") {
    const data = new FormData(form);
    const input: MaterialDetailsInput = {
      title: data.get("title"),
      description: data.get("description"),
      module: data.get("module"),
      lessonNumber: data.get("lessonNumber"),
      url: data.get("url"),
      status,
    };
    const close = () => setOpen(false);
    if (existing) {
      action.run(() => editMaterial(batchId, existing.id, input), { onSuccess: close });
    } else if (isFileType(type)) {
      const file = data.get("file");
      if (!(file instanceof File) || file.size === 0) {
        media.setError("Please choose a file to upload.");
        return;
      }
      action.reset();
      void media.upload({
        file,
        kind: type,
        getTicket: () => createMaterialUpload(batchId, type, input),
        save: (receipt) => addFileMaterial(batchId, type, input, file.name, receipt),
        onSuccess: close,
      });
    } else {
      action.run(() => addLinkMaterial(batchId, type, input), { onSuccess: close });
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (next) {
          action.reset();
          media.setError(null);
        }
        setOpen(next);
      }}
      className="sm:max-w-lg"
      trigger={
        existing ? (
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Edit ${existing.title}`} title="Edit">
            <Pencil />
          </Button>
        ) : (
          <Button type="button" size="sm">
            <Plus data-icon="inline-start" />
            Add material
          </Button>
        )
      }
      title={existing ? "Edit material" : "Add learning material"}
      description="Materials belong to this batch only. Students of the batch see them after you publish."
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
          submit(event.currentTarget, submitter?.value === "published" ? "published" : "draft");
        }}
      >
        <fieldset disabled={busy} className="flex flex-col gap-4">
          {!existing && (
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${prefix}-type`} className="text-sm font-medium text-brown">
                Type
              </Label>
              <NativeSelect id={`${prefix}-type`} value={type} onChange={(e) => setType(e.target.value as MaterialType)}>
                {MATERIAL_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {MATERIAL_TYPE_LABELS[t]}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <FormField id={`${prefix}-title`} name="title" label="Title" maxLength={MATERIAL_LIMITS.title} defaultValue={existing?.title} aria-invalid={errors.title ? true : undefined} required />
            <FieldError message={errors.title} />
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <div className="flex flex-col gap-1">
              <FormField id={`${prefix}-module`} name="module" label="Module" placeholder={DEFAULT_MODULE} maxLength={MATERIAL_LIMITS.module} defaultValue={existing?.module} list={`${prefix}-modules`} hint="Lessons are grouped by module." />
              <datalist id={`${prefix}-modules`}>
                {modules.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
            <div className="flex flex-col gap-1">
              <FormField id={`${prefix}-lesson`} name="lessonNumber" label="Lesson no." type="number" min={1} max={MATERIAL_LIMITS.lessonNumber} defaultValue={existing?.lessonNumber ?? ""} aria-invalid={errors.lessonNumber ? true : undefined} />
              <FieldError message={errors.lessonNumber} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${prefix}-description`} className="text-sm font-medium text-brown">
              Description
            </Label>
            <Textarea id={`${prefix}-description`} name="description" maxLength={MATERIAL_LIMITS.description} defaultValue={existing?.description} rows={3} />
          </div>
          {(type === "youtube" || type === "link") && (
            <div className="flex flex-col gap-1">
              <FormField
                id={`${prefix}-url`}
                name="url"
                label={type === "youtube" ? "YouTube link" : "Resource link"}
                type="url"
                inputMode="url"
                placeholder={type === "youtube" ? "https://www.youtube.com/watch?v=…" : "https://…"}
                maxLength={MATERIAL_LIMITS.url}
                defaultValue={defaultUrl}
                aria-invalid={errors.url ? true : undefined}
                required
              />
              <FieldError message={errors.url} />
            </div>
          )}
          {isFileType(type) &&
            (existing ? (
              <p className="text-xs text-muted-foreground">
                File: {existing.fileName ?? MATERIAL_TYPE_LABELS[type]}. To replace the file, delete this material and upload a new one.
              </p>
            ) : (
              <FormField
                id={`${prefix}-file`}
                name="file"
                label="File"
                type="file"
                accept={UPLOAD_RULES[type].accept.join(",")}
                hint={UPLOAD_RULES[type].label}
                className="[&_input]:h-auto [&_input]:py-2.5"
                required
              />
            ))}
        </fieldset>
        {media.busy && media.status && <UploadProgress status={media.status} progress={media.progress} phase={media.phase} />}
        {(action.error || media.error) && <FormAlert tone="error">{action.error ?? media.error}</FormAlert>}
        <div className="flex flex-wrap justify-end gap-2">
          {media.phase === "uploading" ? (
            <Button type="button" variant="outline" onClick={media.cancel}>
              Cancel upload
            </Button>
          ) : (
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Close
            </Button>
          )}
          <Button type="submit" value="draft" variant="outline" disabled={busy}>
            Save draft
          </Button>
          <Button type="submit" value="published" disabled={busy}>
            {busy && <Spinner className="size-4 text-cream" />}
            Publish
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function PublishToggle({ batchId, material }: { batchId: string; material: MaterialView }) {
  const { pending, error, run } = useServerAction();
  const published = material.status === "published";
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={pending}
        aria-label={published ? `Move ${material.title} to draft` : `Publish ${material.title}`}
        title={published ? "Move to draft" : "Publish"}
        onClick={() => run(() => publishMaterial(batchId, material.id, !published))}
      >
        {published ? <EyeOff /> : <Eye />}
      </Button>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </>
  );
}

export function BatchMaterialsManager({ batchId, materials }: { batchId: string; materials: MaterialView[] }) {
  const groups = groupByModule(materials);
  const modules = groups.map((g) => g.module);
  const [previewId, setPreviewId] = useState<string | null>(null);

  return (
    <section aria-labelledby="materials" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="materials" className="type-h3">Learning materials</h2>
          <p className="text-sm text-muted-foreground">YouTube videos, PDF notes, audio lessons and links for this batch. Only published items are visible to its learners.</p>
        </div>
        <MaterialFormDialog batchId={batchId} modules={modules} />
      </div>

      {groups.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-cream-deep/50 p-6 text-sm text-muted-foreground">No learning materials yet. Add a video, notes, audio or link to get started.</p>
      ) : (
        groups.map((group) => (
          <div key={group.module} className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold tracking-wide text-maroon uppercase">{group.module}</h3>
            <ul className="divide-y divide-border rounded-2xl border border-border bg-card shadow-soft">
              {group.items.map((m, i) => (
                <li key={m.id} className="flex flex-col gap-3 px-5 py-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <button type="button" className="flex min-w-0 items-start gap-2 text-left" onClick={() => setPreviewId(previewId === m.id ? null : m.id)} aria-expanded={previewId === m.id}>
                      <MaterialTypeIcon type={m.type} className="mt-0.5 size-4 shrink-0 text-maroon" />
                      <span className="min-w-0">
                        <span className="block font-medium break-words text-brown hover:text-maroon">{materialHeading(m)}</span>
                        <span className="block text-xs text-muted-foreground">
                          {MATERIAL_TYPE_LABELS[m.type]} · {previewId === m.id ? "Hide preview" : "Preview"}
                        </span>
                      </span>
                    </button>
                    <span className="flex flex-wrap items-center gap-1">
                      <Badge variant={m.status === "published" ? "gold" : "secondary"}>{m.status === "published" ? "Published" : "Draft"}</Badge>
                      <ReorderButtons label={m.title} isFirst={i === 0} isLast={i === group.items.length - 1} onMove={(direction) => reorderMaterial(batchId, m.id, direction)} />
                      <PublishToggle batchId={batchId} material={m} />
                      <MaterialFormDialog batchId={batchId} modules={modules} existing={m} />
                      <ConfirmDialog
                        trigger={
                          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Delete ${m.title}`} title="Delete">
                            <Trash2 />
                          </Button>
                        }
                        title="Delete this material?"
                        description={`"${m.title}" will be removed from this batch${isFileType(m.type) ? " and its file deleted" : ""}. This cannot be undone.`}
                        confirmLabel="Delete"
                        action={() => removeMaterial(batchId, m.id)}
                      />
                    </span>
                  </div>
                  {previewId === m.id && <MaterialContent material={m} />}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
