"use server";

import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { refresh } from "next/cache";

import {
  creditLedgerId,
  creditsAvailableToSchedule,
  outcomeCredit,
  schedulingBlock,
  statusAfterConsumption,
} from "@/lib/lms/billing";
import { writeAudit } from "@/lib/lms/server/audit";
import { AccessError, requireActionUser, runAction } from "@/lib/lms/server/access";
import { legacyPackageBlock } from "@/lib/lms/legacy-packages";
import { historyEntry, mapPackage } from "@/lib/lms/server/billing";
import {
  applyClassCharge,
  applySessionCancel,
  evaluateSuspension,
  issueDueMonthlyInvoices,
  mapAccount,
  prepareClassCharge,
  prepareSessionCancel,
  readSessionCharge,
  type ChargePlan,
  type SessionCancelPlan,
} from "@/lib/lms/server/class-billing";
import { mapLiveClass, sessionSiblings } from "@/lib/lms/server/classes";
import { col, db } from "@/lib/lms/server/db";
import { notifyClassCancelled, notifyClassRescheduled, notifyClassScheduled, notifyRecordingAvailable } from "@/lib/notifications/events";
import { saveClassRecording } from "@/lib/lms/server/recordings";
import { assertStudent } from "@/lib/lms/server/students";
import {
  ACADEMY_TIME_ZONE,
  ATTENDANCE_VALUES,
  formatClassTime,
  normalizeMeetUrl,
  parseClassTimes,
  type Attendance,
  type LiveClassRecord,
} from "@/lib/lms/classes";
import type { ActionResult } from "@/lib/lms/types";
import { cleanText, isValidId } from "@/lib/lms/validation";

// Teacher-only live-class actions. Every action re-verifies the teacher
// session (requireActionUser), validates all input on the server and is
// recorded in the audit log. Students have no action that can create, edit,
// cancel or reschedule a class.
//
// Package credits (optional per class):
//  * A class may use a package. A pair package creates ONE record per learner
//    (separate attendance and history) sharing a sessionKey and Meet link.
//  * Scheduling is blocked when the package has no free credits.
//  * Recording an Attended/Absent outcome consumes one credit per package
//    session through an idempotent ledger entry (creditLedger/{package}_{session})
//    written in the same transaction, so re-recording, retries and the second
//    learner of a pair never consume another credit.
//  * Cancelling (always by the academy here) consumes nothing; the credit
//    stays available, so the class carries forward.

export interface ClassInput {
  studentId: unknown;
  title: unknown;
  date: unknown;
  startTime: unknown;
  endTime: unknown;
  meetUrl: unknown;
  notes: unknown;
  /** Optional: the package whose credits this class uses. */
  packageId?: unknown;
  /** Optional: the learner's INDIVIDUAL billing account (class-based billing). Not combinable with a package. */
  billingAccountId?: unknown;
}

function parseCommon(input: ClassInput) {
  const errors: Record<string, string> = {};
  const title = cleanText(input?.title, 120);
  if (!title) errors.title = "Enter a class title or subject.";
  const meetUrl = normalizeMeetUrl(input?.meetUrl);
  if (!meetUrl) errors.meetUrl = "Enter a Google Meet link like https://meet.google.com/abc-defg-hij";
  const notes = cleanText(input?.notes, 1000) || null;
  return { title, meetUrl, notes, errors };
}

