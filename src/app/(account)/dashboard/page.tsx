import { BookOpen, CalendarClock, ChevronRight, ClipboardList, Library, Mail, Megaphone, Mic, Package, Phone, PlayCircle, UserRound, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { LogoutButton } from "@/components/auth/logout-button";
import { CreditsMeter, nextPaymentText, PackageStatusBadge } from "@/components/lms/billing-display";
import { LmsThumbnail } from "@/components/lms/lms-thumbnail";
import { ProgressBar } from "@/components/lms/progress-bar";
import { PageHero } from "@/components/shared/page-hero";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/loading-state";
import { Section } from "@/components/ui/section";
import { getUserProfile } from "@/lib/auth/profile";
import { requireRole } from "@/lib/auth/session";
import { getStudentOverview } from "@/lib/lms/server/student";
import { listAnnouncementsForStudent } from "@/lib/lms/server/announcements";
import { getOwnBatches } from "@/lib/lms/server/batches";
import { getOwnClassBilling } from "@/lib/lms/server/class-billing";
import { formatMoney } from "@/lib/format";
import { getOwnBilling } from "@/lib/lms/server/billing";
import { listOwnClasses } from "@/lib/lms/server/classes";
import { listAllOwnSubmissions } from "@/lib/lms/server/feedback";
import { formatClassTime } from "@/lib/lms/classes";
import { MyLearning } from "@/components/lms/student/my-learning";
import { StudentSubmissionBadge } from "@/components/lms/student/submission-status";
import { TestimonialPanel } from "@/components/lms/student/testimonial-panel";
import { UpcomingClasses } from "@/components/lms/student/upcoming-classes";
import { VerifyEmailButton } from "@/components/lms/student/verify-email-button";
import { getOwnTestimonials } from "@/lib/lms/server/testimonials";
import { ENROLMENT_TYPE_LABELS, learnerNamesLabel, registrationStatusLabel } from "@/lib/lms/registration";
import { claimGuestRegistrations } from "@/lib/lms/server/guest-enrolment";
import { listOwnRegistrations } from "@/lib/lms/server/registrations";
import { formatDate } from "@/lib/format-date";
import { NotificationBell } from "@/components/lms/student/notification-bell";
import { listOwnNotifications } from "@/lib/notifications/service";

export const metadata: Metadata = { title: "My Dashboard" };

function SectionHeading({ id, icon: Icon, children, action }: { id: string; icon: typeof BookOpen; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id={id} className="type-h3 flex items-center gap-2">
        <span className="flex size-8 items-center justify-center rounded-lg bg-maroon-soft text-maroon">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        {children}
      </h2>
      {action}
    </div>
  );
}

async function StudentDashboard() {
  // Server-side guard: signed-out visitors go to /login, teachers to /teacher.
  const user = await requireRole("student", "/dashboard");
  // Paid guest registrations made with this (verified) email are linked to the account now.
  await claimGuestRegistrations(user);
  const [profile, overview, announcements, liveClasses, billing, ownTestimonials, batches, classBilling, registrations, notifications, submissions] = await Promise.all([
    getUserProfile(user.uid),
    getStudentOverview(user),
    listAnnouncementsForStudent(user),
    // Bound to the signed-in student's uid inside the data layer.
    listOwnClasses(user),
    getOwnBilling(user),
    // Own submissions only (bound to user.uid in the data layer).
    getOwnTestimonials(user),
    // Only batches the student is an ACTIVE member of (server-checked).
    getOwnBatches(user),
    getOwnClassBilling(user),
    // Own website registrations only (bound to user.uid in the data layer).
    listOwnRegistrations(user),
    // Own notifications only (bound to user.uid in the service).
    listOwnNotifications(user),
    // Own practice recordings only (bound to user.uid in the data layer).
    listAllOwnSubmissions(user),
  ]);
  const openRegistrations = registrations.filter((r) => r.status !== "cancelled");
  // In-app fee reminders (no email/WhatsApp provider is configured).
  const unpaidInvoices = classBilling.invoices.filter((i) => i.summary.balanceMinor > 0);
  const sessionsDue = classBilling.sessions.filter((s) => s.status === "due");
  const paused = classBilling.accounts.some((a) => a.suspended);
  const currentPackages = billing.packages.filter((p) => p.status !== "cancelled" && p.status !== "credits_used").slice(0, 2);
  const name = profile?.displayName ?? user.name ?? "Student";

  const nowMs = liveClasses.nowMs;
  const upcoming = [...liveClasses.classes, ...batches.flatMap((b) => b.upcoming)]
    .filter((c) => c.status === "scheduled" && Date.parse(c.endAt) >= nowMs)
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const nextClass = upcoming[0] ?? null;
  const needsCorrection = submissions.filter((s) => s.status === "needs_revision");
  const underReview = submissions.filter((s) => s.status === "pending_review");

  const firstCourse = overview.courses[0];
  const continueHref = overview.resume
    ? `/dashboard/courses/${overview.resume.courseId}/lessons/${overview.resume.lessonId}`
    : firstCourse?.nextLesson
      ? `/dashboard/courses/${firstCourse.course.id}/lessons/${firstCourse.nextLesson.id}`
      : "#my-courses";
  const shortcuts = [
    { href: continueHref, icon: PlayCircle, label: "Continue learning", hint: overview.resume?.lessonTitle ?? (firstCourse ? firstCourse.course.title : "Your courses") },
    {
      href: "/dashboard/submissions#new",
      icon: Mic,
      label: "Submit recording",
      hint: needsCorrection.length > 0 ? `${needsCorrection.length} need${needsCorrection.length === 1 ? "s" : ""} correction` : "Record or upload practice",
    },
    { href: "#my-learning", icon: Library, label: "Learning materials", hint: "Notes, audio & videos" },
    { href: "#classes", icon: CalendarClock, label: "My classes", hint: nextClass ? formatClassTime(nextClass.startAt, nextClass.endAt) : "Schedule & Meet links" },
  ];

  const details = [
    { icon: UserRound, label: "Name", value: name },
    { icon: Mail, label: "Email", value: profile?.email ?? user.email ?? "—" },
    { icon: Phone, label: "Phone", value: profile?.phone ?? "—" },
  ];

  return (
    <div className="flex flex-col gap-8">
      {/* Welcome + shortcuts */}
      <section aria-label="Overview" className="flex flex-col gap-5 rounded-3xl border border-gold/30 bg-gradient-to-br from-maroon to-maroon-deep p-6 text-cream shadow-soft sm:p-8">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="type-eyebrow text-gold">Namaskaram, {name.split(" ")[0]}</p>
            <h2 className="mt-1 font-heading text-2xl font-semibold sm:text-3xl">
              {overview.resume ? "Ready for today’s practice?" : "Welcome to your music journey"}
            </h2>
            <p className="mt-2 text-sm text-cream/80">
              {overview.courses.length} course{overview.courses.length === 1 ? "" : "s"}
              {nextClass ? ` · Next class ${formatClassTime(nextClass.startAt, nextClass.endAt)}` : ""}
              {underReview.length > 0 ? ` · ${underReview.length} recording${underReview.length === 1 ? "" : "s"} under review` : ""}
            </p>
          </div>
          <div className="rounded-full bg-cream text-brown">
            <NotificationBell initial={notifications} />
          </div>
        </div>
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {shortcuts.map((s) => (
            <li key={s.label}>
              <Link
                href={s.href}
                className="flex h-full flex-col gap-2 rounded-2xl bg-cream p-4 text-brown shadow-sm transition-all outline-none hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-3 focus-visible:ring-gold/60"
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-maroon-soft text-maroon">
                  <s.icon className="size-5" aria-hidden="true" />
                </span>
                <span className="font-semibold">{s.label}</span>
                <span className="line-clamp-2 text-xs text-muted-foreground">{s.hint}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {user.emailVerified === false && (
        <section aria-label="Verify your email" className="flex flex-col gap-2 rounded-2xl border border-gold/40 bg-gold-soft/40 p-5 text-sm text-brown">
          <p className="font-semibold">Please verify your email address</p>
          <p>Verifying it keeps your account secure and links any course you paid for before signing in.</p>
          <VerifyEmailButton />
        </section>
      )}

      {(paused || unpaidInvoices.length > 0 || sessionsDue.length > 0) && (
        <section
          aria-label="Fee reminder"
          className={
            paused
              ? "flex flex-col gap-2 rounded-2xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive"
              : "flex flex-col gap-2 rounded-2xl border border-gold/40 bg-gold-soft/40 p-5 text-sm text-brown"
          }
        >
          <p className="font-semibold">{paused ? "Access paused — fees overdue" : "Fee reminder"}</p>
          <ul className="list-disc pl-5">
            {unpaidInvoices.map((i) => (
              <li key={i.id}>
                {i.courseTitle}, {i.label}: {formatMoney(i.summary.balanceMinor)} — pay by {formatDate(i.deadlineAt)}
                {i.dueState === "overdue" ? " (overdue)" : ""}
              </li>
            ))}
            {sessionsDue.map((s) => (
              <li key={s.id}>
                Individual session {s.date} {s.startTime} IST: {formatMoney(s.amountMinor)} due
              </li>
            ))}
          </ul>
          <Link href="/dashboard/billing" className="self-start font-semibold underline">
            View and pay
          </Link>
        </section>
      )}

      {needsCorrection.length > 0 && (
        <section aria-label="Recordings to correct" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-maroon/30 bg-maroon-soft/60 p-5 text-sm text-maroon">
          <p>
            <span className="font-semibold">Your teacher asked for corrections</span> on {needsCorrection.length} recording
            {needsCorrection.length === 1 ? "" : "s"}. Read the feedback and resubmit.
          </p>
          <Button asChild size="sm">
            <Link href="/dashboard/submissions">View feedback</Link>
          </Button>
        </section>
      )}

      {/* Courses */}
      <section aria-labelledby="my-courses" className="flex scroll-mt-24 flex-col gap-4">
        <SectionHeading id="my-courses" icon={BookOpen}>
          My courses
        </SectionHeading>
        {overview.courses.length === 0 ? (
          <div className="flex flex-col items-start gap-4 rounded-2xl border border-dashed border-border bg-cream-deep/50 p-6">
            <BookOpen className="size-6 text-maroon" aria-hidden="true" />
            <p className="text-muted-foreground">
              {overview.unavailableCount > 0
                ? "Your courses are being updated by your teacher and will be back soon."
                : "You are not enrolled in any courses yet. Once your teacher enrols you, your lessons and practice material will appear here."}
            </p>
            <Button asChild variant="outline">
              <Link href="/#courses">Browse Courses</Link>
            </Button>
          </div>
        ) : (
          <ul className="grid gap-5 md:grid-cols-2">
            {overview.courses.map(({ course, progress, nextLesson }) => {
              const batch = batches.find((b) => b.courseId === course.id);
              const courseNext = batch?.upcoming[0] ?? null;
              const toCorrect = needsCorrection.filter((s) => s.courseId === course.id).length;
              const inReview = underReview.filter((s) => s.courseId === course.id).length;
              const lessonsLeft = progress.totalLessons - progress.completedLessons;
              return (
                <li key={course.id} className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-soft transition-shadow hover:shadow-md">
                  <div className="relative">
                    <LmsThumbnail title={course.title} url={course.thumbnailUrl} />
                    {progress.percent === 100 && (
                      <Badge variant="gold" className="absolute top-3 left-3">
                        Completed
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-4 p-5">
                    <div>
                      <h3 className="font-heading text-xl font-semibold text-brown">
                        <Link href={`/dashboard/courses/${course.id}`} className="hover:text-maroon">
                          {course.title}
                        </Link>
                      </h3>
                      {course.titleMl && (
                        <p lang="ml" className="text-sm text-brown-muted">
                          {course.titleMl}
                        </p>
                      )}
                    </div>
                    <dl className="grid gap-2 text-sm">
                      {batch && (
                        <>
                          <div className="flex items-center gap-2">
                            <UserRound className="size-4 shrink-0 text-gold" aria-hidden="true" />
                            <dt className="sr-only">Teacher</dt>
                            <dd className="text-brown">{batch.teacherName}</dd>
                          </div>
                          <div className="flex items-center gap-2">
                            <Users className="size-4 shrink-0 text-gold" aria-hidden="true" />
                            <dt className="sr-only">Batch</dt>
                            <dd className="text-brown">
                              {batch.name}
                              {batch.schedule ? <span className="text-muted-foreground"> · {batch.schedule}</span> : null}
                            </dd>
                          </div>
                        </>
                      )}
                      <div className="flex items-center gap-2">
                        <CalendarClock className="size-4 shrink-0 text-gold" aria-hidden="true" />
                        <dt className="sr-only">Next class</dt>
                        <dd className={courseNext ? "text-brown" : "text-muted-foreground"}>
                          {courseNext ? `Next class: ${formatClassTime(courseNext.startAt, courseNext.endAt)}` : batch?.blockedReason ?? "No class scheduled yet"}
                        </dd>
                      </div>
                    </dl>
                    <div className="flex flex-col gap-2">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>
                          {progress.completedLessons} of {progress.totalLessons} lessons
                        </span>
                        <span className="font-semibold text-brown">{progress.percent}%</span>
                      </div>
                      <ProgressBar percent={progress.percent} label={`${course.title} progress`} />
                    </div>
                    {(lessonsLeft > 0 || toCorrect > 0 || inReview > 0) && (
                      <ul className="flex flex-wrap gap-2" aria-label="Pending activities">
                        {toCorrect > 0 && (
                          <li>
                            <Badge variant="maroon">{toCorrect} to correct</Badge>
                          </li>
                        )}
                        {inReview > 0 && (
                          <li>
                            <Badge variant="outline">{inReview} under review</Badge>
                          </li>
                        )}
                        {lessonsLeft > 0 && (
                          <li>
                            <Badge variant="outline">
                              {lessonsLeft} lesson{lessonsLeft === 1 ? "" : "s"} to go
                            </Badge>
                          </li>
                        )}
                      </ul>
                    )}
                    <div className="mt-auto flex flex-wrap gap-2 pt-1">
                      {nextLesson && (
                        <Button asChild size="sm">
                          <Link href={`/dashboard/courses/${course.id}/lessons/${nextLesson.id}`}>
                            <PlayCircle data-icon="inline-start" />
                            {progress.completedLessons === 0 ? "Start" : progress.percent === 100 ? "Review" : "Continue"}
                          </Link>
                        </Button>
                      )}
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/dashboard/courses/${course.id}`}>Lessons & materials</Link>
                      </Button>
                      <Button asChild size="sm" variant="ghost">
                        <Link href={`/dashboard/submissions?course=${course.id}#new`}>
                          <Mic data-icon="inline-start" />
                          Submit recording
                        </Link>
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {overview.courses.length > 0 && overview.unavailableCount > 0 && (
          <p className="text-sm text-muted-foreground">
            {overview.unavailableCount === 1 ? "One of your courses is" : `${overview.unavailableCount} of your courses are`} temporarily
            unavailable while your teacher updates them.
          </p>
        )}
      </section>

      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        <div className="flex min-w-0 flex-col gap-8">
          {/* Classes */}
          <section aria-labelledby="classes" className="flex scroll-mt-24 flex-col gap-4">
            <SectionHeading id="classes" icon={CalendarClock}>
              My classes
            </SectionHeading>
            {batches.map((b) => (
              <div key={b.id} className="flex flex-col gap-3 rounded-2xl border border-gold/40 bg-gold-soft/30 p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="type-eyebrow text-gold">My batch</p>
                    <h3 className="font-heading text-xl font-semibold text-brown">{b.name}</h3>
                    <p className="text-sm text-muted-foreground">
                      {b.courseTitle} · with {b.teacherName}
                    </p>
                    <p className="text-sm text-brown">{b.schedule}</p>
                  </div>
                  {b.meetUrl && (
                    <Button asChild variant="outline" size="sm">
                      <a href={b.meetUrl} target="_blank" rel="noopener noreferrer">
                        Batch Google Meet link
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    </Button>
                  )}
                </div>
                {b.upcoming.length > 0 ? (
                  <UpcomingClasses classes={b.upcoming} serverNow={b.nowMs} />
                ) : (
                  <p className="text-sm text-muted-foreground">{b.blockedReason ?? "No upcoming batch classes scheduled yet."}</p>
                )}
              </div>
            ))}
            {(liveClasses.classes.length > 0 || batches.length === 0) && (
              <div className="flex flex-col gap-3">
                {batches.length > 0 && <h3 className="text-sm font-semibold tracking-wide text-maroon uppercase">Individual classes</h3>}
                <UpcomingClasses classes={liveClasses.classes} serverNow={liveClasses.nowMs} />
              </div>
            )}
          </section>

          <Suspense fallback={<LoadingState label="Loading your learning materials…" />}>
            <MyLearning user={user} />
          </Suspense>

          {openRegistrations.length > 0 && (
            <section aria-labelledby="my-enrolments" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-6 shadow-soft">
              <SectionHeading id="my-enrolments" icon={ClipboardList}>
                My enrolments
              </SectionHeading>
              <ul className="flex flex-col divide-y divide-border">
                {openRegistrations.map((r) => {
                  const batch = r.batchId ? batches.find((b) => b.id === r.batchId) : undefined;
                  return (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-semibold text-brown">
                          {r.courseTitle} · {r.kind === "special" ? "Special Programme" : ENROLMENT_TYPE_LABELS[r.enrolmentType]}
                          {r.learnerCount > 1 ? ` · ${learnerNamesLabel(r.details.learners.map((l) => l.fullName))}` : ""}
                        </p>
                        <p className="text-muted-foreground">
                          {r.kind === "special"
                            ? `Programme fee ${formatMoney(r.initialAmountMinor)} (full payment) · ${r.status === "paid" ? "Paid" : "Not paid yet"}`
                            : `Regular Academy Course · agreed rate ${formatMoney(r.rateMinor)} per ${r.mode === "batch" ? "class" : "session"}`}
                        </p>
                        <p className={r.status === "pending_payment" ? "text-destructive" : "text-muted-foreground"}>{registrationStatusLabel(r.status, r.mode, r.kind)}</p>
                        {batch && (
                          <p className="text-brown">
                            {batch.name}: {batch.schedule}
                          </p>
                        )}
                        {r.status === "scheduled" && r.confirmedSchedule && <p className="text-brown">Schedule: {r.confirmedSchedule}</p>}
                      </div>
                      <Button asChild size="sm" variant={r.status === "pending_payment" ? "default" : "outline"}>
                        <Link href={`/dashboard/enrol/${r.courseSlug}${r.studentId !== user.uid ? `?learner=${r.studentId}` : ""}`}>{r.status === "pending_payment" ? "Review and pay" : "Details"}</Link>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section aria-labelledby="share-experience" className="flex flex-col gap-3">
            <div>
              <h2 id="share-experience" className="type-h3">
                Share your experience
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Tell other learners what studying at Swaraanjanam is like. With your permission, the academy may publish it on the website.
              </p>
            </div>
            <TestimonialPanel accountName={profile?.displayName ?? user.name} courses={ownTestimonials.courses} testimonials={ownTestimonials.testimonials} />
          </section>
        </div>

        <div className="flex flex-col gap-6 self-start">
          <section aria-labelledby="announcements" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-6 shadow-soft">
            <SectionHeading id="announcements" icon={Megaphone}>
              Announcements
            </SectionHeading>
            {announcements.length === 0 ? (
              <p className="text-sm text-muted-foreground">No announcements right now. News from the academy will appear here.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {announcements.map((a) => (
                  <li key={a.id} className="rounded-xl border border-gold/40 bg-gold-soft/40 p-4">
                    <p className="font-semibold text-brown">{a.title}</p>
                    {a.titleMl && (
                      <p lang="ml" className="text-sm text-brown-muted">
                        {a.titleMl}
                      </p>
                    )}
                    <p className="mt-2 text-sm whitespace-pre-line text-brown">{a.body}</p>
                    {a.bodyMl && (
                      <p lang="ml" className="mt-2 text-sm whitespace-pre-line text-brown">
                        {a.bodyMl}
                      </p>
                    )}
                    <p className="mt-2 text-xs text-muted-foreground">{formatDate(a.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="recent-activity" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-6 shadow-soft">
            <SectionHeading id="recent-activity" icon={Mic}>
              Recent recordings
            </SectionHeading>
            {submissions.length === 0 ? (
              <p className="text-sm text-muted-foreground">Your submitted recordings and teacher feedback will show here.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {submissions.slice(0, 5).map((s) => (
                  <li key={s.id}>
                    <Link href="/dashboard/submissions" className="flex items-center gap-3 py-3 text-sm hover:text-maroon">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-brown">{s.title}</span>
                        <span className="text-xs text-muted-foreground">Submitted {formatDate(s.lastSubmittedAt)}</span>
                      </span>
                      <StudentSubmissionBadge status={s.status} />
                      <ChevronRight className="size-4 shrink-0 text-brown-muted" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Button asChild size="sm" className="self-start">
              <Link href="/dashboard/submissions#new">
                <Mic data-icon="inline-start" />
                Submit your recording
              </Link>
            </Button>
          </section>

          <section aria-labelledby="my-packages" className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-soft">
            <SectionHeading id="my-packages" icon={Package}>
              My packages
            </SectionHeading>
            {currentPackages.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {billing.packages.length === 0 ? "No class package yet. Your teacher will set one up when you enrol." : "No current package. Your next package is due before your next class."}
              </p>
            ) : (
              <ul className="flex flex-col gap-4">
                {currentPackages.map((p) => {
                  const next = nextPaymentText(p.next, p.currency);
                  return (
                    <li key={p.id} className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-brown">{p.title}</span>
                        <PackageStatusBadge status={p.status} />
                      </div>
                      <CreditsMeter used={p.summary.creditsUsed} total={p.summary.creditsTotal} label={`${p.title} classes used`} />
                      {next && <p className="text-xs text-muted-foreground">{next}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
            <Button asChild variant="outline" size="sm" className="self-start">
              <Link href="/dashboard/billing">Packages, payments & receipts</Link>
            </Button>
          </section>

          <aside className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-6 shadow-soft">
            <h2 className="type-h3">My profile</h2>
            <ul className="flex flex-col gap-4 text-sm">
              {details.map(({ icon: Icon, label, value }) => (
                <li key={label} className="flex items-center gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-maroon-soft text-maroon">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-xs text-muted-foreground">{label}</span>
                    <span className="font-medium break-all text-brown">{value}</span>
                  </span>
                </li>
              ))}
            </ul>
            <LogoutButton variant="outline" className="self-start" />
          </aside>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <>
      <PageHero eyebrow="Student dashboard" title="Your music journey" description="Your courses, classes, practice and progress — all in one place." />
      <Section spacing="sm">
        <Suspense fallback={<LoadingState label="Loading your dashboard…" />}>
          <StudentDashboard />
        </Suspense>
      </Section>
    </>
  );
}
