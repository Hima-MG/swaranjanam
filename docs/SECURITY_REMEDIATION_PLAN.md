# Security remediation plan

Follow-up to the website audit ([PR 28](https://github.com/Hima-MG/swaranjanam/pull/28)). Nothing here was tested against production, live payments or real files.

| Phase | Result | Document |
|---|---|---|
| 1. Review of PR 28 | Done; two small gaps found, listed below | This page |
| 2. Guest registration limit | **Built and tested**, not deployed | This page |
| 3. Lesson media | Plan only, needs your decisions | [Media plan](MEDIA_ACCESS_MIGRATION_PLAN.md) |
| 4. Firestore rules | Checklist ready, not deployed | [Rules checklist](FIRESTORE_RULES_DEPLOYMENT_CHECKLIST.md) |
| 5. Firebase Admin 14 | Plan and trial, not upgraded | [Upgrade plan](DEPENDENCY_UPGRADE_PLAN.md) |
| 6. Batch branch | Compared, not merged | [Branch report](BRANCH_RECONCILIATION_REPORT.md) |

## 1. Review of PR 28

The fixes are sound and add no new access. What remains:

| # | Item | Severity | Next step |
|---|---|---|---|
| A | **Practice recordings, including children's, are public to anyone with the address.** The audit listed lesson files only | High | Media plan, first in line |
| B | Lesson files are public to anyone with the address | Medium | Media plan |
| C | The new rule for revoked students is not live until somebody publishes it | Medium | Rules checklist |
| D | A revoked student's Meet link is hidden through their billing account. A class record with **no** billing account (older or one-off classes) is not covered | Low–Medium | Small fix after PR 28 is merged: also check the class's course. First check whether such records exist |
| E | Reminders and "new material" notices still go to revoked students. They hold titles and times, no links | Low | The same small fix |
| F | Eight moderate dependency findings | Low here | Upgrade plan |
| G | A payment message for an unknown order returns an error, so Razorpay retries it. A test requires this on purpose | Low | Decide with the payment work |

**Validation still open** (from the audit report): preferred-day checkboxes and the testimonial form's course list are not outlined when wrong; password sign-up has no second password box.

**Dependency updates:** lint, types, all tests and the build pass with PR 28's versions. The largest change is `firebase` 13.0 → 13.5, used for sign-in and the live notification bell. **Google sign-in was not tested**, so check it on the preview, including the installed iPhone app.

**Tests that do not exist yet:** Google sign-in; a real Razorpay test payment from form to receipt; a real Cloudinary upload and playback; real email delivery; any automatic test run on GitHub (there is no workflow, so tests only run when somebody runs them).

## 2. Guest registration limit

### How it works

Each submission of the public registration form is counted **on the server, before any other work**.

| Limit | Allowed | Stops |
|---|---|---|
| Per internet connection | 20 in 15 minutes, and 100 in 24 hours | A script sending the form again and again |
| Per email address | 10 in 1 hour | Many connections attacking one email |

- **Changing the form does not help.** The connection limit ignores the name, email, course and cookies. Submissions that fail validation count too.
- **The connection address cannot be faked on Vercel.** [Vercel overwrites the header](https://vercel.com/docs/headers/request-headers) to prevent it. Outside Vercel the header is ignored, so only the email limit applies there. For newer (IPv6) addresses, the whole home network counts as one.
- **Parallel requests cannot slip past**, because reading and counting is one database transaction.
- **The visitor sees:** "We have received too many registration attempts. Please wait about 12 minutes and try again, or contact the academy on WhatsApp at … and we will help you enrol." Refused attempts are not counted, so waiting always works.
- **Privacy:** only scrambled (keyed hash) values are stored, never an address or email. The existing daily job deletes expired counters.
- **Works on Vercel** with the current Firestore database: no new service, account, setting or cost beyond a few database operations per submission.

Payment steps are **not** limited, so nobody is stopped while paying. They already need the browser's own registration cookie, and repeated clicks reuse the same Razorpay order.

Code: `src/lib/lms/rate-limit.ts` (limits), `src/lib/lms/server/rate-limit.ts` (counting), called from `src/app/(public)/enrol/actions.ts`.

### Known limits

- Many people share one address on some mobile networks, schools and events. For a workshop with mass sign-up from one Wi-Fi, raise the numbers first. They are in one place, `GUEST_REGISTRATION_LIMITS`.
- Somebody could use up the limit for another person's email and block that email for up to an hour. The message gives the WhatsApp number. Without this limit, they could overwrite that person's unpaid registration instead.
- An attacker with very many addresses can still send registrations. The next layer is Vercel's firewall.

### Recommended extra layer (manual, in Vercel)

Vercel's firewall stops floods before they reach the website or database. [One rate-limit rule is included on the free plan](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting).

1. Vercel → project → **Firewall** → **Configure** → new rule.
2. If **Request path** starts with `/enrol/` **and** **Method** equals `POST`.
3. Then **Rate limit**: fixed window, 10 minutes, 60 requests, by IP address.
4. Start with the **Log** action. After a week without real visitors in the log, change it to refuse.

Set it higher than the website's own limit, because payment steps use the same address.

### Going live and back

Deploying the code is enough. To undo it, revert the pull request; leftover counters are harmless.

## 3. Order of work

1. Test Google sign-in on PR 28's preview, then merge PR 28.
2. Publish the Firestore rules with the checklist.
3. Merge the rate-limiting pull request. It merges cleanly with PR 28 in either order.
4. Add the Vercel firewall rule in log mode.
5. Decide on the media plan; protect practice recordings first.
6. Bring in the batch allocation branch as described in its report.
7. Upgrade Firebase Admin on its own.
8. Fix items D and E, and add an automatic test run on GitHub.

## 4. Tests

| Check | This branch alone | Together with PR 28 |
|---|---|---|
| Lint | 0 errors, 2 old warnings | The same |
| TypeScript | Pass | Pass |
| Unit tests | 422 of 422 | 425 of 425 |
| Emulator tests | 161 of 163 | **170 of 170** |
| Production build | Pass, on the second run | Pass |

- **The 2 failures are already on `main`** and are fixed in PR 28: "no restriction during the 3-day window…" and "API keys stay server-side…". They are not repeated here.
- **The first build stopped after compiling** because `main` still uses Next.js 16.4.3, which has a known security vulnerability. PR 28 moves to the patched 16.4.6. This is a good reason to merge PR 28 first.
- "Together" was a local test merge that was never pushed. The emulator files ran in three groups on separate emulators, not with the single `npm run test:emulator` command.
- 12 tests are new: 5 for the rules of the limit and 7 through the real registration action.
- In the real form, on local emulators, the message appears, changing the email does not avoid it, and what the visitor typed is kept.
- **Not tested:** the limit on Vercel itself. On the preview, send the form once and check that three `rateLimits` records appear in that environment's database (with only one, the connection address is not being read).

The new emulator test runs automatically after `npm run test:emulator` succeeds (`posttest:emulator`). It is separate only to avoid a conflict with PR 28 in `package.json`; add it to the main list once both are merged.