export async function scheduleClass(input: ClassInput): Promise<ActionResult<{ classId: string }>> {
  return runAction("scheduleClass", async () => {
    const user = await requireActionUser("teacher");
    const common = parseCommon(input);
    const times = parseClassTimes(input, Date.now());
    const errors = { ...common.errors, ...(times.ok ? {} : times.errors) };
    if (Object.keys(errors).length || !times.ok) throw new AccessError("Please fix the highlighted fields.", errors);

    const base = {
      title: common.title,
      startAt: Timestamp.fromDate(times.start),
      endAt: Timestamp.fromDate(times.end),
      timeZone: ACADEMY_TIME_ZONE,
      date: times.date,
      startTime: times.startTime,
      endTime: times.endTime,
      meetUrl: common.meetUrl,
      notes: common.notes,
      status: "scheduled",
      cancelledAt: null,
      cancelledBy: null,
      cancelReason: null,
      attendance: null,
      outcomeNote: null,
      outcomeRecordedAt: null,
      recordingVideoId: null,
      outcomeRecordedBy: null,
      createdBy: user.uid,
      createdByEmail: user.email,
      createdAt: FieldValue.serverTimestamp(),
      updatedBy: user.uid,
      updatedByEmail: user.email,
      updatedAt: FieldValue.serverTimestamp(),
      history: [{ at: Timestamp.now(), by: user.uid, change: `Scheduled for ${times.date} ${times.startTime}–${times.endTime} IST` }],
    };

    // --- Class without a package (unchanged behaviour) ---
    if (input?.packageId === undefined || input?.packageId === null || input?.packageId === "") {
      const student = await assertStudent(input?.studentId);
      const ref = col("liveClasses").doc();
      if (input?.billingAccountId) {
        // Individual session: billed on the monthly invoice once its outcome is recorded (nothing is charged now).
        if (!isValidId(input.billingAccountId)) throw new AccessError("Please fix the highlighted fields.", { billingAccountId: "Choose an account." });
        const accountId = input.billingAccountId;
        await db().runTransaction(async (tx) => {
          const account = mapAccount(await tx.get(col("billingAccounts").doc(accountId)));
          if (!account || account.mode !== "individual" || account.status !== "active" || account.studentId !== student.uid) {
            throw new AccessError("Please fix the highlighted fields.", { billingAccountId: "Choose this student's active individual billing account." });
          }
          tx.create(ref, { ...base, studentId: student.uid, packageId: null, sessionKey: null, batchId: null, billingAccountId: account.id, cancelKind: null });
        });
      } else {
        await ref.create({ ...base, studentId: student.uid, packageId: null, sessionKey: null, batchId: null, billingAccountId: null, cancelKind: null });
      }
      await writeAudit(user, {
        action: "class.schedule",
        targetType: "student",
        targetId: student.uid,
        summary: `Scheduled "${common.title}" for ${student.label} on ${formatClassTime(times.start.toISOString(), times.end.toISOString())}`,
      });
      await notifyClassScheduled([{ classId: ref.id, studentId: student.uid }], { title: common.title, startAt: times.start.toISOString(), endAt: times.end.toISOString() });
      refresh();
      return { classId: ref.id };
    }

    // --- Class using a package credit (legacy packages are read-only) ---
    const packageBlocked = legacyPackageBlock("schedule_class");
    if (packageBlocked) throw new AccessError(packageBlocked, { packageId: packageBlocked });
    if (!isValidId(input.packageId)) throw new AccessError("Please fix the highlighted fields.", { packageId: "Choose a package from the list." });
    if (input?.billingAccountId) throw new AccessError("A class is billed through a package OR a billing account, never both.");
    const packageId = input.packageId;
    const pkgRef = col("packages").doc(packageId);
    const first = mapPackage(await pkgRef.get());
    if (!first) throw new AccessError("Please fix the highlighted fields.", { packageId: "That package could not be found." });
    // The learners come from the package, never from the form; each must still be a valid student.
    const students = await Promise.all(first.learnerIds.map((id) => assertStudent(id, "packageId")));
    if (input?.studentId && !first.learnerIds.includes(String(input.studentId))) {
      throw new AccessError("Please fix the highlighted fields.", { studentId: "This student is not a learner on the chosen package." });
    }

    const sessionRef = col("liveClasses").doc();
    const sessionKey = sessionRef.id;
    const refs = students.map((_, i) => (i === 0 ? sessionRef : col("liveClasses").doc()));
    await db().runTransaction(async (tx) => {
      const [pkgSnap, classesSnap] = await Promise.all([tx.get(pkgRef), tx.get(col("liveClasses").where("packageId", "==", packageId))]);
      const pkg = mapPackage(pkgSnap);
      if (!pkg) throw new AccessError("That package could not be found.");
      if (JSON.stringify(pkg.learnerIds) !== JSON.stringify(first.learnerIds)) throw new AccessError("This package changed. Please reload the page.");
      const classes = classesSnap.docs.map(mapLiveClass).filter((c): c is LiveClassRecord => c !== null);
      const remaining = Math.max(pkg.sessionsIncluded + pkg.creditAdjustment - pkg.creditsUsed, 0);
      const available = creditsAvailableToSchedule(
        remaining,
        classes.map((c) => ({ sessionKey: c.sessionKey ?? c.id, status: c.status })),
      );
      const blocked = schedulingBlock(pkg.status, available);
      if (blocked) throw new AccessError(blocked, { packageId: blocked });
      students.forEach((s, i) => {
        tx.create(refs[i], { ...base, studentId: s.uid, packageId, sessionKey, title: common.title });
      });
    });
    await writeAudit(user, {
      action: "class.schedule",
      targetType: "package",
      targetId: packageId,
      summary: `Scheduled "${common.title}" for ${students.map((s) => s.label).join(" + ")} on ${formatClassTime(times.start.toISOString(), times.end.toISOString())} (package “${first.title}”)`,
    });
    await notifyClassScheduled(
      students.map((s, i) => ({ classId: refs[i].id, studentId: s.uid })),
      { title: common.title, startAt: times.start.toISOString(), endAt: times.end.toISOString() },
    );
    refresh();
    return { classId: sessionRef.id };
  });
}

