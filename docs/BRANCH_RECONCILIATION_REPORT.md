# Batch allocation branch: comparison with PR 28

**Both branches are untouched.** The comparison used simulated merges that change no files or branches.

| | Batch branch | Audit branch (PR 28) |
|---|---|---|
| Name | `fix/admin-controlled-batch-allocation` | `feature/complete-website-audit` |
| Work | One commit, `993e30d`, 5 December 2026 | One commit, `c9c973e` |
| Size | 30 files, +1020 / −266 | See PR 28 |
| Position | 1 ahead, 26 behind `main` | Up to date with `main` |
| Backup | **This computer only; never pushed** | On GitHub |

Uncommitted work: none in this folder, and there are no stashes.

> **First step, whatever you decide:** push the batch branch as a backup. It exists in one place only.

## What the batch branch does

Students stop choosing or reserving batches. They see timings and seats left, and the academy assigns every paid registration. It adds an "Awaiting batch allocation" list, a seat count that also counts member records (so a wrong counter cannot overbook), a refreshed public timings list, and a public address, `GET /api/public/batches/[slug]`.

## What overlaps

| Topic | Already on `main` or in PR 28 | Only in the batch branch |
|---|---|---|
| Batch picker | Hidden on `main` (`184094b`); PR 28 ignores a batch id sent by hand | Removes the feature completely |
| Automatic placement after payment | Still runs for old registrations with a stored batch | Removed |
| Public seat count after assigning | Fixed in PR 28 | The same fix, done separately |
| "Up to 5 learners" text | Fixed in PR 28 | The same goal, other wording |
| Preferred days and times for batch classes | Still asked | No longer asked |
| Counting members when checking seats | – | Yes |
| Waiting list, transfer dialog, live timings | – | Yes |

## Conflicts

Merging the batch branch into PR 28 conflicts in 6 files:

| File | Risk | What to keep |
|---|---|---|
| `src/lib/lms/server/gateway.ts` | **High** | Remove `autoAssignBatchAfterPayment`, **keep `syncRegistrationAfterPayment`** |
| `src/app/(account)/teacher/payment-actions.ts` | **High** | The same |
| `src/lib/lms/server/guest-enrolment.ts` | **High** | The same, after an account is linked |
| `src/components/lms/student/registration-form.tsx` | Medium | PR 28's error focus **and** the new timings section |
| `src/components/lms/teacher/batch-controls.tsx` | Low | One sentence of help text |
| `package.json` | Low | The full list of emulator test files |

`main` alone conflicts in 4 of these. The rate-limiting branch adds no conflicts beyond `main`'s.

### The main danger

The batch branch was made **before** `syncRegistrationAfterPayment` existed (`983f264`, "Apply verified registration payments to batch billing accounts"). In three files, its side of the conflict is an empty block. **Choosing "accept theirs" would silently remove that call**, and students who paid could be shown as unpaid and blocked from class. Only the automatic *placement* should go.

These files merge without a warning but still need reading, because both sides changed them: `batches.ts`, `registrations.ts`, `registration-actions.ts` (it may refresh the seat cache twice), `faq.ts`, `content.ts`, `enrolment-options.ts`, `course-fees.tsx`, `class-billing.emulator.test.mjs`.

PR 28's test "a batch id cannot stand in for the preferred days and times" expects those fields to be required. The batch branch stops asking for them, so that test must change **on purpose**, as a product decision.

The new public address should also be checked for load: it has no limit of its own.

## Recommended order

1. Push `fix/admin-controlled-batch-allocation` as a backup.
2. Merge PR 28, then the rate-limiting pull request.
3. Make a **new** branch from the updated `main` and bring `993e30d` in with `git cherry-pick`, solving the six files as above. Keep the original branch until it is live.
4. Add the branch's own test file, `admin-batch-allocation.emulator.test.mjs`, to the `test:emulator` list, and run everything.
5. Test by hand: a paid guest, a paid signed-in student, a manual payment, and a student with an existing account. Each must show as **paid** and as **waiting for a batch**, then get access once assigned.

Before step 3, please confirm the product decision: **students never choose a batch, and batch students are no longer asked for preferred days and times.**
