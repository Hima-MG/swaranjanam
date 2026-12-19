import { BookOpen } from "lucide-react";

import { FormAlert } from "@/components/forms/form-alert";
import { Badge } from "@/components/ui/badge";
import { MaterialContent, materialHeading, MaterialTypeIcon } from "@/components/lms/material-content";
import type { SessionUser } from "@/lib/auth/session";
import { groupByModule, MATERIAL_TYPE_LABELS } from "@/lib/lms/materials";
import { getOwnLearning, type StudentBatchLearning } from "@/lib/lms/server/materials";

/**
 * "My Learning": published materials of the student's assigned batch(es).
 * The batch is resolved on the server from the student's ACTIVE membership
 * (lib/lms/server/materials.ts); nothing here filters on the client.
 */
export async function MyLearning({ user, courseId }: { user: SessionUser; courseId?: string }) {
  let batches: StudentBatchLearning[];
  try {
    // On a course page only that course's batch is shown.
    batches = (await getOwnLearning(user)).filter((b) => !courseId || b.courseId === courseId);
  } catch (error) {
    console.error("[my-learning] failed to load:", (error as Error).name);
    return (
      <Shell courseId={courseId}>
        <FormAlert tone="error">Your learning materials could not be loaded right now. Please refresh the page to try again.</FormAlert>
      </Shell>
    );
  }

  if (batches.length === 0) {
    return (
      <Shell courseId={courseId}>
        <p className="rounded-2xl border border-dashed border-border bg-cream-deep/50 p-6 text-sm text-muted-foreground">
          {courseId
            ? "Once the academy assigns you to a batch for this course, its notes, audio and videos will appear here."
            : "Once the academy assigns you to a batch, its lessons, notes and recordings will appear here."}
        </p>
      </Shell>
    );
  }

  return (
    <Shell courseId={courseId}>
      {batches.map((b) => (
        <div key={b.batchId} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-soft">
          <div>
            <p className="type-eyebrow text-gold">Batch</p>
            <h3 className="type-h3">{b.batchName}</h3>
            <p className="text-sm text-muted-foreground">
              {b.courseTitle} · with {b.teacherName}
            </p>
          </div>
          {b.blockedReason ? (
            <FormAlert tone="error">{b.blockedReason}</FormAlert>
          ) : b.materials.length === 0 ? (
            <p className="text-sm text-muted-foreground">Your teacher has not shared any materials for this batch yet.</p>
          ) : (
            groupByModule(b.materials).map((group) => (
              <div key={group.module} className="flex flex-col gap-2">
                <h4 className="flex items-center justify-between text-sm font-semibold tracking-wide text-maroon uppercase">
                  {group.module}
                  <span className="text-xs font-normal tracking-normal text-muted-foreground normal-case">
                    {group.items.length} item{group.items.length === 1 ? "" : "s"}
                  </span>
                </h4>
                <ul className="flex flex-col gap-2">
                  {group.items.map((m) => (
                    <li key={m.id}>
                      <details className="group rounded-xl border border-border bg-ivory/60 px-4 py-3 transition-colors open:bg-ivory hover:border-gold/60">
                        <summary className="flex cursor-pointer list-none items-center gap-3 text-brown">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-maroon-soft">
                            <MaterialTypeIcon type={m.type} className="size-4 text-maroon" />
                          </span>
                          <span className="min-w-0 flex-1 font-medium break-words">{materialHeading(m)}</span>
                          <Badge variant="outline" className="hidden sm:inline-flex">{MATERIAL_TYPE_LABELS[m.type]}</Badge>
                          <span className="text-xs font-semibold text-maroon group-open:hidden">Open</span>
                          <span className="hidden text-xs font-semibold text-maroon group-open:inline">Close</span>
                        </summary>
                        <div className="mt-3">
                          <MaterialContent material={m} />
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </div>
      ))}
    </Shell>
  );
}

function Shell({ children, courseId }: { children: React.ReactNode; courseId?: string }) {
  return (
    <section aria-labelledby="my-learning" className="flex scroll-mt-24 flex-col gap-4">
      <h2 id="my-learning" className="type-h3 flex items-center gap-2">
        <span className="flex size-8 items-center justify-center rounded-lg bg-maroon-soft text-maroon">
          <BookOpen className="size-4" aria-hidden="true" />
        </span>
        {courseId ? "Batch learning materials" : "Learning materials"}
      </h2>
      {children}
    </section>
  );
}
