# Firestore rules: deployment checklist

**The rules have not been deployed.** Merging or deploying the website on Vercel does not publish them; it is a separate manual step.

## What changed

The change is in [PR 28](https://github.com/Hima-MG/swaranjanam/pull/28). The rate-limiting branch does **not** change `firestore.rules`.

| | |
|---|---|
| New function | `revokedEnrollment(courseId)`: true when `enrollments/{courseId}_{uid}` exists with status `revoked` |
| New condition | `&& !revokedEnrollment(resource.data.courseId)` on the student part of `batchMaterials` → `allow get` |
| Effect | A student whose enrolment was revoked can no longer read a batch material's record directly from Firestore |
| Direction | Stricter only. Nothing that was refused becomes allowed |

### Collections

| Collection | Effect |
|---|---|
| `batchMaterials` | Student `get` is stricter. Teacher access, the `list` ban and the write ban are unchanged |
| `enrollments` | Read by the new rule; its own access is unchanged |
| `rateLimits` (new, from the rate-limiting branch) | No rule needed: the existing catch-all refuses all browser access. Tested |
| All others | Unchanged |

The website reads batch materials through the server, not the browser. So **either order is safe** for rules and website, and no page depends on the new rule. Until it is published, the website already blocks revoked students, but a direct database request by such a student would still return the material's record (title, description, link or video id, but no file address).

No index or data change is needed.

## Before

- [ ] PR 28 is approved and merged, and you are on that exact version of `main`.
- [ ] `git diff 1e584db -- firestore.rules` shows only the change above.
- [ ] Tests pass locally (Java 21 or later): `npm run test:emulator`. The ones that matter here:
  - `audit-regressions`: a revoked student is refused, and reading works again after restoring
  - `batch-materials`: non-members, drafts, suspended students, listing and writing are refused
  - `class-billing`: suspension pauses course and lesson reads
  - `guest-rate-limit`: browsers cannot read or delete the counters (rate-limiting branch)
- [ ] In the Firebase console, open **Firestore Database → Rules** for the production project. Copy the current text to a dated file. **Compare it with `git show 1e584db:firestore.rules`.** If they differ, stop: somebody edited production by hand, and that change would be lost.
- [ ] You know the production project id. The repository has no default project on purpose, so it must be typed each time.

## Deploy (manual)

Check the file compiles, without publishing:

```powershell
npx firebase-tools deploy --only firestore:rules --project YOUR_PROJECT_ID --dry-run
```

Publish. **This changes production**:

```powershell
npx firebase-tools deploy --only firestore:rules --project YOUR_PROJECT_ID
```

Always keep `--only firestore:rules`. Pasting the file into the console and choosing **Publish** does the same.

## After

Rules can take a few minutes to reach everyone. Use test accounts, not real students.

- [ ] The console shows the new rules and time.
- [ ] Rules Playground (Firestore → Rules), `get` on a published `batchMaterials` document:

| Signed in as | Expected |
|---|---|
| Active member of the batch, enrolment active | Allowed |
| Active member, enrolment `revoked` | **Refused** |
| Student who is not in the batch | Refused |
| Teacher (`role: "teacher"` claim) | Allowed |
| Signed out | Refused |

- [ ] On the website: a test student sees their lessons, batch materials and live notification bell.
- [ ] Revoke that test student: materials and Meet link disappear. Restore: they return.
- [ ] For 24 hours, watch **Firestore → Usage** for an unusual rise in refused requests.

## Undo

In the console, **Firestore → Rules** lists earlier versions; choose the previous one and publish it. Or publish the dated copy saved above. This brings back the gap for revoked students, but changes no data.
