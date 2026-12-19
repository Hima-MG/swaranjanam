"use client";

import { Mic, Square, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { createPracticeUpload, resubmitPractice, submitPractice } from "@/app/(account)/dashboard/practice-actions";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmissionMedia } from "@/components/lms/submission-media";
import { StudentSubmissionBadge, SubmissionTracker } from "@/components/lms/student/submission-status";
import { UploadProgress } from "@/components/lms/teacher/upload-progress";
import { useMediaUpload } from "@/components/lms/teacher/use-media-upload";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/loading-state";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime } from "@/lib/format-date";
import { UPLOAD_RULES } from "@/lib/media/config";
import type { SubmissionRecord } from "@/lib/lms/types";

// MediaRecorder formats in order of preference (Safari records MP4/AAC,
// Chrome and Firefox WebM/Opus). Each one is accepted by the audio upload rule.
const RECORDER_TYPES: [mime: string, ext: string][] = [
  ["audio/mp4", "m4a"],
  ["audio/webm;codecs=opus", "webm"],
  ["audio/webm", "webm"],
  ["audio/ogg;codecs=opus", "ogg"],
];

/** Record audio in the browser. Calls onRecorded with an upload-ready File (or null when discarded). */
function AudioRecorder({ onRecorded }: { onRecorded: (file: File | null) => void }) {
  const [state, setState] = useState<"idle" | "recording" | "done">("idle");
  const [seconds, setSeconds] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    if (state !== "recording") return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [state]);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);
  useEffect(() => () => recorderRef.current?.stream.getTracks().forEach((t) => t.stop()), []);

  async function start() {
    setProblem(null);
    const supported = typeof MediaRecorder !== "undefined" ? RECORDER_TYPES.find(([mime]) => MediaRecorder.isTypeSupported(mime)) : undefined;
    if (!supported || !navigator.mediaDevices?.getUserMedia) {
      setProblem("Recording is not supported in this browser. Please upload a recording file instead.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setProblem("Microphone access was blocked. Allow the microphone in your browser settings, or upload a file instead.");
      return;
    }
    const [mime, ext] = supported;
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const type = mime.split(";")[0];
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
      const file = new File(chunks, `recording-${stamp}.${ext}`, { type });
      setPreview(URL.createObjectURL(file));
      setState("done");
      onRecorded(file);
    };
    recorderRef.current = recorder;
    recorder.start();
    setSeconds(0);
    setState("recording");
  }

  function stop() {
    recorderRef.current?.stop();
  }

  function discard() {
    setPreview(null);
    setState("idle");
    onRecorded(null);
  }

  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-ivory/70 p-3">
      {state === "idle" && (
        <Button type="button" variant="outline" className="self-start" onClick={start}>
          <Mic data-icon="inline-start" />
          Record now
        </Button>
      )}
      {state === "recording" && (
        <div className="flex items-center gap-3">
          <span className="relative flex size-3" aria-hidden="true">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-maroon/60" />
            <span className="relative inline-flex size-3 rounded-full bg-maroon" />
          </span>
          <span className="font-mono text-sm text-brown" aria-live="polite">Recording {time}</span>
          <Button type="button" size="sm" onClick={stop}>
            <Square data-icon="inline-start" />
            Stop
          </Button>
        </div>
      )}
      {state === "done" && preview && (
        <div className="flex flex-col gap-2">
          <audio controls src={preview} className="w-full" />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">Recorded {time}. This recording will be uploaded.</span>
            <Button type="button" size="sm" variant="ghost" onClick={discard}>
              <Trash2 data-icon="inline-start" />
              Discard
            </Button>
          </div>
        </div>
      )}
      {problem && <p className="text-xs text-destructive">{problem}</p>}
    </div>
  );
}

