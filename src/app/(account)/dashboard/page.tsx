import {
  Bell,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  Hourglass,
  Library,
  Megaphone,
  Mic,
  PlayCircle,
  RotateCcw,
  UserRound,
  Users,
  Video,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { LogoutButton } from "@/components/auth/logout-button";
import { CreditsMeter, nextPaymentText, PackageStatusBadge } from "@/components/lms/billing-display";
import { LmsThumbnail } from "@/components/lms/lms-thumbnail";
import { MaterialContent, materialHeading, MaterialTypeIcon } from "@/components/lms/material-content";
import { ProgressBar } from "@/components/lms/progress-bar";
import { NotificationBell } from "@/components/lms/student/notification-bell";
import { StudentSubmissionBadge } from "@/components/lms/student/submission-status";
import { TestimonialPanel } from "@/components/lms/student/testimonial-panel";
import { UpcomingClasses } from "@/components/lms/student/upcoming-classes";
import { VerifyEmailButton } from "@/components/lms/student/verify-email-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/loading-state";
import { Section } from "@/components/ui/section";
import { getUserProfile } from "@/lib/auth/profile";
import { requireRole } from "@/lib/auth/session";
import { formatMoney } from "@/lib/format";
import { formatDate } from "@/lib/format-date";
import { formatClassTime, formatIstClock } from "@/lib/lms/classes";
import { MATERIAL_TYPE_LABELS } from "@/lib/lms/materials";
import { ENROLMENT_TYPE_LABELS, learnerNamesLabel, registrationStatusLabel } from "@/lib/lms/registration";
import { listAnnouncementsForStudent } from "@/lib/lms/server/announcements";
import { getOwnBatches } from "@/lib/lms/server/batches";
import { getOwnBilling } from "@/lib/lms/server/billing";
import { getOwnClassBilling } from "@/lib/lms/server/class-billing";
import { listOwnClasses } from "@/lib/lms/server/classes";
import { listAllOwnSubmissions } from "@/lib/lms/server/feedback";
import { claimGuestRegistrations } from "@/lib/lms/server/guest-enrolment";
import { getOwnLearning } from "@/lib/lms/server/materials";
import { listOwnRegistrations } from "@/lib/lms/server/registrations";
import { getStudentOverview } from "@/lib/lms/server/student";
import { getOwnTestimonials } from "@/lib/lms/server/testimonials";
import { listOwnNotifications } from "@/lib/notifications/service";

export const metadata: Metadata = { title: "My Dashboard" };

const IST = "Asia/Kolkata";
const istPart = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString("en-IN", { timeZone: IST, ...options });

function SectionHeading({ id, icon: Icon, children, action }: { id: string; icon: typeof BookOpen; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id={id} className="type-h3 flex items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-maroon-soft text-maroon">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        {children}
      </h2>
      {action}
    </div>
  );
}

function ViewAll({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-0.5 text-sm font-semibold text-maroon hover:underline">
      {children}
      <ChevronRight className="size-4" aria-hidden="true" />
    </Link>
  );
}

async function StudentDashboard() {
  // Server-side guard: signed-out visitors go to /login, teachers to /teacher.
  const user = await requireRole("student", "/dashboard");
  // Paid guest registrations made with this (verified) email are linked to the account now.
  await claimGuestRegistrations(user);
  // Every read below is bound to the signed-in student's uid in the data layer.
  const [profile, overview, announcements, liveClasses, billing, ownTestimonials, batches, classBilling, registrations, notifications, submissions, learning] =
    await Promise.all([
      getUserProfile(user.uid),
      getStudentOverview(user),
      listAnnouncementsForStudent(user),
      listOwnClasses(user),
      getOwnBilling(user),
      getOwnTestimonials(user),
      // Only batches the student is an ACTIVE member of (server-checked).
      getOwnBatches(user),
      getOwnClassBilling(user),
      listOwnRegistrations(user),
      listOwnNotifications(user),
      listAllOwnSubmissions(user),
      // Published materials of the student's active batches; a failure only hides that section.
      getOwnLearning(user).catch((error: Error) => {
        console.error("[dashboard] learning materials failed to load:", error.name);
        return null;
      }),
    ]);

  const name = (profile?.displayName ?? user.name ?? "").trim() || "Student";
  const firstName = name.split(" ")[0];

  // Fees
  const unpaidInvoices = classBilling.invoices.filter((i) => i.summary.balanceMinor > 0);
  const sessionsDue = classBilling.sessions.filter((s) => s.status === "due");
  const paused = classBilling.accounts.some((a) => a.suspended);
  const currentPackages = billing.packages.filter((p) => p.status !== "cancelled" && p.status !== "credits_used").slice(0, 2);

  // Enrolments: waiting ones (unpaid, or paid but no batch/schedule yet) are never shown as active learning.
  const openRegistrations = registrations.filter((r) => r.status !== "cancelled");
  const waitingRegistrations = openRegistrations.filter((r) => r.status === "pending_payment" || (r.status === "paid" && r.kind !== "special"));
  const confirmedRegistrations = openRegistrations.filter((r) => !waitingRegistrations.includes(r));

  // Classes
  const nowMs = liveClasses.nowMs;
  const upcoming = [...liveClasses.classes, ...batches.flatMap((b) => b.upcoming)]
    .filter((c) => c.status === "scheduled" && Date.parse(c.endAt) >= nowMs)
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const nextClass = upcoming[0] ?? null;
  const nextIsLive = nextClass ? Date.parse(nextClass.startAt) <= nowMs : false;

  // Recordings
  const byStatus = {
    needs_revision: submissions.filter((s) => s.status === "needs_revision"),
    pending_review: submissions.filter((s) => s.status === "pending_review"),
    reviewed: submissions.filter((s) => s.status === "reviewed"),
  };
  const recentSubmissions = [...byStatus.needs_revision, ...submissions.filter((s) => s.status !== "needs_revision")].slice(0, 3);

  // Materials: newest first across the student's batches.
  const recentMaterials = (learning ?? [])
    .flatMap((b) => b.materials.map((m) => ({ m, batch: b })))
    .sort((a, b) => (b.m.publishedAt ?? b.m.createdAt ?? "").localeCompare(a.m.publishedAt ?? a.m.createdAt ?? ""))
    .slice(0, 4);
  const blockedLearning = (learning ?? []).filter((b) => b.blockedReason);

  // Hero
  const firstCourse = overview.courses[0];
  const continueHref = overview.resume
    ? `/dashboard/courses/${overview.resume.courseId}/lessons/${overview.resume.lessonId}`
    : firstCourse?.nextLesson
      ? `/dashboard/courses/${firstCourse.course.id}/lessons/${firstCourse.nextLesson.id}`
      : "#my-learning";
  const shortcuts = [
    { href: continueHref, icon: PlayCircle, label: "Continue Learning", hint: overview.resume?.lessonTitle ?? firstCourse?.course.title ?? "Your courses" },
    { href: "/dashboard/submissions#new", icon: Mic, label: "Submit Recording", hint: "Record or upload practice" },
    { href: "#materials", icon: Library, label: "Learning Materials", hint: "Notes, audio & videos" },
    { href: "#next-class", icon: CalendarClock, label: "My Classes", hint: nextClass ? `Next: ${istPart(nextClass.startAt, { weekday: "short", day: "numeric", month: "short" })}` : "Schedule & Meet links" },
  ];
  const indicators = [
    byStatus.needs_revision.length > 0 && {
      href: "#recordings",
      icon: RotateCcw,
      text: `${byStatus.needs_revision.length} recording${byStatus.needs_revision.length === 1 ? "" : "s"} need${byStatus.needs_revision.length === 1 ? "s" : ""} correction`,
      urgent: true,
    },
    nextClass && { href: "#next-class", icon: CalendarClock, text: nextIsLive ? "Class in progress" : `Next class ${istPart(nextClass.startAt, { weekday: "short" })} ${formatIstClock(new Date(nextClass.startAt))}`, urgent: nextIsLive },
    announcements.length > 0 && { href: "#announcements", icon: Megaphone, text: `${announcements.length} announcement${announcements.length === 1 ? "" : "s"}`, urgent: false },
  ].filter((x): x is { href: string; icon: typeof Bell; text: string; urgent: boolean } => Boolean(x));

  return (
    <div className="flex min-w-0 flex-col gap-10">
      {/* 1. Personalised welcome + quick actions */}
      <section aria-labelledby="welcome" className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-maroon via-maroon to-maroon-deep p-5 text-cream shadow-soft sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -top-20 -right-16 size-64 rounded-full border-[28px] border-gold/10" />
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="welcome" className="font-heading text-3xl text-cream leading-tight font-semibold break-words sm:text-4xl">
              Namaskaram, <span className="text-gold">{firstName}</span>!
            </h2>
            <p className="mt-2 text-cream/85">Your musical journey continues. Here&apos;s your learning space.</p>
          </div>
          <div className="shrink-0 rounded-full bg-cream text-brown shadow-sm">
            <NotificationBell initial={notifications} />
          </div>
        </div>
        {indicators.length > 0 && (
          <ul className="relative mt-4 flex flex-wrap gap-2" aria-label="Things that need your attention">
            {indicators.map((i) => (
              <li key={i.text}>
                <a
                  href={i.href}
                  className={
                    i.urgent
                      ? "inline-flex items-center gap-1.5 rounded-full bg-gold px-3 py-1 text-xs font-semibold text-maroon-deep hover:bg-gold/90"
                      : "inline-flex items-center gap-1.5 rounded-full bg-cream/15 px-3 py-1 text-xs font-medium text-cream hover:bg-cream/25"
                  }
                >
                  <i.icon className="size-3.5" aria-hidden="true" />
                  {i.text}
                </a>
              </li>
            ))}
          </ul>
        )}
        <ul className="relative mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {shortcuts.map((s) => (
            <li key={s.label}>
              <Link
                href={s.href}
                className="group flex h-full min-h-28 flex-col gap-2 rounded-2xl bg-cream p-4 text-brown shadow-sm transition-all outline-none hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-3 focus-visible:ring-gold/60 active:translate-y-0"
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-maroon-soft text-maroon transition-colors group-hover:bg-maroon group-hover:text-cream">
                  <s.icon className="size-5" aria-hidden="true" />
                </span>
                <span className="font-semibold leading-tight">{s.label}</span>
                <span className="line-clamp-1 text-xs text-muted-foreground">{s.hint}</span>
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
              ? "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
              : "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-gold-soft/40 p-4 text-sm text-brown"
          }
        >
          <p>
            <span className="font-semibold">{paused ? "Access paused — fees overdue." : "Fee reminder."}</span>{" "}
            {unpaidInvoices.length + sessionsDue.length} payment{unpaidInvoices.length + sessionsDue.length === 1 ? "" : "s"} due.
          </p>
          <a href="#enrolments" className="font-semibold underline">
            See details
          </a>
        </section>
      )}

      {/* 2. My Learning: active courses only */}
      <section aria-labelledby="my-learning" className="flex scroll-mt-24 flex-col gap-4">
        <SectionHeading id="my-learning" icon={BookOpen}>
          My Learning
        </SectionHeading>
        {overview.courses.length === 0 ? (
          <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-border bg-cream-deep/50 p-5 text-sm text-muted-foreground">
            <p>
              {overview.unavailableCount > 0
                ? "Your courses are being updated by your teacher and will be back soon."
                : waitingRegistrations.length > 0
                  ? "Your course will appear here as soon as the academy assigns your batch or confirms your schedule."
                  : "You are not enrolled in a course yet. Once you are, your lessons and practice will appear here."}
            </p>
            {waitingRegistrations.length === 0 && overview.unavailableCount === 0 && (
              <Button asChild variant="outline" size="sm">
                <Link href="/#courses">Browse courses</Link>
              </Button>
            )}
          </div>
        ) : (
          <ul className="grid gap-5 md:grid-cols-2">
            {overview.courses.map(({ course, progress, nextLesson }) => {
              const batch = batches.find((b) => b.courseId === course.id);
              const toCorrect = byStatus.needs_revision.filter((s) => s.courseId === course.id).length;
              const inReview = byStatus.pending_review.filter((s) => s.courseId === course.id).length;
              return (
                <li key={course.id} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-soft transition-shadow hover:shadow-md">
                  <div className="relative">
                    <LmsThumbnail title={course.title} url={course.thumbnailUrl} />
                    {progress.percent === 100 && (
                      <Badge variant="gold" className="absolute top-3 left-3">
                        <CheckCircle2 aria-hidden="true" />
                        Completed
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-4 p-5">
                    <div className="min-w-0">
                      <h3 className="font-heading text-xl font-semibold break-words text-brown">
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
                          <div className="flex items-start gap-2">
                            <dt>
                              <UserRound className="mt-0.5 size-4 text-gold" aria-label="Teacher" />
                            </dt>
                            <dd className="text-brown">{batch.teacherName}</dd>
                          </div>
                          <div className="flex items-start gap-2">
                            <dt>
                              <Users className="mt-0.5 size-4 text-gold" aria-label="Batch" />
                            </dt>
                            <dd className="min-w-0 text-brown">{batch.name}</dd>
                          </div>
                          {batch.schedule && (
                            <div className="flex items-start gap-2">
                              <dt>
                                <Clock className="mt-0.5 size-4 text-gold" aria-label="Schedule" />
                              </dt>
                              <dd className="min-w-0 text-muted-foreground">{batch.schedule}</dd>
                            </div>
                          )}
                        </>
                      )}
                    </dl>
                    <div className="flex flex-col gap-2">
                      <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                        <span>
                          <span className="font-semibold text-brown">{progress.completedLessons}</span> of {progress.totalLessons} lessons completed
                        </span>
                        <span className="font-semibold text-brown">{progress.percent}%</span>
                      </div>
                      <ProgressBar percent={progress.percent} label={`${course.title} progress`} />
                    </div>
                    {(toCorrect > 0 || inReview > 0) && (
                      <ul className="flex flex-wrap gap-2" aria-label="Pending recordings">
                        {toCorrect > 0 && (
                          <li>
                            <Badge variant="maroon">
                              <RotateCcw aria-hidden="true" />
                              {toCorrect} to correct
                            </Badge>
                          </li>
                        )}
                        {inReview > 0 && (
                          <li>
                            <Badge variant="outline">
                              <Hourglass aria-hidden="true" />
                              {inReview} under review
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
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {overview.courses.length > 0 && overview.unavailableCount > 0 && (
          <p className="text-sm text-muted-foreground">
            {overview.unavailableCount === 1 ? "One of your courses is" : `${overview.unavailableCount} of your courses are`} temporarily unavailable while your teacher updates them.
          </p>
        )}
      </section>

      {/* 3. Next class */}
      <section aria-labelledby="next-class" className="flex scroll-mt-24 flex-col gap-4">
        <SectionHeading id="next-class" icon={CalendarClock}>
          Next Class
        </SectionHeading>
        {nextClass ? (
          <div className="flex flex-col gap-4 rounded-2xl border border-gold/40 bg-gold-soft/30 p-5 sm:flex-row sm:items-center">
            <div className="flex size-20 shrink-0 flex-col items-center justify-center rounded-2xl bg-maroon text-cream">
              <span className="text-xs font-semibold tracking-wide uppercase">{istPart(nextClass.startAt, { month: "short" })}</span>
              <span className="font-heading text-3xl leading-none font-semibold">{istPart(nextClass.startAt, { day: "numeric" })}</span>
              <span className="text-xs">{istPart(nextClass.startAt, { weekday: "short" })}</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold break-words text-brown">{nextClass.title}</p>
              <p className="text-sm text-brown">{formatClassTime(nextClass.startAt, nextClass.endAt)}</p>
              <p className="text-sm text-muted-foreground">with {nextClass.teacherName}</p>
            </div>
            {nextClass.meetUrl ? (
              <Button asChild size="lg" className="sm:self-center">
                <a href={nextClass.meetUrl} target="_blank" rel="noopener noreferrer">
                  <Video data-icon="inline-start" />
                  Join Class
                  <span className="sr-only"> (opens Google Meet in a new tab)</span>
                </a>
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground sm:max-w-40 sm:text-right">
                {nextClass.blockedReason ?? "The Join Class button appears here shortly before the class starts."}
              </p>
            )}
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-border bg-cream-deep/50 p-5 text-sm text-muted-foreground">
            {batches.find((b) => b.blockedReason)?.blockedReason ?? "No upcoming class is scheduled yet. Your teacher will add it here."}
          </p>
        )}
        {upcoming.length > 1 || batches.some((b) => b.meetUrl) ? (
          <details className="group rounded-2xl border border-border bg-card px-5 py-3 shadow-soft">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-maroon">
              Full class schedule
              <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden="true" />
            </summary>
            <div className="mt-4 flex flex-col gap-5">
              {batches.map((b) => (
                <div key={b.id} className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm">
                      <span className="font-semibold text-brown">{b.name}</span>
                      <span className="text-muted-foreground"> · {b.schedule}</span>
                    </p>
                    {b.meetUrl && (
                      <a href={b.meetUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-maroon hover:underline">
                        Batch Google Meet link<span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    )}
                  </div>
                  {b.upcoming.length > 0 ? (
                    <UpcomingClasses classes={b.upcoming} serverNow={b.nowMs} />
                  ) : (
                    <p className="text-sm text-muted-foreground">{b.blockedReason ?? "No upcoming batch classes scheduled yet."}</p>
                  )}
                </div>
              ))}
              {liveClasses.classes.length > 0 && (
                <div className="flex flex-col gap-2">
                  {batches.length > 0 && <p className="text-sm font-semibold text-brown">Individual classes</p>}
                  <UpcomingClasses classes={liveClasses.classes} serverNow={liveClasses.nowMs} />
                </div>
              )}
            </div>
          </details>
        ) : null}
      </section>

      {/* 4. Recordings */}
      <section aria-labelledby="recordings" className="flex scroll-mt-24 flex-col gap-4">
        <SectionHeading id="recordings" icon={Mic} action={<ViewAll href="/dashboard/submissions">All recordings</ViewAll>}>
          Recording Submissions
        </SectionHeading>
        <ul className="grid grid-cols-3 gap-2 sm:gap-3">
          {(
            [
              ["pending_review", "Under Review", Hourglass, "text-brown"],
              ["reviewed", "Approved", CheckCircle2, "text-gold"],
              ["needs_revision", "Needs Correction", RotateCcw, "text-maroon"],
            ] as const
          ).map(([key, label, Icon, tone]) => (
            <li key={key} className="flex flex-col items-center gap-1 rounded-2xl border border-border bg-card p-3 text-center shadow-soft">
              <Icon className={`size-5 ${tone}`} aria-hidden="true" />
              <span className="font-heading text-2xl leading-none font-semibold text-brown">{byStatus[key].length}</span>
              <span className="text-xs leading-tight text-muted-foreground">{label}</span>
            </li>
          ))}
        </ul>
        {recentSubmissions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No recordings yet. Record your practice and your teacher&apos;s feedback will appear here.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card shadow-soft">
            {recentSubmissions.map((s) => {
              const feedback = s.feedback.at(-1);
              return (
                <li key={s.id} className="flex flex-col gap-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium break-words text-brown">{s.title}</p>
                      <p className="text-xs text-muted-foreground">Submitted {formatDate(s.lastSubmittedAt)}</p>
                    </div>
                    <StudentSubmissionBadge status={s.status} />
                  </div>
                  {feedback && s.status !== "pending_review" && (
                    <blockquote className="rounded-xl bg-gold-soft/40 p-3 text-sm text-brown">
                      <p className="line-clamp-3 whitespace-pre-line">{feedback.text}</p>
                      <footer className="mt-1 text-xs text-muted-foreground">— {feedback.byName ?? "Your teacher"}</footer>
                    </blockquote>
                  )}
                  {s.status === "needs_revision" && (
                    <Button asChild size="sm" className="self-start">
                      <Link href="/dashboard/submissions">
                        <RotateCcw data-icon="inline-start" />
                        Resubmit with corrections
                      </Link>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Button asChild variant="outline" className="self-start">
          <Link href="/dashboard/submissions#new">
            <Mic data-icon="inline-start" />
            Submit a new recording
          </Link>
        </Button>
      </section>

      {/* 5. Recently added materials */}
      <section aria-labelledby="materials" className="flex scroll-mt-24 flex-col gap-4">
        <SectionHeading id="materials" icon={Library}>
          Recently Added Materials
        </SectionHeading>
        {learning === null ? (
          <p className="text-sm text-destructive">Learning materials could not be loaded right now. Please refresh the page.</p>
        ) : recentMaterials.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {blockedLearning[0]?.blockedReason ??
              (learning.length === 0 ? "Notes, audio and videos from your batch will appear here once you are assigned to one." : "Your teacher has not shared any materials yet.")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {recentMaterials.map(({ m, batch }) => (
              <li key={m.id}>
                <details className="group rounded-2xl border border-border bg-card px-4 py-3 shadow-soft transition-colors open:bg-ivory hover:border-gold/60">
                  <summary className="flex cursor-pointer list-none items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-maroon-soft">
                      <MaterialTypeIcon type={m.type} className="size-4 text-maroon" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium break-words text-brown">{materialHeading(m)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {MATERIAL_TYPE_LABELS[m.type]} · {batch.courseTitle}
                        {m.publishedAt ?? m.createdAt ? ` · ${formatDate(m.publishedAt ?? m.createdAt)}` : ""}
                      </span>
                    </span>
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
        )}
        {overview.courses.length > 0 && recentMaterials.length > 0 && (
          <ViewAll href={`/dashboard/courses/${(overview.courses.find((c) => c.course.id === recentMaterials[0].batch.courseId) ?? overview.courses[0]).course.id}#my-learning`}>
            All materials by module
          </ViewAll>
        )}
      </section>

      {/* 6. Announcements */}
      <section aria-labelledby="announcements" className="flex scroll-mt-24 flex-col gap-4">
        <SectionHeading id="announcements" icon={Megaphone}>
          Academy Announcements
        </SectionHeading>
        {announcements.length === 0 ? (
          <p className="text-sm text-muted-foreground">No announcements right now.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {announcements.map((a) => (
              <li key={a.id} className="rounded-2xl border-l-4 border-gold bg-gold-soft/30 p-4">
                <p className="font-semibold text-brown">{a.title}</p>
                {a.titleMl && (
                  <p lang="ml" className="text-sm text-brown-muted">
                    {a.titleMl}
                  </p>
                )}
                <p className="mt-1 text-sm whitespace-pre-line text-brown">{a.body}</p>
                {a.bodyMl && (
                  <p lang="ml" className="mt-1 text-sm whitespace-pre-line text-brown">
                    {a.bodyMl}
                  </p>
                )}
                <p className="mt-2 text-xs text-muted-foreground">{formatDate(a.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 7. Enrolments and payments */}
      <section aria-labelledby="enrolments" className="flex scroll-mt-24 flex-col gap-4">
        <SectionHeading id="enrolments" icon={ClipboardList} action={<ViewAll href="/dashboard/billing">Payments & receipts</ViewAll>}>
          Enrolments & Payments
        </SectionHeading>

        {(unpaidInvoices.length > 0 || sessionsDue.length > 0) && (
          <ul className="flex flex-col gap-1 rounded-2xl border border-gold/40 bg-gold-soft/30 p-4 text-sm text-brown">
            {unpaidInvoices.map((i) => (
              <li key={i.id}>
                {i.courseTitle}, {i.label}: <span className="font-semibold">{formatMoney(i.summary.balanceMinor)}</span> — pay by {formatDate(i.deadlineAt)}
                {i.dueState === "overdue" ? " (overdue)" : ""}
              </li>
            ))}
            {sessionsDue.map((s) => (
              <li key={s.id}>
                Individual session {s.date} {s.startTime} IST: <span className="font-semibold">{formatMoney(s.amountMinor)}</span> due
              </li>
            ))}
            <li className="mt-2">
              <Button asChild size="sm">
                <Link href="/dashboard/billing">View and pay</Link>
              </Button>
            </li>
          </ul>
        )}

        {waitingRegistrations.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-brown">
              <Hourglass className="size-4 text-gold" aria-hidden="true" />
              Waiting to start
            </h3>
            <ul className="flex flex-col divide-y divide-border rounded-2xl border border-dashed border-border bg-cream-deep/40">
              {waitingRegistrations.map((r) => (
                <RegistrationRow key={r.id} r={r} uid={user.uid} />
              ))}
            </ul>
          </div>
        )}

        {confirmedRegistrations.length > 0 && (
          <div className="flex flex-col gap-2">
            {waitingRegistrations.length > 0 && <h3 className="text-sm font-semibold text-brown">Confirmed</h3>}
            <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card shadow-soft">
              {confirmedRegistrations.map((r) => (
                <RegistrationRow key={r.id} r={r} uid={user.uid} batchLine={r.batchId ? batches.find((b) => b.id === r.batchId) : undefined} />
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft">
          <p className="text-sm font-semibold text-brown">My packages</p>
          {currentPackages.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {billing.packages.length === 0 ? "No class package yet. Your teacher will set one up when you enrol." : "No current package. Your next package is due before your next class."}
            </p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2">
              {currentPackages.map((p) => {
                const next = nextPaymentText(p.next, p.currency);
                return (
                  <li key={p.id} className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-brown">{p.title}</span>
                      <PackageStatusBadge status={p.status} />
                    </div>
                    <CreditsMeter used={p.summary.creditsUsed} total={p.summary.creditsTotal} label={`${p.title} classes used`} />
                    {next && <p className="text-xs text-muted-foreground">{next}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* Account and feedback, kept compact */}
      <section aria-label="My account" className="flex flex-col gap-3 border-t border-border pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="min-w-0 text-muted-foreground">
            Signed in as <span className="font-medium break-all text-brown">{profile?.email ?? user.email ?? name}</span>
            {profile?.phone ? ` · ${profile.phone}` : ""}
          </p>
          <LogoutButton variant="outline" />
        </div>
        <details className="group rounded-2xl border border-border bg-card px-5 py-3 shadow-soft">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-maroon">
            Share your experience with the academy
            <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden="true" />
          </summary>
          <div className="mt-4">
            <TestimonialPanel accountName={profile?.displayName ?? user.name} courses={ownTestimonials.courses} testimonials={ownTestimonials.testimonials} />
          </div>
        </details>
      </section>
    </div>
  );
}

type Registration = Awaited<ReturnType<typeof listOwnRegistrations>>[number];

function RegistrationRow({ r, uid, batchLine }: { r: Registration; uid: string; batchLine?: { name: string; schedule: string } }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
      <div className="min-w-0">
        <p className="font-semibold break-words text-brown">
          {r.courseTitle} · {r.kind === "special" ? "Special Programme" : ENROLMENT_TYPE_LABELS[r.enrolmentType]}
          {r.learnerCount > 1 ? ` · ${learnerNamesLabel(r.details.learners.map((l) => l.fullName))}` : ""}
        </p>
        <p className={r.status === "pending_payment" ? "text-destructive" : "text-muted-foreground"}>{registrationStatusLabel(r.status, r.mode, r.kind)}</p>
        <p className="text-xs text-muted-foreground">
          {r.kind === "special"
            ? `Programme fee ${formatMoney(r.initialAmountMinor)} (full payment)`
            : `Agreed rate ${formatMoney(r.rateMinor)} per ${r.mode === "batch" ? "class" : "session"}`}
        </p>
        {batchLine && (
          <p className="text-xs text-brown">
            {batchLine.name}: {batchLine.schedule}
          </p>
        )}
        {r.status === "scheduled" && r.confirmedSchedule && <p className="text-xs text-brown">Schedule: {r.confirmedSchedule}</p>}
      </div>
      <Button asChild size="sm" variant={r.status === "pending_payment" ? "default" : "outline"}>
        <Link href={`/dashboard/enrol/${r.courseSlug}${r.studentId !== uid ? `?learner=${r.studentId}` : ""}`}>{r.status === "pending_payment" ? "Review and pay" : "Details"}</Link>
      </Button>
    </li>
  );
}

export default function DashboardPage() {
  return (
    <Section spacing="sm">
      <Suspense fallback={<LoadingState label="Loading your dashboard…" />}>
        <StudentDashboard />
      </Suspense>
    </Section>
  );
}
