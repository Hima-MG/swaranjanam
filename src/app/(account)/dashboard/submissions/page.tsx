import { ArrowLeft, Mic } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { CourseSubmissionForm, SubmissionCard } from "@/components/lms/student/practice-panel";
import { Button } from "@/components/ui/button";
import { Container } from "@/components/ui/container";
import { LoadingState } from "@/components/ui/loading-state";
import { listAllOwnSubmissions } from "@/lib/lms/server/feedback";
import { getStudentOverview } from "@/lib/lms/server/student";
import { requireEnrolledStudent } from "@/lib/lms/server/student-access";

export const metadata: Metadata = { title: "My recordings" };

type SearchParams = PageProps<"/dashboard/submissions">["searchParams"];

async function Submissions({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireEnrolledStudent("/dashboard/submissions");
  const { course: courseParam } = await searchParams;
  // Both bound to user.uid on the server: enrolled, published courses and own submissions only.
  const [overview, submissions] = await Promise.all([getStudentOverview(user), listAllOwnSubmissions(user)]);
  const courses = overview.courses.map(({ course }) => ({ id: course.id, title: course.title }));
  const titles = new Map(courses.map((c) => [c.id, c.title]));
  const needsCorrection = submissions.filter((s) => s.status === "needs_revision");
  const others = submissions.filter((s) => s.status !== "needs_revision");

  return (
    <div className="flex flex-col gap-8">
      <Link href="/dashboard" className="inline-flex items-center gap-1.5 self-start text-sm text-muted-foreground hover:text-maroon">
        <ArrowLeft className="size-4" aria-hidden="true" />
        My dashboard
      </Link>
      <header className="flex flex-col gap-2">
        <p className="type-eyebrow text-gold">Practice</p>
        <h1 className="type-h2">My recordings</h1>
        <p className="text-muted-foreground">Send your practice to your teacher, follow its review and read their feedback.</p>
      </header>

      <section id="new" aria-labelledby="submit-heading" className="flex scroll-mt-24 flex-col gap-4 rounded-2xl border border-gold/40 bg-gold-soft/30 p-6 shadow-soft">
        <h2 id="submit-heading" className="type-h3 flex items-center gap-2">
          <Mic className="size-5 text-maroon" aria-hidden="true" />
          Submit your recording
        </h2>
        {courses.length === 0 ? (
          <p className="text-sm text-muted-foreground">You can submit recordings once you are enrolled in a course.</p>
        ) : (
          <CourseSubmissionForm courses={courses} initialCourseId={typeof courseParam === "string" ? courseParam : undefined} />
        )}
        <p className="text-xs text-muted-foreground">Tip: to submit practice for a particular lesson, use “Submit your recording” on that lesson’s page.</p>
      </section>

      {needsCorrection.length > 0 && (
        <section aria-labelledby="needs-correction" className="flex flex-col gap-4">
          <h2 id="needs-correction" className="type-h3 text-maroon">Needs correction ({needsCorrection.length})</h2>
          <ul className="flex flex-col gap-4">
            {needsCorrection.map((s) => (
              <SubmissionCard key={s.id} submission={s} context={titles.get(s.courseId)} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="all-recordings" className="flex flex-col gap-4">
        <h2 id="all-recordings" className="type-h3">{needsCorrection.length > 0 ? "Other recordings" : "Your recordings"}</h2>
        {others.length === 0 ? (
          <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-border bg-cream-deep/50 p-6 text-sm text-muted-foreground">
            <p>{submissions.length === 0 ? "You have not submitted any recordings yet. Your first one will appear here with its review status." : "Nothing else here."}</p>
            {submissions.length === 0 && courses.length > 0 && (
              <Button asChild size="sm" variant="outline">
                <a href="#new">Record your first practice</a>
              </Button>
            )}
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {others.map((s) => (
              <SubmissionCard key={s.id} submission={s} context={titles.get(s.courseId)} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function SubmissionsPage({ searchParams }: PageProps<"/dashboard/submissions">) {
  return (
    <Container size="md" className="py-10 sm:py-14">
      <Suspense fallback={<LoadingState label="Loading your recordings…" />}>
        <Submissions searchParams={searchParams} />
      </Suspense>
    </Container>
  );
}