/**
 * Edit details and/or reschedule. Only scheduled classes can be edited. If the
 * date/time is unchanged a class that has already started may still have its
 * title, link or notes corrected; a new time must not be in the past.
 * Package classes keep their learners (assign a different package instead), and
 * a pair session is edited for both learners together.
 */
export async function updateClass(classId: unknown, input: ClassInput): Promise<ActionResult> {
  return runAction("updateClass", async () => {
    const user = await requireActionUser("teacher");
    if (!isValidId(classId)) throw new AccessError("That class could not be found.");
    const ref = col("liveClasses").doc(classId);
    const existing = mapLiveClass(await ref.get());
    if (!existing) throw new AccessError("That class could not be found.");
    if (existing.status !== "scheduled") throw new AccessError(`A ${existing.status} class cannot be edited.`);

    const common = parseCommon(input);
    const timeUnchanged =
      input?.date === existing.date && input?.startTime === existing.startTime && input?.endTime === existing.endTime;
    const times = parseClassTimes(input, Date.now(), timeUnchanged);
    const errors = { ...common.errors, ...(times.ok ? {} : times.errors) };
    if (Object.keys(errors).length || !times.ok) throw new AccessError("Please fix the highlighted fields.", errors);
    if ((existing.packageId || existing.batchId || existing.billingAccountId) && input?.studentId !== existing.studentId) {
      throw new AccessError("Please fix the highlighted fields.", {
        studentId: existing.batchId ? "A batch class stays with its learner; manage members on the batch page." : "A package class stays with the package's learners.",
      });
    }
    const student = input?.studentId === existing.studentId ? { uid: existing.studentId, label: existing.studentId } : await assertStudent(input?.studentId);

    // History is computed from the record read INSIDE the transaction, so a
    // concurrent edit can never leave a stale "from" value in the history.
    const { changes, rescheduled, reassigned, targets, previous } = await db().runTransaction(async (tx) => {
      const fresh = mapLiveClass(await tx.get(ref));
      if (!fresh || fresh.status !== "scheduled") throw new AccessError("This class changed. Please reload the page.");
      const siblings = (await sessionSiblings(tx, fresh)).filter((s) => s.record.status === "scheduled");
      const sessionCharge = fresh.billingAccountId && !fresh.batchId ? await readSessionCharge(tx, fresh.id) : null;
      const rescheduled = fresh.date !== times.date || fresh.startTime !== times.startTime || fresh.endTime !== times.endTime;
      const reassigned = student.uid !== fresh.studentId;
      const changes = [
        rescheduled ? `Rescheduled from ${fresh.date} ${fresh.startTime}–${fresh.endTime} to ${times.date} ${times.startTime}–${times.endTime} IST` : null,
        reassigned ? `Moved from student ${fresh.studentId} to ${student.label}` : null,
      ].filter((c): c is string => c !== null);
      const shared = {
        title: common.title,
        startAt: Timestamp.fromDate(times.start),
        endAt: Timestamp.fromDate(times.end),
        date: times.date,
        startTime: times.startTime,
        endTime: times.endTime,
        meetUrl: common.meetUrl,
        notes: common.notes,
        updatedBy: user.uid,
        updatedByEmail: user.email,
        updatedAt: FieldValue.serverTimestamp(),
        ...(changes.length
          ? { history: FieldValue.arrayUnion(...changes.map((change) => ({ at: Timestamp.now(), by: user.uid, change }))) }
          : {}),
      };
      if (sessionCharge?.charge && (rescheduled || common.title !== fresh.title)) {
        // Same charge document: rescheduling never creates a second charge.
        tx.update(sessionCharge.ref, {
          date: times.date,
          startTime: times.startTime,
          startAt: Timestamp.fromDate(times.start),
          title: common.title,
          history: FieldValue.arrayUnion({ at: Timestamp.now(), by: user.uid, byEmail: user.email, change: `Moved to ${times.date} ${times.startTime} IST` }),
        });
      }
      for (const s of siblings) {
        tx.update(s.ref, s.ref.id === ref.id ? { ...shared, studentId: student.uid } : shared);
      }
      return {
        changes,
        rescheduled,
        reassigned,
        // Only the learners of this session (never anyone else) are told about the move.
        targets: siblings.map((s) => ({ classId: s.ref.id, studentId: s.ref.id === ref.id ? student.uid : s.record.studentId })),
        previous: { startAt: fresh.startAt, endAt: fresh.endAt },
      };
    });
    await writeAudit(user, {
      action: reassigned ? "class.reassign" : rescheduled ? "class.reschedule" : "class.update",
      targetType: "student",
      targetId: student.uid,
      summary: changes.length
        ? `"${common.title}": ${changes.join("; ")}`
        : `Edited details of "${common.title}"`,
    });
    if (rescheduled) {
      await notifyClassRescheduled(targets, { title: common.title, previous, next: { startAt: times.start.toISOString(), endAt: times.end.toISOString() } });
    }
    refresh();
    return null;
  });
}

