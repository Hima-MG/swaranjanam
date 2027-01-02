"use server";

import { refresh, updateTag } from "next/cache";

import { BATCHES_TAG } from "@/lib/catalog/batches";
import { requireActionUser, runAction } from "@/lib/lms/server/access";
import { writeAudit } from "@/lib/lms/server/audit";
import { assignRegistrationToBatch, confirmIndividualSchedule, confirmProgrammeRegistration, updateIndividualSchedule } from "@/lib/lms/server/registrations";
import type { ActionResult } from "@/lib/lms/types";
import { notifyBatchAssigned, notifyIndividualSchedule, notifyProgrammeConfirmed } from "@/lib/notifications/events";

// Teacher (academy administrator) actions on website registrations. All checks
// run on the server inside transactions (lib/lms/server/registrations.ts and
// lib/lms/server/batches.ts): verified initial payment, matching course,
// active batch, capacity, schedule conflicts and duplicate assignment.

export async function assignToBatch(registrationId: unknown, batchId: unknown): Promise<ActionResult> {
  return runAction("assignToBatch", async () => {
    const user = await requireActionUser("teacher");
    const result = await assignRegistrationToBatch(user, registrationId, batchId);
    await writeAudit(user, {
      action: "registration.assign",
      targetType: "registration",
      targetId: String(registrationId),
      summary: `Assigned registration ${String(registrationId)} to batch "${result.batchName}"`,
    });
    await notifyBatchAssigned({ studentId: result.studentId, batchId: String(batchId) });
    // A seat was taken: the public batch timings show the new count straight away.
    updateTag(BATCHES_TAG);
    refresh();
    return null;
  });
}

/** Special Programme: the academy verifies the paid registration, which opens the programme to the student. */
export async function confirmProgramme(registrationId: unknown): Promise<ActionResult> {
  return runAction("confirmProgramme", async () => {
    const user = await requireActionUser("teacher");
    const result = await confirmProgrammeRegistration(user, registrationId);
    await writeAudit(user, {
      action: "registration.confirm",
      targetType: "registration",
      targetId: String(registrationId),
      summary: `Confirmed programme registration ${String(registrationId)} for "${result.courseTitle}"`,
    });
    await notifyProgrammeConfirmed(String(registrationId));
    refresh();
    return null;
  });
}

export async function confirmSchedule(registrationId: unknown, input: { days: unknown; start: unknown; end: unknown; note: unknown; teacherId?: unknown }): Promise<ActionResult> {
  return runAction("confirmSchedule", async () => {
    const user = await requireActionUser("teacher");
    const result = await confirmIndividualSchedule(user, registrationId, input);
    await writeAudit(user, {
      action: "registration.schedule",
      targetType: "registration",
      targetId: String(registrationId),
      summary: `Confirmed individual schedule: ${result.schedule}`,
    });
    await notifyIndividualSchedule(String(registrationId), "confirmed");
    refresh();
    return null;
  });
}

export async function changeSchedule(registrationId: unknown, input: { days: unknown; start: unknown; end: unknown; note: unknown; teacherId?: unknown }): Promise<ActionResult> {
  return runAction("changeSchedule", async () => {
    const user = await requireActionUser("teacher");
    const result = await updateIndividualSchedule(user, registrationId, input);
    await writeAudit(user, {
      action: "registration.reschedule",
      targetType: "registration",
      targetId: String(registrationId),
      summary: `Changed individual schedule: ${result.previous ?? "—"} → ${result.schedule}`,
    });
    if (result.previous !== result.schedule) await notifyIndividualSchedule(String(registrationId), "changed", result.previous || null);
    refresh();
    return null;
  });
}
