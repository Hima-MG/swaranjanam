# Complete website audit

Audit date: 30 December 2026. Branch: `feature/complete-website-audit`, cut from `main` at `1e584db`.

Everything was tested locally against the Firebase emulators with seeded accounts. Production, live payments, real email delivery and Cloudinary uploads were **not** touched or tested. Statements marked "code review" were read but not exercised.

## Summary

| # | Issue | Severity | Status |
| --- | --- | --- | --- |
| 1 | "Please fix the highlighted fields" while the fields are hidden (child enrolment) | High | Fixed |
| 2 | Teacher forms never highlighted the wrong field | Medium | Fixed |
| 3 | "Add student" hid the reason for a refusal | Medium | Fixed |
| 4 | A revoked student kept the batch Meet link, classes and materials | High | Fixed (security rule needs a manual deploy) |
| 5 | A crafted request could choose a batch and skip preferred days/times | Medium | Fixed |
| 6 | Installed Next.js version has published vulnerabilities | High | Fixed |
| 7 | Public seat count stale after a teacher assigns a batch | Medium | Fixed |
| 8 | Batch size hardcoded in the website text; "No limit on learners" in the teacher dialog | Medium | Fixed |
| 9 | Renaming a course's web address orphaned paid registrations | Medium | Fixed |
| 10 | Sign-in lost the page the visitor asked for (receipts, filters) | Low | Fixed |
| 11 | Unknown course pages showed the header and footer twice | Low | Fixed |
| 12 | "Payment failed" message did not say what the payment was for | Low | Fixed |
| 13 | No clickjacking or content-type protection headers | Low | Fixed |
| 14 | Two tests failed for reasons unrelated to the app | Low | Fixed |
| 15–23 | Open items | Low–Medium | Documented below |

## 1. Architecture

- **Application:** Next.js App Router with Cache Components, React 19, TypeScript, Tailwind 4, on Vercel.
- **Public pages** (`src/app/(public)`) are prerendered shells with cached catalogue data (`src/lib/catalog`), refreshed by cache tags when a teacher changes something.
- **Signed-in pages** (`src/app/(account)`) are rendered per request. Changes go through Server Actions.
- **Sign-in:** Firebase Auth in the browser, exchanged at `/api/auth/session` for an HttpOnly `__session` cookie. `src/proxy.ts` only redirects visitors with no cookie; every page and action verifies the session and role itself.
- **Data:** Firestore is written only by the server through the Admin SDK. `firestore.rules` denies all browser writes.
- **Business logic:** `src/lib/lms` (pure rules) and `src/lib/lms/server` (transactions).
- **Payments:** Razorpay orders with server-side amounts, signature checks and a webhook; monthly invoices and suspension in `class-billing`.
- **Media:** Cloudinary signed uploads, re-verified by the server. **Email:** an outbox with retries.

## 2. Pages audited

| Area | Pages | How |
| --- | --- | --- |
| Public | `/`, `/about`, `/contact`, `/courses/[slug]`, `/enrol/[slug]`, `/login`, `/register`, `/forgot-password`, `/offline`, not-found, `robots.txt`, `sitemap.xml`. `/courses` redirects to `/#courses` | Loaded; enrolment, registration and login forms exercised; phone width checked except `/forgot-password` and `/offline` |
| Student | `/dashboard`, `/billing`, `/notifications`, `/submissions`, `/courses/[id]`, `/enrol/[slug]` | Loaded as an active and a suspended student; phone width checked |
| Student | `/courses/[id]/lessons/[id]`, `/receipts/[id]` | Code review and automated tests; the seed data has no lesson or receipt to open |
| Teacher | Overview, courses, course detail, preview, course students, students, registrations, batches, billing, billing settings, classes, schedules, packages, payments, submissions, reviews, testimonials, announcements, analytics, activity, notifications, settings | Loaded; batch creation errors and batch assignment exercised in the browser |
| Teacher | Lesson editor, package detail, submission detail | Code review and automated tests |
| API | session, webhook, billing cron, auth health, admin users, 6 teacher exports | Requested as guest, student and teacher |