const CANCEL_KINDS = ["academy", "student", "rescheduled"] as const;
const CANCEL_OUTCOME = { academy: "academy_cancelled", student: "student_cancelled", rescheduled: "rescheduled" } as const;

/**
 * Cancels a class and records why.
 *  * academy / rescheduled: the whole session (both pair learners, every batch learner).
 *  * student: only that learner's class.
 * Package credits are never consumed. Class-based billing follows the billing
 * policy (by default nothing is billed until the academy confirms the rule).
 */
export async function cancelClass(classId: unknown, reasonInput: unknown, kindInput: unknown = "academy"): Promise<ActionResult> {
  return runAction("cancelClass", async () => {
    const user = await requireActionUser("teacher");
    if (!isValidId(classId)) throw new AccessError("That class could not be found.");
    if (!(CANCEL_KINDS as readonly unknown[]).includes(kindInput)) throw new AccessError("Choose who cancelled the class.");
    const kind = kindInput as (typeof CANCEL_KINDS)[number];
    const reason = cleanText(reasonInput, 300) || null;
    const ref = col("liveClasses").doc(classId);
    const nowIso = new Date().toISOString();
    const nowMs = Date.parse(nowIso);
    const title = await db().runTransaction(async (tx) => {
      // ---- reads ----
      const existing = mapLiveClass(await tx.get(ref));
      if (!existing) throw new AccessError("That class could not be found.");
      if (existing.status !== "scheduled") throw new AccessError(`A ${existing.status} class cannot be cancelled.`);
      const targets =
        kind === "student" ? [{ ref, record: existing }] : (await sessionSiblings(tx, existing)).filter((s) => s.record.status === "scheduled");
      const plans: ChargePlan[] = [];
      const sessionPlans: SessionCancelPlan[] = [];
      for (const t of targets) {
        plans.push(await prepareClassCharge(tx, t.record, CANCEL_OUTCOME[kind], nowIso));
        // Student cancellation: billable on the monthly invoice (prepareClassCharge), or still payable for a
        // session with an earlier per-session charge (below). Academy cancellation: never charged.
        sessionPlans.push(t.record.batchId ? { kind: "none" } : await prepareSessionCancel(tx, t.record, kind, nowMs));
      }

      // ---- writes ----
      const label = kind === "academy" ? "by the academy" : kind === "student" ? "by the student" : "for rescheduling";
      for (const t of targets) {
        tx.update(t.ref, {
          status: "cancelled",
          cancelKind: kind,
          cancelledAt: FieldValue.serverTimestamp(),
          cancelledBy: user.uid,
          cancelledByAcademy: kind !== "student",
          cancelReason: reason,
          updatedBy: user.uid,
          updatedByEmail: user.email,
          updatedAt: FieldValue.serverTimestamp(),
          history: FieldValue.arrayUnion({
            at: Timestamp.now(),
            by: user.uid,
            change: `Cancelled ${label}${reason ? `: ${reason}` : ""}${existing.packageId ? " (no class credit used; carries forward)" : ""}`,
          }),
        });
      }
      let billed = 0;
      for (const plan of plans) {
        if (plan.kind === "charge") billed += 1;
        applyClassCharge(tx, plan, user);
      }
      let sessionFee: "no_charge" | "payable" | null = null;
      for (const plan of sessionPlans) {
        if (plan.kind === "update") sessionFee = plan.decision;
        applySessionCancel(tx, plan, user);
      }
      return {
        title: existing.title,
        studentId: existing.studentId,
        when: formatClassTime(existing.startAt, existing.endAt),
        learners: targets.length,
        packageId: existing.packageId,
        batchId: existing.batchId,
        label,
        billed,
        sessionFee,
        startAt: existing.startAt,
        endAt: existing.endAt,
        targets: targets.map((t) => ({ classId: t.ref.id, studentId: t.record.studentId })),
      };
    });
    await writeAudit(user, {
      action: "class.cancel",
      targetType: title.batchId ? "batch" : title.packageId ? "package" : "student",
      targetId: title.batchId ?? title.packageId ?? title.studentId,
      summary: `Cancelled ${title.label} "${title.title}" (${title.when})${title.learners > 1 ? ` for ${title.learners} learners` : ""}${reason ? ` — ${reason}` : ""}${title.billed ? ` — billed for ${title.billed} learner(s) under the billing policy` : ""}${title.sessionFee === "payable" ? " — individual session fee remains payable (cancelled by the student)" : title.sessionFee === "no_charge" ? " — individual session: no charge" : ""}`,
    });
    await notifyClassCancelled(title.targets, { title: title.title, startAt: title.startAt, endAt: title.endAt, kind, reason });
    refresh();
    return null;
  });
}

