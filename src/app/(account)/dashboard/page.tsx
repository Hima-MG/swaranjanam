import { BookOpen, Mail, Package, Phone, PlayCircle, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { LogoutButton } from "@/components/auth/logout-button";
import { CreditsMeter, nextPaymentText, PackageStatusBadge } from "@/components/lms/billing-display";
import { LmsThumbnail } from "@/components/lms/lms-thumbnail";
import { ProgressBar } from "@/components/lms/progress-bar";
import { PageHero } from "@/components/shared/page-hero";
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
import { MyLearning } from "@/components/lms/student/my-learning";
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

async function StudentDashboard() {
  // Server-side guard: signed-out visitors go to /login, teachers to /teacher.
  const user = await requireRole("student", "/dashboard");
  // Paid guest registrations made with this (verified) email are linked to the account now.
  await claimGuestRegistrations(user);
  const [profile, overview, announcements, liveClasses, billing, ownTestimonials, batches, classBilling, registrations, notifications] = await Promise.all([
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
  ]);
  const openRegistrations = registrations.filter((r) => r.status !== "cancelled");
  // In-app fee reminders (no email/WhatsApp provider is configured).
  const unpaidInvoices = classBilling.invoices.filter((i) => i.summary.balanceMinor > 0);
  const sessionsDue = classBilling.sessions.filter((s) => s.status === "due");
  const paused = classBilling.accounts.some((a) => a.suspended);
  const currentPackages = billing.packages.filter((p) => p.status !== "cancelled" && p.status !== "credits_used").slice(0, 2);
  const name = profile?.displayName ?? user.name ?? "Student";

  const details = [
    { icon: UserRound, label: "Name", value: name },
    { icon: Mail, label: "Email", value: profile?.email ?? user.email ?? "—" },
    { icon: Phone, label: "Phone", value: profile?.phone ?? "—" },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-soft sm:p-8">
          <div className="flex items-center justify-between gap-3">
            <p className="type-eyebrow text-gold">Namaskaram, {name.split(" ")[0]}</p>
            <NotificationBell initial={notifications} />
          </div>
          {overview.resume ? (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="type-h3">Continue where you left off</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {overview.resume.courseTitle} · {overview.resume.lessonTitle}
                </p>
              </div>
              <Button asChild>
                <Link href={`/dashboard/courses/${overview.resume.courseId}/lessons/${overview.resume.lessonId}`}>
                  <PlayCircle data-icon="inline-start" />
                  Continue learning
                </Link>
              </Button>
            </div>
          ) : (
            <h2 className="type-h3">Welcome to your music journey</h2>
          )}
        </div>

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

        {openRegistrations.length > 0 && (
          <section aria-labelledby="my-enrolments" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-6 shadow-soft">
            <h2 id="my-enrolments" className="type-h3">
              My enrolments
            </h2>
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

        {batches.map((b) => (
          <section key={b.id} aria-label={`Batch ${b.name}`} className="flex flex-col gap-3 rounded-2xl border border-gold/40 bg-gold-soft/30 p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="type-eyebrow text-gold">My batch</p>
                <h2 className="type-h3">{b.name}</h2>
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
              <p className="text-sm text-muted-foreground">
                {b.blockedReason ?? "No upcoming batch classes scheduled yet."}
              </p>
            )}
          </section>
        ))}

        <Suspense fallback={<LoadingState label="Loading your learning materials…" />}>
          <MyLearning user={user} />
        </Suspense>

        <section aria-labelledby="live-classes" className="flex flex-col gap-3">
          <h2 id="live-classes" className="type-h3">
            Upcoming classes
          </h2>
          <UpcomingClasses classes={liveClasses.classes} serverNow={liveClasses.nowMs} />
        </section>

        {announcements.length > 0 && (
          <section aria-labelledby="announcements" className="flex flex-col gap-3">
            <h2 id="announcements" className="type-h3">
              Announcements
            </h2>
            <ul className="flex flex-col gap-3">
              {announcements.map((a) => (
                <li key={a.id} className="rounded-2xl border border-gold/40 bg-gold-soft/40 p-5">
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
          </section>
        )}

        <section aria-labelledby="my-courses" className="flex flex-col gap-4">
          <h2 id="my-courses" className="type-h2">
            My courses
          </h2>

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
            <ul className="grid gap-5 sm:grid-cols-2">
              {overview.courses.map(({ course, progress, nextLesson }) => (
                <li
                  key={course.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-soft"
                >
                  <LmsThumbnail title={course.title} url={course.thumbnailUrl} />
                  <div className="flex flex-1 flex-col gap-3 p-5">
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
                    <div className="mt-auto flex flex-col gap-2 pt-2">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>
                          {progress.completedLessons} of {progress.totalLessons} lessons
                        </span>
                        <span>{progress.percent}%</span>
                      </div>
                      <ProgressBar percent={progress.percent} label={`${course.title} progress`} />
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {nextLesson && (
                        <Button asChild size="sm">
                          <Link href={`/dashboard/courses/${course.id}/lessons/${nextLesson.id}`}>
                            {progress.completedLessons === 0 ? "Start" : progress.percent === 100 ? "Review" : "Continue"}
                          </Link>
                        </Button>
                      )}
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/dashboard/courses/${course.id}`}>Lessons</Link>
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {overview.courses.length > 0 && overview.unavailableCount > 0 && (
            <p className="text-sm text-muted-foreground">
              {overview.unavailableCount === 1
                ? "One of your courses is"
                : `${overview.unavailableCount} of your courses are`}{" "}
              temporarily unavailable while your teacher updates them.
            </p>
          )}
        </section>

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
        <section aria-labelledby="my-packages" className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-7 shadow-soft">
          <h2 id="my-packages" className="type-h3">My packages</h2>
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
            <Link href="/dashboard/billing">
              <Package data-icon="inline-start" />
              Packages, payments & receipts
            </Link>
          </Button>
        </section>
        <aside className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-7 shadow-soft">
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
  );
}

export default function DashboardPage() {
  return (
    <>
      <PageHero
        eyebrow="Student dashboard"
        title="Your music journey"
        description="Your courses, lessons and progress — all in one place."
      />
      <Section spacing="sm">
        <Suspense fallback={<LoadingState label="Loading your dashboard…" />}>
          <StudentDashboard />
        </Suspense>
      </Section>
    </>
  );
}