/** Upload form for a new submission (submissionId absent) or a resubmission. */
export function PracticeUploadForm({
  courseId,
  lessonId,
  defaultTitle,
  submissionId,
  onDone,
}: {
  courseId: string;
  lessonId: string | null;
  defaultTitle: string;
  submissionId?: string;
  onDone?: () => void;
}) {
  const [kind, setKind] = useState<"audio" | "video">("audio");
  const [recorded, setRecorded] = useState<File | null>(null);
  const [recorderKey, setRecorderKey] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const { upload, cancel, busy, phase, progress, status, error } = useMediaUpload();
  const rule = UPLOAD_RULES[kind];
  const id = submissionId ?? `new-${courseId}`;
  const useRecording = kind === "audio" && recorded !== null;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setDone(false);
        const form = event.currentTarget;
        const data = new FormData(form);
        const picked = data.get("file");
        const file = useRecording ? recorded : picked instanceof File && picked.size > 0 ? picked : null;
        const title = String(data.get("title") ?? "").trim();
        if (!file) {
          setFormError(kind === "audio" ? "Record your practice or choose a recording file." : "Choose a video to upload.");
          return;
        }
        if (!submissionId && !title) {
          setFormError("Give your recording a title.");
          return;
        }
        setFormError(null);
        const fields = { kind, title, note: data.get("note"), fileName: file.name };
        void upload({
          file,
          kind,
          getTicket: () => createPracticeUpload(courseId, kind),
          save: (receipt) =>
            submissionId
              ? resubmitPractice(submissionId, { ...fields, receipt })
              : submitPractice(courseId, lessonId, { ...fields, receipt }),
          onSuccess: () => {
            form.reset();
            setRecorded(null);
            setRecorderKey((k) => k + 1);
            setDone(true);
            onDone?.();
          },
        });
      }}
    >
      <fieldset disabled={busy} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`kind-${id}`} className="text-sm font-medium text-brown">Type</Label>
            <NativeSelect id={`kind-${id}`} value={kind} onChange={(e) => setKind(e.target.value as "audio" | "video")}>
              <option value="audio">Audio</option>
              <option value="video">Video</option>
            </NativeSelect>
          </div>
          {!submissionId && (
            <div className="flex flex-col gap-2">
              <Label htmlFor={`title-${id}`} className="text-sm font-medium text-brown">Title</Label>
              <Input id={`title-${id}`} name="title" defaultValue={defaultTitle} maxLength={150} required />
            </div>
          )}
        </div>
        {kind === "audio" && <AudioRecorder key={recorderKey} onRecorded={setRecorded} />}
        {!useRecording && (
          <div className="flex flex-col gap-2">
            <Label htmlFor={`file-${id}`} className="text-sm font-medium text-brown">
              {kind === "audio" ? "…or upload a recording file" : "Video file"}
            </Label>
            <Input id={`file-${id}`} name="file" type="file" accept={rule.accept.join(",")} className="h-auto py-2.5" />
            <p className="text-xs text-muted-foreground">{rule.label}</p>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor={`note-${id}`} className="text-sm font-medium text-brown">Message to your teacher (optional)</Label>
          <Textarea id={`note-${id}`} name="note" maxLength={1000} rows={2} className="min-h-16" />
        </div>
      </fieldset>
      {busy && status && <UploadProgress status={status} progress={progress} phase={phase} />}
      {(formError || error) && <FormAlert tone="error">{formError ?? error}</FormAlert>}
      {done && !busy && <FormAlert tone="success">Submitted. Your teacher will review it and leave feedback here.</FormAlert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? <Spinner className="size-4 text-cream" /> : <Upload data-icon="inline-start" />}
          {submissionId ? "Submit corrected recording" : "Submit recording"}
        </Button>
        {phase === "uploading" && (
          <Button type="button" variant="outline" onClick={cancel}>
            Cancel upload
          </Button>
        )}
      </div>
    </form>
  );
}

