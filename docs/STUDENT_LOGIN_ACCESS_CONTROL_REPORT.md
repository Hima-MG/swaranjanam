# Student sign-in and access control

Branch `fix/student-access-control`, from `main` at `43682fa` (pull requests 28 and 29 already merged). Nothing has been deployed, and no production data was read or changed.

**Rule:** signing in proves who someone is. Only an enrolment the academy has activated opens the student area, and only the academy places a student in a batch.

## 1. Root cause

`POST /api/auth/session` gives every Firebase account, including a first Google sign-in, a profile with the role `student`. Every student page and action then checked only `role === "student"`. Nothing asked whether the academy had enrolled that person.

Related gaps, all closed here:

| Gap | Effect |
|---|---|
| Batch, class and material readers, and the `batchMaterials` rule, checked only "not revoked" | A missing enrolment passed |
| A payment placed a student in a batch they had asked for, and enrolled them | No academy decision |
| A Special Programme payment activated an enrolment, even a revoked one | No academy decision |
| A class record for a batch the student had left still showed its Meet link | Access to another batch |

## 2. Who gets in

The existing statuses are unchanged. The source of truth is `enrollments/{courseId}_{uid}.status == "active"`.

| Student | Records | Result |
|---|---|---|
| Never registered | none | `/account-status` |
| Payment pending | registration `pending_payment` | `/account-status`, with a pay button |
| Paid, not verified by the academy | registration `paid` | `/account-status` |
| Verified, no batch yet | active enrolment | Dashboard and course; no batch content |
| Assigned | active enrolment and active batch membership | That batch only |
| Revoked | enrolment `revoked` | `/account-status` |
| Suspended for unpaid fees | `billingAccounts.suspension.active` | Fees, notifications and payment only; restored when paid |
| Account disabled in Firebase | – | Signed out |

With several courses, each course is checked separately: a suspended course does not close another one.

### How the academy approves

| Registration | Approval |
|---|---|
| Batch | Teacher assigns a batch |
| Individual | Teacher confirms the schedule |
| Special Programme | **New:** teacher presses **Confirm registration** on the registration page |
| Any | Teacher enrols the student on the course's Students page |

## 3. Authentication changes

- The sign-in route still gives every valid account a session. Registering, paying and linking a guest registration need one. It now works out the access state on the server and sends unapproved students to `/account-status`.
- Google and email sign-in work as before. Neither creates an enrolment, registration or batch membership.
- Roles still come only from the custom claim, or else the server-written profile. Role, status or redirect values sent by the browser are ignored.
- **There is no Super Admin role in this application.** The roles are `student` and `teacher`; the older `admin` claim counts as `teacher`. The owner's account uses one of these and keeps full access. No new role was invented.

## 4. Enrolment check

`src/lib/lms/server/student-access.ts` is the single guard. On each request it checks, in order: session, role, student record, active enrolment, revocation and suspension. It reads Firestore for the session's own user id only.

| Area | Guard |
|---|---|
| Dashboard, courses, lessons, submissions | `requireEnrolledStudent` |
| Fees and notifications | Same, and open to suspended students |
| Notifications and testimonial actions | `requireEnrolledActionUser` |
| Progress, practice and review actions | Active enrolment in that course (already present) |
| Staff pages, actions and exports | Teacher role (unchanged) |

Deliberately open to any signed-in student, for their own records only: registering, paying, receipts, email verification, and withdrawing a testimonial. A payment already taken must always be recorded.

## 5. Batch access

- Meet links, schedules, classes and materials need an active enrolment **and** an active membership of that batch.
- A batch id sent with a registration is discarded. Automatic placement after payment is removed.
- Payment synchronisation (`syncRegistrationAfterPayment`), invoices and receipts are unchanged.
- Public batch timings and seat numbers stay visible.
- Academy-wide announcement notifications now go to enrolled students, not to every account.

## 6. Firestore rules

One condition is stricter: a student's `get` on `batchMaterials` now needs an **active** enrolment (`activeEnrollment`) instead of only "not revoked". Nothing that was refused becomes allowed. Students still cannot write roles, enrolments, registrations, memberships, payments or billing accounts.

## 7. Tests

| Check | Result |
|---|---|
| ESLint | 0 errors, 2 warnings that were there before |
| TypeScript | Passes |
| Unit tests | 432 of 432 |
| Emulator tests | 188 of 188 |
| Production build | Passes on the second run; see below |
| Built site, opened as 6 account types and a visitor | Pages redirect as in section 2 |

The first build compiled all routes and then stopped with "Your version of Next.js is affected by a known security vulnerability" (Next.js 16.4.3). The same command then passed.

The emulator suites were run in groups against one emulator on spare ports, because the default ports were in use. This computer's `JAVA_HOME` points to a missing folder, so `npm run test:emulator` does not start here until that is corrected.