No page overflowed sideways at 375 px.

## 3. Fixed issues

### 1. "Please fix the highlighted fields" with nothing highlighted — High
- **Description:** This is the reported registration error. Enrolling a learner under 18 without guardian details failed with that message, but the three fields concerned were inside a closed "Parent or guardian" section. Nothing visible was highlighted, and nothing scrolled or gained focus.
- **Root cause:** the section opened only when details were already saved; it ignored the learner's age and any errors inside it.
- **Files:** `src/components/lms/student/registration-form.tsx`, `src/components/lms/use-server-action.ts`, `src/components/forms/focus-invalid.ts` (new).
- **Fix:** the section opens and is labelled "required" as soon as the age or date of birth is under 18, and cannot be closed while required or in error. Every correction is listed beside the submit button. After any refused save, focus moves to the first wrong field.
- **Verification:** reproduced in the browser before the fix. After it, all fields were visible, outlined and in view with focus on "Name", and the corrected form reached "Review and pay".
- **Remaining:** none.

### 2. Teacher forms never highlighted fields — Medium
- **Description:** teacher dialogs said "Please fix the highlighted fields" but only showed small text; no control was marked.
- **Root cause:** six copies of a `Field` component, none of which set `aria-invalid`, the attribute the red outline depends on.
- **Files:** `src/components/lms/teacher/field.tsx` (new, replaces the copies) and `batch-`, `class-`, `class-billing-`, `operations-`, `package-`, `pricing-controls.tsx`, `payment-dialogs.tsx`.
- **Verification:** submitting an empty batch form outlined name, course, start and end time, with focus on the name.
- **Remaining:** the day checkboxes show their message but no outline. The testimonial form's course selector is not outlined, and its display-name error is not shown.

### 3. "Add student" hid the reason — Medium
- **Root cause:** `EnrollStudentForm` ignored the specific error returned by the server.
- **Files:** `src/components/lms/teacher/students-manager.tsx`.
- **Fix:** the reason is shown. **Verification:** type-check and code review only. **Remaining:** not exercised in the browser.

### 4. Revoked students kept class access — High
- **Description:** the revoke dialog promises "The student will immediately lose access to this course", but the student still received the batch's Meet link, class links and batch materials.
- **Root cause:** revoking changes the enrolment and deliberately keeps the batch membership so it can be undone; the batch, class and material queries checked only membership and fees.
- **Files:** `src/lib/lms/server/{access,batches,classes,materials}.ts`, `src/lib/lms/class-billing.ts`, `firestore.rules`.
- **Fix:** all three check for a revoked enrolment and explain it. The rule for `batchMaterials` is tightened in the same way. Restoring access restores everything.
- **Verification:** a new emulator test failed before the fix and passes after it, including direct database reads.
- **Remaining:** **the updated `firestore.rules` must be deployed by hand.** Until then the website is fixed, but a revoked student could still read batch material records directly from Firestore.

### 5. Batch choice could be forced — Medium
- **Description:** the academy assigns batches, but the server still accepted a batch id from the browser. That recorded a "chosen batch", skipped the required preferred days and times, and could lead to automatic assignment after payment.
- **Root cause:** a removed feature left its server input in place.
- **Files:** `src/app/(account)/dashboard/registration-actions.ts`, `src/app/(public)/enrol/actions.ts`, `registration-form.tsx`.
- **Fix:** both actions ignore the value and the unused picker is gone. **Verification:** new emulator tests for signed-in and guest registration.
- **Remaining:** older registrations that already store a chosen batch are still honoured after payment, because those students were promised it.

### 6. Vulnerable Next.js version — High
- **Description:** npm lists advisories for Next.js 16.0.0–16.4.4, including a possible exposure of HttpOnly cookies. The project used 16.4.3.
- **Files:** `package.json`, `package-lock.json`.
- **Fix:** Next.js and its lint configuration are now 16.4.6, the patched release of the same minor version. `npm audit fix` (without `--force`) updated other packages within their allowed ranges, including `firebase` 13.0.0 to 13.5.1. `npm audit` went from 39 findings (2 critical, 11 high, 26 moderate) to 8, all moderate. **Verification:** type-check, unit tests, emulator tests and production build after the upgrade. The browser checks were made before it.
- **Remaining:** the 8 moderate findings come through `firebase-admin` and need its next major version (14), which should be a separate, tested change.