export function SubmissionCard({ submission, context }: { submission: SubmissionRecord; context?: string }) {
  const [resubmitting, setResubmitting] = useState(false);
  const latest = submission.attempts.at(-1);
  const earlier = submission.attempts.slice(0, -1);
  return (
    <li className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="font-semibold break-words text-brown">{submission.title}</h4>
          {context && <p className="text-xs text-muted-foreground">{context}</p>}
        </div>
        <StudentSubmissionBadge status={submission.status} />
      </div>
      <SubmissionTracker submission={submission} />
      {latest && <SubmissionMedia attempt={latest} />}
      {submission.feedback.length > 0 && (
        <div className="flex flex-col gap-2">
          <h5 className="text-xs font-semibold tracking-wide text-brown-muted uppercase">Teacher feedback</h5>
          <ol className="flex flex-col gap-2">
            {[...submission.feedback].reverse().map((f, i) => (
              <li key={i} className="rounded-xl border border-gold/30 bg-gold-soft/40 p-3 text-sm">
                <p className="whitespace-pre-line text-brown">{f.text}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {f.byName ?? "Teacher"} · attempt {f.attempt} · {formatDateTime(f.at)}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}
      {earlier.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold text-maroon">Earlier attempts ({earlier.length})</summary>
          <ul className="mt-3 flex flex-col gap-4">
            {[...earlier].reverse().map((a) => (
              <li key={a.number}>
                <SubmissionMedia attempt={a} />
              </li>
            ))}
          </ul>
        </details>
      )}
      {submission.status !== "pending_review" &&
        (resubmitting ? (
          <div className="rounded-xl border border-border p-4">
            <PracticeUploadForm
              courseId={submission.courseId}
              lessonId={submission.lessonId}
              defaultTitle={submission.title}
              submissionId={submission.id}
              onDone={() => setResubmitting(false)}
            />
          </div>
        ) : (
          <Button
            type="button"
            variant={submission.status === "needs_revision" ? "default" : "outline"}
            size="sm"
            className="self-start"
            onClick={() => setResubmitting(true)}
          >
            <Upload data-icon="inline-start" />
            {submission.status === "needs_revision" ? "Resubmit with corrections" : "Upload a new attempt"}
          </Button>
        ))}
    </li>
  );
}

/** "Practice" section under a lesson: the student's own recordings and feedback. */
export function PracticePanel({
  courseId,
  lessonId,
  lessonTitle,
  submissions,
}: {
  courseId: string;
  lessonId: string;
  lessonTitle: string;
  submissions: SubmissionRecord[];
}) {
  return (
    <section aria-labelledby="practice" className="flex flex-col gap-4">
      <h2 id="practice" className="type-h3 flex items-center gap-2">
        <Mic className="size-5 text-gold" aria-hidden="true" />
        Submit your recording
      </h2>
      <p className="text-sm text-muted-foreground">
        Record yourself practising this lesson and send it for your teacher’s feedback. Only you and your teachers can see
        your recordings.
      </p>
      {submissions.length > 0 && (
        <ul className="flex flex-col gap-4">
          {submissions.map((s) => (
            <SubmissionCard key={s.id} submission={s} />
          ))}
        </ul>
      )}
      <div className="rounded-2xl border border-dashed border-border bg-cream-deep/40 p-5">
        <h3 className="mb-4 font-semibold text-brown">New recording</h3>
        <PracticeUploadForm courseId={courseId} lessonId={lessonId} defaultTitle={lessonTitle} />
      </div>
    </section>
  );
}

/** Course picker + upload form, for submitting from the dashboard rather than a lesson page. */
export function CourseSubmissionForm({ courses, initialCourseId }: { courses: { id: string; title: string }[]; initialCourseId?: string }) {
  const [courseId, setCourseId] = useState(
    initialCourseId && courses.some((c) => c.id === initialCourseId) ? initialCourseId : (courses[0]?.id ?? ""),
  );
  const course = courses.find((c) => c.id === courseId);
  if (!course) return null;
  return (
    <div className="flex flex-col gap-4">
      {courses.length > 1 && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="submission-course" className="text-sm font-medium text-brown">Course</Label>
          <NativeSelect id="submission-course" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      <PracticeUploadForm key={course.id} courseId={course.id} lessonId={null} defaultTitle={`${course.title} practice`} />
    </div>
  );
}
