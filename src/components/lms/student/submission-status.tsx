import { CheckCircle2, Circle, Clock, RotateCcw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format-date";
import type { SubmissionRecord, SubmissionStatus } from "@/lib/lms/types";
import { cn } from "@/lib/utils";

// Student-facing wording for the existing submission statuses (the teacher
// workflow and stored values are unchanged).
export const STUDENT_SUBMISSION_LABELS: Record<SubmissionStatus, string> = {
  pending_review: "Under review",
  reviewed: "Approved",
  needs_revision: "Needs correction",
};

export function StudentSubmissionBadge({ status }: { status: SubmissionStatus }) {
  const variant = status === "reviewed" ? "gold" : status === "needs_revision" ? "maroon" : "outline";
  const Icon = status === "reviewed" ? CheckCircle2 : status === "needs_revision" ? RotateCcw : Clock;
  return (
    <Badge variant={variant}>
      <Icon aria-hidden="true" />
      {STUDENT_SUBMISSION_LABELS[status]}
    </Badge>
  );
}

/** Submitted → Under review → Approved / Needs correction. */
export function SubmissionTracker({ submission }: { submission: SubmissionRecord }) {
  const { status } = submission;
  const steps = [
    { label: "Submitted", detail: formatDate(submission.lastSubmittedAt), done: true },
    { label: "Under review", detail: status === "pending_review" ? "With your teacher" : "Done", done: status !== "pending_review" },
    {
      label: status === "needs_revision" ? "Needs correction" : "Approved",
      detail: submission.reviewedAt && status !== "pending_review" ? formatDate(submission.reviewedAt) : "",
      done: status !== "pending_review",
      warn: status === "needs_revision",
    },
  ];
  return (
    <ol className="grid grid-cols-3 gap-2" aria-label="Submission progress">
      {steps.map((s, i) => (
        <li key={s.label} className="flex flex-col items-center gap-1 text-center">
          <span
            className={cn(
              "flex size-7 items-center justify-center rounded-full border",
              s.done ? (s.warn ? "border-maroon bg-maroon text-cream" : "border-gold bg-gold text-cream") : "border-border bg-ivory text-brown-muted",
            )}
          >
            {s.done ? s.warn ? <RotateCcw className="size-3.5" aria-hidden="true" /> : <CheckCircle2 className="size-3.5" aria-hidden="true" /> : <Circle className="size-3" aria-hidden="true" />}
          </span>
          <span className={cn("text-xs font-semibold", s.done ? "text-brown" : "text-muted-foreground")}>
            {s.label}
            <span className="sr-only">{s.done ? " (done)" : i === 1 ? " (current)" : " (pending)"}</span>
          </span>
          {s.detail && <span className="text-[11px] text-muted-foreground">{s.detail}</span>}
        </li>
      ))}
    </ol>
  );
}