| Scenario | Test |
|---|---|
| 1–3 Not enrolled, unverified, unpaid | `student-access.emulator` "students without an approved enrolment" |
| 4 Verified and enrolled | Register, pay, academy assigns, access opens |
| 5–7 No batch, own batch, other batch | "students the academy has enrolled" |
| 8–9 Revoked, suspended | Same file; also a disabled account |
| 10–12 Teacher, admin, owner | "staff" |
| 13 Google sign-in | New account, later enrolled, revoked, teacher |
| 14–15 Direct requests, changed values | API routes, staff actions, forged cookie, direct Firestore reads and writes |

`tests/unit/student-access.test.mjs` also fails if a new student page or action is added without a guard.

In those tests "paid" is set directly. The payment-to-approval path for Special Programmes runs through the real payment code in `class-billing.emulator`, with Razorpay simulated. Google sign-in was tested in the Auth emulator, not with a live Google account.

Tests changed because the behaviour changed: Special Programme confirmation, academy-wide announcements, and action guards. Two fixtures were incomplete (no enrolment, or a batch the student was not in) and were corrected.

## 8. Before you deploy

1. **Find students who would be locked out.** Anyone learning now without an active enrolment, such as an older package student, will be refused. Run this; it only reads:

   ```
   npm run audit:student-access
   ```

   Enrol the students it lists. It also lists enrolments created by a payment without a teacher. Those keep access until you revoke them.
2. Review the Next.js vulnerability.
3. Deploy the website through the normal pull request.
4. Publish `firestore.rules` by hand, following `FIRESTORE_RULES_DEPLOYMENT_CHECKLIST.md`. Vercel does not publish rules. Either order is safe.
5. Confirm paid Special Programme registrations promptly. They show as "Paid — Awaiting Academy Confirmation".

Firebase and Vercel need no new settings, environment variables or indexes. Keep Google enabled as a sign-in provider and the site's domain under authorised domains.

## 9. Remaining risks

- Until the rules are published, a batch member with no enrolment record can still read a material's title and link directly from Firestore. The website already refuses it.
- A Meet link that a student copied earlier keeps working in Google Meet. Change the link after a revocation if that matters.
- Older media addresses are covered by `MEDIA_ACCESS_MIGRATION_PLAN.md`.
- The branch `fix/admin-controlled-batch-allocation` covers similar ground and was not merged. Expect conflicts if it is merged later.

## 10. Files changed

- `docs/STUDENT_LOGIN_ACCESS_CONTROL_REPORT.md`
- `firestore.rules`
- `package.json`
- `scripts/audit-student-access.mjs`
- `src/app/(account)/account-status/page.tsx`
- `src/app/(account)/dashboard/billing/page.tsx`
- `src/app/(account)/dashboard/courses/[courseId]/lessons/[lessonId]/page.tsx`
- `src/app/(account)/dashboard/courses/[courseId]/page.tsx`
- `src/app/(account)/dashboard/enrol/[slug]/page.tsx`
- `src/app/(account)/dashboard/notification-actions.ts`
- `src/app/(account)/dashboard/notifications/page.tsx`
- `src/app/(account)/dashboard/page.tsx`
- `src/app/(account)/dashboard/submissions/page.tsx`
- `src/app/(account)/dashboard/testimonial-actions.ts`
- `src/app/(account)/teacher/announcements/page.tsx`
- `src/app/(account)/teacher/payment-actions.ts`
- `src/app/(account)/teacher/registration-actions.ts`
- `src/app/(account)/teacher/registrations/[registrationId]/page.tsx`
- `src/app/(account)/teacher/registrations/page.tsx`
- `src/app/(public)/enrol/[slug]/page.tsx`
- `src/app/(public)/login/page.tsx`
- `src/app/(public)/register/page.tsx`
- `src/app/api/auth/session/route.ts`
- `src/app/robots.ts`
- `src/components/layout/navbar.tsx`
- `src/components/lms/teacher/operations-controls.tsx`
- `src/components/lms/teacher/registration-controls.tsx`
- `src/lib/lms/class-billing.ts`
- `src/lib/lms/registration.ts`
- `src/lib/lms/server/access.ts`
- `src/lib/lms/server/announcements.ts`
- `src/lib/lms/server/batches.ts`
- `src/lib/lms/server/class-billing.ts`
- `src/lib/lms/server/classes.ts`
- `src/lib/lms/server/gateway.ts`
- `src/lib/lms/server/guest-enrolment.ts`
- `src/lib/lms/server/materials.ts`
- `src/lib/lms/server/registrations.ts`
- `src/lib/lms/server/student-access.ts`
- `src/lib/lms/student-access.ts`
- `src/lib/notifications/events.ts`
- `src/proxy.ts`
- `tests/emulator/batch-materials.emulator.test.mjs`
- `tests/emulator/class-billing.emulator.test.mjs`
- `tests/emulator/notification-centre.emulator.test.mjs`
- `tests/emulator/student-access.emulator.test.mjs`
- `tests/unit/public-catalog.test.mjs`
- `tests/unit/recordings-programme.test.mjs`
- `tests/unit/student-access.test.mjs`
- `tests/unit/testimonials.test.mjs`
