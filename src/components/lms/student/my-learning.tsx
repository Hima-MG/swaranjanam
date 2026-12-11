import { BookOpen } from "lucide-react";

import { FormAlert } from "@/components/forms/form-alert";
import { MaterialContent, materialHeading, MaterialTypeIcon } from "@/components/lms/material-content";
import type { SessionUser } from "@/lib/auth/session";
import { groupByModule, MATERIAL_TYPE_LABELS } from "@/lib/lms/materials";
import { getOwnLearning, type StudentBatchLearning } from "@/lib/lms/server/materials";

/**
 * "My Learning": published materials of the student's assigned batch(es).
 * The batch is resolved on the server from the student's ACTIVE membership
 * (lib/lms/server/materials.ts); nothing here filters on the client.
 */
export async function MyLearning({ user }: { user: SessionUser }) {
  let batches: StudentBatchLearning[];
  try {
    batches = await getOwnLearning(user);
  } catch (error) {
    console.error("[my-learning] failed to load:", (error as Error).name);
    return (
      <Shell>
        <FormAlert tone="error">Your learning materials could not be loaded right now. Please refresh the page to try again.</FormAlert>
      </Shell>
    );
  }

  if (batches.length === 0) {
    return (
      <Shell>
        <p className="rounded-2xl border border-dashed border-border bg-cream-deep/50 p-6 text-sm text-muted-foreground">
          Once the academy assigns you to a batch, its lessons, notes and recordings will appear here.
        </p>
      </Shell>
    );
  }

  return (
    <Shell>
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
                <h4 className="text-sm font-semibold tracking-wide text-maroon uppercase">{group.module}</h4>
                <ul className="flex flex-col gap-2">
                  {group.items.map((m) => (
                    <li key={m.id}>
                      <details className="group rounded-xl border border-border bg-ivory/60 px-4 py-3 open:bg-ivory">
                        <summary className="flex cursor-pointer list-none items-center gap-2 text-brown">
                          <MaterialTypeIcon type={m.type} className="size-4 shrink-0 text-maroon" />
                          <span className="min-w-0 flex-1 font-medium break-words">{materialHeading(m)}</span>
                          <span className="text-xs text-muted-foreground">{MATERIAL_TYPE_LABELS[m.type]}</span>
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

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section aria-labelledby="my-learning" className="flex flex-col gap-4">
      <h2 id="my-learning" className="type-h2 flex items-center gap-2">
        <BookOpen className="size-6 text-maroon" aria-hidden="true" />
        My Learning
      </h2>
      {children}
    </section>
  );
}
