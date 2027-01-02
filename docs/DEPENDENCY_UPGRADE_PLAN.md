# Dependency upgrade plan: Firebase Admin 14

**No package was upgraded.** The trial below ran in a throwaway copy of PR 28's code.

## The eight findings

After PR 28, `npm audit` reports 8 moderate findings. They are one problem seen from eight places.

| Root cause | [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq): `uuid` below 11.1.1 does not check the size of a buffer the caller passes to its v3, v5 or v6 functions |
|---|---|
| Reported on | `uuid`, `gaxios`, `teeny-request`, `retry-request`, `google-gax`, `@google-cloud/storage`, `@google-cloud/firestore`, `firebase-admin` |
| Path | `firebase-admin` 13.10 → Google Cloud libraries → `uuid` 9.0.1 |
| Fixed in | `firebase-admin` above 14.3.0 (14.7.0 today) |

**Risk here: low.** The site's own code never calls `uuid`; only Google's libraries do, on the server. No visitor input was found reaching those functions, but the libraries' own code was not checked line by line. This is maintenance, not an emergency.

`npm audit fix --force` is not advised: it jumps major versions without testing.

## What changes

| Package | Now | After | Breaking changes | Effect here |
|---|---|---|---|---|
| `firebase-admin` | 13.10.0 | 14.7.0 | [Version 14.0](https://github.com/firebase/firebase-admin-node/releases/tag/v14.0.0): Node 22 or later; old `admin.firestore()` style removed; Instance ID and old messaging types removed; new error handling | See below |
| `@google-cloud/firestore` | 7.11.6 | 9.4.1 | 8.0: stricter types for writes. 9.0: Node 22 or later | Types compile |
| `@google-cloud/storage` | 7.22.0 | 8.4.0 | Major version | Not used: files are on Cloudinary |

### Compatibility with this project

| Check | Result |
|---|---|
| Node version | `package.json` requires 22 or later. **Check the Vercel project's Node setting as well** |
| Import style | Only `firebase-admin/app`, `/auth` and `/firestore`. The removed old style is not used |
| Removed services | Instance ID, messaging and storage are not used |
| Error handling | The code checks `auth/user-not-found`, `auth/uid-already-exists`, `auth/email-already-exists`, and Firestore's code 6 (already exists). These decide whether a paying guest gets one account or a duplicate, so they matter most |
| Global `FirebaseFirestore` types | Used in 4 files; they still compile |
| Next.js | Treats `firebase-admin` as an external server package; no setting needed |
| Scripts | `set-role`, `reconcile-payments` and `seed-emulator` use the same imports; run each once |

## Trial result

PR 28's code with only `firebase-admin` changed to 14.7.0, and **no source changes**:

| Check | Result |
|---|---|
| `npm audit` | **0 findings** (was 8) |
| TypeScript and lint | Pass, same 2 old warnings |
| Unit tests | 420 of 420 |
| Emulator tests (accounts, sessions, payments, batches, rules) | 163 of 163 |
| Production build | Pass |

The emulators do not check everything. **Not tested:** real Google credentials, real session cookies, revoked sessions, or running on Vercel.

## Plan

Do this on its own, after PR 28 and the rate-limiting work are live, so any problem has one possible cause.

1. Branch `chore/firebase-admin-14` from the updated `main`.
2. `npm install firebase-admin@14.7.0`, or the newest 14.x. Only `package.json` and the lock file should change. Check that the lock file still lists the Linux packages Vercel needs, since it is made on Windows.
3. Run lint, types, unit tests, emulator tests and build.
4. On the Vercel preview, **with a test Firebase project**, check:
   - password and Google sign-in, sign-out, and a session ended by an administrator
   - a guest registration with a test payment creates **one** account and one invitation
   - the same with an email that already has an account
   - teacher pages, a batch assignment, and the scheduled billing job
   - the `[auth]` and `[lms]` log lines still show error codes
5. Merge at a quiet time, not on the last day of the month when invoices are created.
6. Watch the logs for 48 hours: sign-in errors, account creation, the daily job, and start-up time.

**Undo:** redeploy the previous version in Vercel, then revert the pull request. The upgrade changes no data.

**Stop if** any error code above changes, or sign-in or account creation fails on the preview.