### 7. Stale public seat count — Medium
- **Root cause:** assigning a batch from a registration did not refresh the cached public batch data, although other batch changes did.
- **Files:** `src/app/(account)/teacher/registration-actions.ts`.
- **Verification:** in the browser, assigning a student changed the public course page from 7 to 6 seats immediately.
- **Remaining:** a seat taken by automatic assignment of an older registration (see 5) appears when the cache next refreshes, usually within minutes. Capacity itself is always checked live.

### 8. Hardcoded or false batch sizes — Medium
- **Description:** five public texts said "up to 5 students" or "2 of the 5 places" although each course has its own capacity. The teacher dialog said "No limit on learners", which is false.
- **Files:** `src/data/{content,faq}.ts`, `src/lib/lms/enrolment-options.ts`, `src/components/course/course-fees.tsx`, `batch-controls.tsx`.
- **Fix:** neutral wording; visitors are pointed to the live seat count. **Verification:** search of the source. **Remaining:** please confirm the new wording.

### 9. Renamed courses orphaned registrations — Medium
- **Root cause:** a registration found its course by the old web address instead of the stored course id, so a paid one-to-one student could not be scheduled after a rename.
- **Files:** `src/lib/lms/server/registrations.ts`. **Fix:** look up by id, then by address for old records. **Verification:** new emulator test. **Remaining:** none.

### 10. Sign-in lost the requested page — Low
- **Root cause:** the redirect dropped the query string, and receipts (linked from emails) were not an accepted destination.
- **Files:** `src/proxy.ts`, `src/lib/auth/constants.ts`, `src/app/api/auth/session/route.ts`.
- **Verification:** new unit tests, including open-redirect attempts, and real sign-ins to `/teacher/classes?x=1` and `/receipts/…`. **Remaining:** none.

### 11. Double header on not-found pages — Low
- **Root cause:** the global not-found page brings its own header and was also shown inside layouts that have one.
- **Files:** `src/app/not-found.tsx`, `src/app/(public)/not-found.tsx`, `src/app/(account)/not-found.tsx`, `src/components/shared/not-found-message.tsx`.
- **Verification:** one header and one footer in the browser. **Remaining:** see item 17.

### 12. Vague "payment failed" message — Low
- **Root cause:** the message reads the order's description, which was never saved. **Files:** `src/lib/lms/server/gateway.ts`. **Verification:** existing notification tests and code review. **Remaining:** orders created earlier keep the generic text.

### 13. Security headers — Low
- **Files:** `next.config.ts`. **Fix:** `X-Content-Type-Options`, `Referrer-Policy` and `X-Frame-Options: SAMEORIGIN`, leaving out Firebase's sign-in helper pages, which must be framed.
- **Verification:** headers seen on public and protected pages. **Remaining:** Google sign-in needs a real account, so check it on the preview deployment. A full Content-Security-Policy is a separate project.

### 14. Two failing tests — Low
- `class-billing` compared a simulated December deadline with the real clock, so it began failing after 3 December 2026. The clock is now pinned inside the window; the assertion is unchanged.
- `notifications-audit` built a file path that breaks on Windows and in folders with spaces.

## 4. Open issues (not changed)

