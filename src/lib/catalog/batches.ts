import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { publicBatchesForCourse, type PublicBatch } from "@/lib/lms/server/batches";

// Public batch timings and seat counts for the course and enrolment pages.
// Source of truth: Batch Management (an active batch of this course). Teacher
// mutations that change batches (create/update/delete, add/remove/transfer a
// member) call updateTag(BATCHES_TAG), so a new or changed batch appears on
// the public website without a deployment.

export const BATCHES_TAG = "catalog-batches";

export type { PublicBatch };

/** A course's active batches (schedule + seats left), or [] on failure or for an invalid id. */
export async function getPublicBatches(courseId: string): Promise<PublicBatch[]> {
  "use cache";
  cacheTag(BATCHES_TAG);
  try {
    const batches = await publicBatchesForCourse(courseId);
    cacheLife("minutes");
    return batches;
  } catch (error) {
    console.error("[catalog] getPublicBatches failed:", (error as Error)?.name, (error as Error)?.message);
    cacheLife("seconds");
    return [];
  }
}
