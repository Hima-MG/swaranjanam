import { Clock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { LogoutButton } from "@/components/auth/logout-button";
import { VerifyEmailButton } from "@/components/lms/student/verify-email-button";
import { PageHero } from "@/components/shared/page-hero";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/loading-state";
import { Section } from "@/components/ui/section";
import { requireRole } from "@/lib/auth/session";
import { registrationStatusLabel } from "@/lib/lms/registration";
import { claimGuestRegistrations } from "@/lib/lms/server/guest-enrolment";
import { listOwnRegistrations } from "@/lib/lms/server/registrations";
import { getStudentAccess } from "@/lib/lms/server/student-access";
import { ACCOUNT_STATUS_PATH, STUDENT_ACCESS_MESSAGES } from "@/lib/lms/student-access";

export const metadata: Metadata = { title: "Account status" };

/** Where a signed-in account without an approved enrolment lands: why, and what to do next. No learning content. */
async function AccountStatus() {
  const user = await requireRole("student", ACCOUNT_STATUS_PATH);
  // A paid guest registration made with this (verified) email is linked now; linking never grants access.
  await claimGuestRegistrations(user);
  const state = await getStudentAccess(user);
  if (state === "approved") redirect("/dashboard");
  const { title, message } = STUDENT_ACCESS_MESSAGES[state];
  const registrations = (await listOwnRegistrations(user)).filter((r) => r.status !== "cancelled");

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div role="status" className="flex items-start gap-3 rounded-2xl border border-gold/40 bg-gold-soft/40 p-5 text-sm text-brown">
        <Clock className="mt-0.5 size-5 shrink-0 text-maroon" aria-hidden="true" />
        <div className="flex flex-col gap-2">
          <h2 className="font-semibold">{title}</h2>
          <p>{message}</p>
          {user.email && <p className="text-xs break-words text-muted-foreground">Signed in as {user.email}</p>}
        </div>
      </div>

      {user.emailVerified === false && (
        <section aria-label="Verify your email" className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5 text-sm text-brown shadow-soft">
          <p className="font-semibold">Already paid with this email?</p>
          <p>Verify your email address so that your registration can be linked to this account.</p>
          <VerifyEmailButton />
        </section>
      )}

      {registrations.length > 0 && (
        <section aria-labelledby="registrations" className="flex flex-col gap-3">
          <h2 id="registrations" className="type-h3">
            Your registrations
          </h2>
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card shadow-soft">
            {registrations.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold break-words text-brown">{r.courseTitle}</p>
                  <p className="text-muted-foreground">{registrationStatusLabel(r.status, r.mode, r.kind, r.programmeConfirmed)}</p>
                </div>
                <Button asChild size="sm" variant={r.status === "pending_payment" ? "default" : "outline"}>
                  <Link href={`/dashboard/enrol/${r.courseSlug}`}>{r.status === "pending_payment" ? "Review and pay" : "Details"}</Link>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap gap-3">
        {state === "suspended" && (
          <Button asChild>
            <Link href="/dashboard/billing">View and pay fees</Link>
          </Button>
        )}
        {state === "not_enrolled" && (
          <Button asChild>
            <Link href="/#courses">Browse courses</Link>
          </Button>
        )}
        <Button asChild variant="outline">
          <Link href="/contact">Contact the academy</Link>
        </Button>
        <LogoutButton variant="ghost" />
      </div>
    </div>
  );
}

export default function AccountStatusPage() {
  return (
    <>
      <PageHero eyebrow="Your account" title="Account status" description="Student access opens after the academy has verified your enrolment." />
      <Section spacing="sm">
        <Suspense fallback={<LoadingState label="Checking your enrolment…" />}>
          <AccountStatus />
        </Suspense>
      </Section>
    </>
  );
}
