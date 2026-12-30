# Lesson media and practice recordings: access plan

**Status: proposal. Nothing here is implemented, and no file has been moved, changed or deleted.** It needs your approval first (see [Decisions](#decisions-needed)).

## The problem

Three kinds of file go to Cloudinary. Two of them are public to anyone who has the address, signed in or not.

| Files | Folder | Delivery today | Who can open the address |
|---|---|---|---|
| Lesson videos, audio, PDFs, images, documents | `courses/{courseId}/resources/` | `upload` (public) | Anyone, for ever |
| **Students' practice recordings, including children's audio and video** | `submissions/{studentId}/` | `upload` (public) | Anyone, for ever |
| Batch learning materials | `batches/{batchId}/materials/` | `authenticated` (signed) | Anyone with the signed address; it does not expire |
| Course thumbnails and covers | `courses/{courseId}/thumbnails/`, `covers/` | `upload` (public) | Everyone, by design (public website) |

The pages that show these files do check access. Lessons need an active enrolment, no billing suspension and a published course; the teacher pages need the teacher role. The weakness is the address itself: once copied, it works without the site, and revoking or suspending a student does not stop it. The addresses contain a random id, so they cannot be guessed, but they can be shared or leaked.

**The practice recordings are the most sensitive files and should go first.**

## What Cloudinary offers

| Option | Expires? | Cost and limits | Use |
|---|---|---|---|
| Signed address for an `authenticated` file | No. Cloudinary itself warns that it "doesn't prevent link sharing" | Included; served from the fast network | Lessons, batch materials |
| Time-limited download address (`expires_at`) | Yes | Included, but not cached and billed at twice the bandwidth; Cloudinary advises against embedding it in pages | Practice recordings (few viewers, most sensitive) |
| Token or cookie access | Yes | Paid premium feature | Best for lessons, if the plan allows it |
| Sending files through our own server | Yes | Vercel bandwidth and time limits; up to 100 MB per video | Not recommended |

Sources: [Cloudinary media access](https://cloudinary.com/documentation/control_access_to_media), [upload API](https://cloudinary.com/documentation/image_upload_api_reference).

## Proposed design

Pages stop carrying Cloudinary addresses. They carry an address on our own site, which checks access on **every** request and then redirects:

```
/api/media/lesson/{lessonId}/{resourceId}
/api/media/submission/{submissionId}/{attemptNumber}
/api/media/material/{materialId}
```

Each route finds the file from the database record. It never accepts a Cloudinary id or address from the browser.

| Viewer | Lesson resource | Practice recording | Batch material |
|---|---|---|---|
| Signed out | Refused | Refused | Refused |
| Student | Active enrolment, no suspension, published or archived course (`getStudentCourseAccess`) | Only their own | Active member of that batch, not revoked, not suspended, material published |
| Revoked or suspended student | Refused | Own recordings: see decision 2 | Refused |
| Teacher (the academy administrator role) | Allowed | Allowed | Allowed |

Rules for the routes:

- Refusals return the same "not found" answer whether the file is missing or forbidden.
- `Cache-Control: private, no-store` and `X-Robots-Tag: noindex` on every answer. The service worker must keep ignoring these routes.
- Lessons and batch materials redirect to a signed address. Practice recordings redirect to a time-limited one (suggested: 10 minutes).
- Opening a child's recording as a teacher is written to the audit log.
- If an address leaks, a teacher action can move the file to a new id, which stops the old address.

**What this does not do:** an approved viewer can still save or record what they play. And a signed lesson address copied from the browser's network tools keeps working until the file is moved, unless the premium token option is used. This is access control, not copy protection.

### Points to prove in a trial first

1. Seeking in long videos and Safari/iPhone playback through a redirect to a time-limited address. If a link expires mid-play, the player must ask for a new one.
2. PDFs: Cloudinary accounts can block PDF delivery by setting. Check inline viewing and download.
3. Lesson images use Next.js image optimisation, which only allows public Cloudinary addresses and caches results publicly. Protected images must bypass it (`unoptimized`).
4. Which Cloudinary plan the academy has, and its storage and bandwidth room.

## Migration

Each step can stop safely. Current lessons keep working throughout, because the code reads both old and new records.

| Step | What happens | Changes production? | Undo |
|---|---|---|---|
| 0. Prepare | Turn on Cloudinary automatic backup (off by default) and run the backup of existing files. Export the `lessons` and `submissions` collections. | Settings only | – |
| 1. Inventory | Read-only script: list every file and record; report orphans, missing files, sizes and expected cost | No | – |
| 2. Code | Add the routes. Records gain `delivery: "upload" \| "authenticated"`; missing means `upload`. All pages use the new routes. | Deploy | Redeploy the previous version |
| 3. New uploads | New recordings, then new lesson files, are uploaded as `authenticated` | Deploy | Turn the setting off; both kinds stay readable |
| 4. Copy recordings | For each old file: **copy** it to a new `authenticated` file, check size and format, then update the record and keep the old id in `previousPublicId` | Yes, needs approval | Point the record back to `previousPublicId` |
| 5. Copy lesson files | The same, one course at a time, starting with a small one | Yes, needs approval | The same |
| 6. Watch | At least 30 days: failed plays, support messages, bandwidth | No | – |
| 7. Remove the public originals | Only after a separate written approval, with backups checked | **Deletes files** | Restore from Cloudinary backup |

- **Copy, not rename.** Cloudinary can switch a file's type in place with one call, but the old address breaks at that moment, and a failure between the file and the record breaks the lesson. Copying needs extra storage for a while and can be undone at any point.
- **The protection is complete only after step 7.** Until then, the old public addresses still work.
- The script must support a dry run, resume after stopping, skip files already done, and limit its speed. Its default must be the dry run.
- After step 7, old addresses can stay in Cloudinary's caches for a while unless the removal also asks for cache invalidation.

### Rollback triggers

Stop and go back one step if: any lesson file fails to open for an enrolled student; more than 1% of plays fail; any viewer sees a file they should not; or bandwidth goes above the plan's limit.

### Tests required before step 4

- Route tests for every row of the viewer table, including a student asking for another student's recording and a lesson id paired with another course's resource.
- Access ends straight after revoking, suspending, and removing from a batch, and returns after restoring.
- An unsigned address of an `authenticated` file is refused by Cloudinary (needs a real test account).
- Playback and seeking on Chrome, Android, iPhone and the installed app.
- Migration script: dry run, stop and resume, and rollback on a copy of the data.

## Decisions needed

1. **Approve the order**: practice recordings first, then lessons. *Recommended: yes.*
2. **Should a revoked or suspended student still open their own past recordings?** Today they can see their own submissions page. *Recommended: yes, own recordings only.*
3. **How long are children's recordings kept?** There is no limit today. *Recommended: set a period and tell parents; the academy should confirm what the law requires.*
4. **Cloudinary plan**: is token access included, or worth paying for on lesson videos?
5. **Temporary storage** for copies, roughly the size of all existing files (step 1 gives the number).
