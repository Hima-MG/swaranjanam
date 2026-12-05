import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { BatchFormDialog } from "@/components/lms/teacher/batch-controls";
import { TeacherPageHeader } from "@/components/lms/teacher/teacher-page-header";
import { Badge } from "@/components/ui/badge";
import { LoadingState } from "@/components/ui/loading-state";
import { requireRole } from "@/lib/auth/session";
import { formatDate } from "@/lib/format-date";
import { seatsLeftLabel } from "@/lib/lms/batch-availability";
import { ENROLMENT_TYPE_LABELS, learnerNamesLabel } from "@/lib/lms/registration";
import { listBatches, listCourseOptions, listTeachers } from "@/lib/lms/server/batches";
import { listAwaitingBatchAllocation } from "@/lib/lms/server/registrations";

export const metadata: Metadata = { title: "Batches · Teacher" };

async function Batches() {
  const teacher = await requireRole("teacher", "/teacher/batches");
  const [batches, courses, teachers, awaiting] = await Promise.all([
    listBatches(teacher),
    listCourseOptions(teacher),
    listTeachers(teacher),
    listAwaitingBatchAllocation(teacher),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-end gap-3">
        {courses.length === 0 && (
          <p className="text-sm text-muted-foreground">
            New batches need a published regular course. Create and publish one in Course management first.
          </p>
        )}
        <BatchFormDialog courses={courses} teachers={teachers} />
      </div>
      <section aria-labelledby="awaiting" className="flex flex-col gap-3 rounded-2xl border border-gold/40 bg-gold-soft/30 p-5">
        <h2 id="awaiting" className="font-heading text-lg font-semibold text-brown">
          Awaiting batch allocation ({awaiting.length})
        </h2>
        <p className="text-sm text-muted-foreground">
          Paid batch enrolments. Students do not choose a batch: open each one to see seats left in every batch and assign them.
        </p>
        {awaiting.length === 0 ? (
          <p className="text-sm text-brown">Nobody is waiting — every paid batch student has a batch.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {awaiting.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span className="flex flex-col">
                  <span className="font-medium text-brown">{learnerNamesLabel(r.details.learners.map((l) => l.fullName)) || r.details.fullName}</span>
                  <span className="text-xs text-muted-foreground">
                    {r.courseTitle} · {ENROLMENT_TYPE_LABELS[r.enrolmentType]}
                    {r.learnerCount > 1 ? ` (${r.learnerCount} seats)` : ""}
                    {r.paidAt ? ` · paid ${formatDate(r.paidAt)}` : ""}
                  </span>
                </span>
                <Link href={`/teacher/registrations/${r.id}`} className="font-medium text-maroon hover:underline">
                  Assign batch
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {batches.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border bg-cream-deep/50 p-8 text-sm text-muted-foreground">
          No batches yet. Create one, then add students who are enrolled in its course.
        </p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {batches.map((b) => (
            <li key={b.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5 shadow-soft">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/teacher/batches/${b.id}`} className="font-semibold text-brown hover:text-maroon hover:underline">
                  {b.name}
                </Link>
                <span className="flex flex-wrap gap-1.5">
                  {b.status === "archived" ? (
                    <Badge variant="secondary">Inactive</Badge>
                  ) : (
                    <>
                      <Badge variant="outline">
                        {b.occupied} / {b.capacity} seats
                      </Badge>
                      <Badge variant={b.seatsAvailable > 0 ? "gold" : "secondary"}>{seatsLeftLabel(b.seatsAvailable)}</Badge>
                    </>
                  )}
                </span>
              </div>
              <p className="text-sm text-muted-foreground">
                {b.courseTitle} · {b.teacherName}
              </p>
              <p className="text-sm text-brown">{b.schedule}</p>
              {!b.meetUrl && <p className="text-xs text-destructive">No Google Meet link yet — classes cannot be scheduled.</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function TeacherBatchesPage() {
  return (
    <>
      <TeacherPageHeader
        title="Manage batches"
        description="Groups of learners (capped by the course's batch capacity) with a shared schedule and Google Meet link. Attendance and billing stay individual."
      />
      <Suspense fallback={<LoadingState label="Loading batches…" />}>
        <Batches />
      </Suspense>
    </>
  );
}