| # | Issue | Severity | Detail and suggestion |
| --- | --- | --- | --- |
| 15 | Webhook answers 500 for a payment whose order this website did not create | Low | Razorpay retries it repeatedly. An existing test requires this, so it was left. It matters only if the Razorpay account is shared with another product. |
| 16 | No rate limit on guest registration | Medium | The form can be submitted repeatedly by a script. Suggest a Vercel firewall rule or App Check. |
| 17 | Unknown course pages answer HTTP 200 | Low | A result of streaming. Visitors see "not found" and the page is marked `noindex`. |
| 18 | Course lesson media use public Cloudinary addresses | Medium | Anyone given the link can open the file, even after access is revoked. Authenticated delivery needs a migration of existing files. |
| 19 | Some teacher pages read whole collections | Low | Classes, submissions and registrations. Fine at present size; add paging as records grow. |
| 20 | Clearing a batch's Meet link leaves the old link on scheduled classes | Low | Changing it to a new link does update them. |
| 21 | No "confirm password" field on registration | Low | There is a show/hide button instead. Validation, short passwords and duplicate emails were tested and give clear messages. |
| 22 | README is out of date | Low | It does not describe the current features. |
| 23 | Assign-to-batch list shows learners but not remaining seats | Low | Full batches are refused on saving. Showing "3 of 10" would help. |

## 5. Security

Verified by request or test: guests get 401 and students 403 on every teacher API; students and forged cookies receive no teacher data; cross-site session requests are refused (403); two teachers competing for the last seat cannot overbook.

Confirmed by code review: roles come from the server; browser writes are denied by the rules; payment amount, order, mode and signature are checked and duplicates are harmless; the cron secret is compared in constant time; uploads are signed and re-checked; redirects cannot leave the site; password reset does not reveal whether an account exists. No secrets were found in client code, and no environment variable was changed.

## 6. Performance

- Public pages are prerendered and the catalogue is cached with precise refreshes. Student pages are deliberately not cached.
- The service worker stores only static assets, never pages or student data.
- The main future cost is item 19, plus one lesson query per course on the student overview.
- No page-speed measurement was made: development mode is not representative. Measure the preview deployment with Lighthouse.

## 7. User experience recommendations

- **Prospective student:** the enrolment form is long. Split it into class type, learner and contact steps. Keep live seats prominent.
- **Course discovery:** the homepage list is fine for a few courses; add filters when there are more.
- **Registered student:** when access is paused, put a "Pay now" button in the banner itself, and make "Continue Learning" open the exact lesson.
- **Teacher:** show remaining seats when assigning (item 23) and paid registrations awaiting action first. Move "Packages (legacy)" out of the main menu when no longer used.
- **Mobile:** layouts fit. Test real phones for recording and the installed app.

## 8. Tests

| Check | Before | After |
| --- | --- | --- |
| `npm run lint` | 0 errors, 2 warnings | 0 errors, the same 2 warnings (unused variables) |
| `npx tsc --noEmit` | Pass | Pass |
| `npm run test` | 417 of 417 | 420 of 420 |
| Emulator tests | 154 of 156 | 163 of 163 |
| `npm run build` | Pass | Pass |

The emulator files were run in three groups on separate emulators rather than with the single `npm run test:emulator` command. In the final run, `notifications-audit` ended once after 4 seconds without an error message while the computer was almost out of memory. It passed in two immediate reruns; the cause was not established, so watch for it in CI.

New tests: `tests/emulator/audit-regressions.emulator.test.mjs` (revocation, batch choice, last-seat race, renamed course), now part of `npm run test:emulator`, and `tests/unit/sign-in-destination.test.mjs`.

Local setup note: on the audit computer `JAVA_HOME` pointed to a folder that does not exist, and the emulators needed `-Djdk.net.unixdomain.tmpdir` set to a folder outside `AppData`. Both were set only for the test runs.

## 9. Incomplete features and manual steps

1. Deploy `firestore.rules` (issue 4) after review.
2. On the preview deployment, check Google sign-in, email delivery, media upload and playback, and a Razorpay **Test Mode** payment. None could be tested locally.
3. Web push is prepared in the service worker, but nothing sends it.
4. The local branch `fix/admin-controlled-batch-allocation` holds a wider version of batch allocation that overlaps issues 5 and 8. It was not merged; decide whether it is still wanted.

## 10. Recommended next phases

1. Merge and deploy this work, then do the manual steps above.
2. Guest registration rate limiting (16) and authenticated lesson media (18).
3. Step-by-step enrolment form and dashboard improvements (section 7).
4. Paging for growing lists (19) and browser tests in CI.
5. Upgrade to the next major `firebase-admin` as its own change.