/**
 * Teacher records how the class went. Status becomes "completed"; attendance
 * is a separate teacher judgement (never inferred from the Join button).
 * The note is teacher-only and is never shown to the student.
 * Package classes need Attended or Absent and consume at most one credit per
 * session, however often the outcome is recorded.
 */
export async function recordClassOutcome(classId: unknown, attendanceInput: unknown, noteInput: unknown): Promise<ActionResult> {
  return runAction("recordClassOutcome", async () => {
    const user = await requireActionUser("teacher");
    if (!isValidId(classId)) throw new AccessError("That class could not be found.");
    if (!(ATTENDANCE_VALUES as readonly string[]).includes(String(attendanceInput))) {
      throw new AccessError("Please fix the highlighted fields.", { attendance: "Choose whether the student attended." });
    }
    const attendance = attendanceInput as Attendance;
    const note = cleanText(noteInput, 1000) || null;
    const ref = col("liveClasses").doc(classId);
    const info = await db().runTransaction(async (tx) => {
      // ---- reads ----
      const existing = mapLiveClass(await tx.get(ref));
      if (!existing) throw new AccessError("That class could not be found.");
      if (existing.status === "cancelled") throw new AccessError("A cancelled class has no outcome to record.");
      if (Date.parse(existing.startAt) > Date.now()) throw new AccessError("You can record the outcome once the class has started.");

      const sessionKey = existing.sessionKey ?? existing.id;
      const ledgerRef = existing.packageId ? col("creditLedger").doc(creditLedgerId(existing.packageId, sessionKey)) : null;
      const pkgRef = existing.packageId ? col("packages").doc(existing.packageId) : null;
      const [ledgerSnap, pkgSnap] = await Promise.all([
        ledgerRef ? tx.get(ledgerRef) : Promise.resolve(null),
        pkgRef ? tx.get(pkgRef) : Promise.resolve(null),
      ]);
      const credit = outcomeCredit({ packageLinked: Boolean(existing.packageId), attendance, ledgerExists: Boolean(ledgerSnap?.exists) });
      if (!credit.ok) throw new AccessError(credit.error, { attendance: credit.error });
      const pkg = pkgSnap ? mapPackage(pkgSnap) : null;
      if (existing.packageId && !pkg) throw new AccessError("The package for this class could not be found.");
      // Class-based billing (batch / individual accounts): at most one charge per class, ever.
      const charge = await prepareClassCharge(tx, existing, attendance, new Date().toISOString());

      // ---- writes ----
      tx.update(ref, {
        status: "completed",
        attendance,
        outcomeNote: note,
        outcomeRecordedAt: FieldValue.serverTimestamp(),
        outcomeRecordedBy: user.uid,
        updatedBy: user.uid,
        updatedByEmail: user.email,
        updatedAt: FieldValue.serverTimestamp(),
        history: FieldValue.arrayUnion({ at: Timestamp.now(), by: user.uid, change: `Outcome recorded: ${attendance}` }),
      });
      let creditsRemaining: number | null = null;
      if (credit.consume && ledgerRef && pkgRef && pkg) {
        creditsRemaining = Math.max(pkg.sessionsIncluded + pkg.creditAdjustment - (pkg.creditsUsed + 1), 0);
        const nextStatus = statusAfterConsumption(pkg.status, creditsRemaining);
        // create() fails if the entry already exists, so a credit can never be charged twice.
        tx.create(ledgerRef, {
          packageId: pkg.id,
          sessionKey,
          classId: existing.id,
          learnerIds: pkg.learnerIds,
          kind: "consume",
          attendance,
          at: FieldValue.serverTimestamp(),
          by: user.uid,
        });
        tx.update(pkgRef, {
          creditsUsed: FieldValue.increment(1),
          ...(nextStatus !== pkg.status ? { status: nextStatus } : {}),
          updatedAt: FieldValue.serverTimestamp(),
          history: FieldValue.arrayUnion(
            historyEntry(user, `Class “${existing.title}” on ${existing.date}: ${attendance} — 1 credit used (${creditsRemaining} left)`),
          ),
        });
      }
      applyClassCharge(tx, charge, user);
      return {
        title: existing.title,
        studentId: existing.studentId,
        consumed: credit.consume,
        creditsRemaining,
        packageId: existing.packageId,
        chargeKind: charge.kind,
        coversFirst: charge.kind === "charge" && charge.coversFirst,
        accountId: charge.kind === "charge" ? charge.account.id : null,
      };
    });
    // On the month's last day (from 23:00 IST) this issues the monthly invoice now (idempotent);
    // otherwise the scheduled job issues it on the last calendar day of the month.
    let issued: string[] = [];
    if (info.accountId) {
      issued = (await issueDueMonthlyInvoices(info.accountId, user)).created;
      await evaluateSuspension(info.accountId, user);
    }
    await writeAudit(user, {
      action: "class.outcome",
      targetType: "student",
      targetId: info.studentId,
      summary: `Recorded "${info.title}" as completed (attendance: ${attendance})${
        info.packageId ? (info.consumed ? ` — 1 package credit used, ${info.creditsRemaining} left` : " — credit already counted for this session") : ""
      }${info.chargeKind === "charge" ? (info.coversFirst ? " — first class/session, paid by the initial enrolment payment" : " — billed on the monthly invoice") : info.chargeKind === "already" ? " — already charged" : ""}${
        issued.length ? ` — invoice issued (${issued.join(", ")})` : ""
      }`,
    });
    refresh();
    return null;
  });
}

/** Adds, replaces or removes the YouTube recording of a held class (url null/"" removes it). Rules: lib/lms/server/recordings.ts. */
export async function setClassRecording(classId: unknown, urlInput: unknown): Promise<ActionResult> {
  return runAction("setClassRecording", async () => {
    const user = await requireActionUser("teacher");
    const info = await saveClassRecording(user, classId, urlInput);
    await writeAudit(user, {
      action: "class.recording",
      targetType: "student",
      targetId: info.studentId,
      summary: `${info.change} for "${info.title}" on ${info.date}`,
    });
    if (info.videoId) await notifyRecordingAvailable(info.targets, { title: info.title, date: info.date, videoId: info.videoId });
    refresh();
    return null;
  });
}
