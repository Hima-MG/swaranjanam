import "server-only";

import { redirect } from "next/navigation";
import { cache } from "react";

import { requireRole, type SessionUser } from "@/lib/auth/session";
import { AccessError, requireActionUser } from "@/lib/lms/server/access";
import { enforceOverdueForStudent } from "@/lib/lms/server/class-billing";
import { col } from "@/lib/lms/server/db";
import { ACCOUNT_STATUS_PATH, classifyStudentAccess, STUDENT_ACCESS_MESSAGES, type StudentAccessState } from "@/lib/lms/student-access";

// The single guard for the student area. Order of checks:
//   1. a valid, unrevoked session of an enabled account  (getSession, strict)
//   2. the student role                                  (requireRole / requireActionUser)
//   3. an existing student record                        (users/{uid})
//   4. an enrolment the academy has activated            (enrollments.status == "active")
//   5. not revoked, and not suspended for unpaid fees
// Batch and course scope (6) is checked per record by the readers themselves:
// getStudentCourseAccess (access.ts), getOwnBatches, getOwnLearning, listOwnClasses.
//
// Everything is read from Firestore for the session's own uid on each request:
// nothing is taken from the browser, the URL or a custom claim.

const readAccess = cache(async (uid: string): Promise<StudentAccessState> => {
  // An invoice past its payment deadline suspends access now, not only at the next scheduled run.
  await enforceOverdueForStudent(uid);
  const [profile, enrollments, accounts, registrations] = await Promise.all([
    col("users").doc(uid).get(),
    col("enrollments").where("studentId", "==", uid).get(),
    col("billingAccounts").where("studentId", "==", uid).get(),
    col("registrations").where("studentId", "==", uid).get(),
  ]);
  return classifyStudentAccess({
    hasProfile: profile.exists,
    enrollments: enrollments.docs.map((d) => ({ courseId: String(d.get("courseId") ?? ""), status: String(d.get("status") ?? "") })),
    suspendedCourseIds: new Set(accounts.docs.filter((d) => d.get("suspension.active") === true).map((d) => String(d.get("courseId") ?? ""))),
    registrations: registrations.docs.map((d) => ({ status: String(d.get("status") ?? "") })),
  });
});

export async function getStudentAccess(user: Pick<SessionUser, "uid" | "role">): Promise<StudentAccessState> {
  return user.role === "student" ? readAccess(user.uid) : "not_enrolled";
}

interface GuardOptions {
  /** Fee pages only: a suspended student must still be able to pay to lift the suspension. */
  allowSuspended?: boolean;
}

const permits = (state: StudentAccessState, options: GuardOptions) => state === "approved" || (state === "suspended" && options.allowSuspended === true);

/** For student pages: everyone without an approved enrolment is sent to the account status page. */
export async function requireEnrolledStudent(nextPath: string, options: GuardOptions = {}): Promise<SessionUser> {
  const user = await requireRole("student", nextPath);
  if (!permits(await getStudentAccess(user), options)) redirect(ACCOUNT_STATUS_PATH);
  return user;
}

/** For student Server Actions: never redirects, throws an AccessError that explains why. */
export async function requireEnrolledActionUser(options: GuardOptions = {}): Promise<SessionUser> {
  const user = await requireActionUser("student");
  const state = await getStudentAccess(user);
  if (!permits(state, options)) throw new AccessError(state === "approved" ? "You do not have permission to do that." : STUDENT_ACCESS_MESSAGES[state].message);
  return user;
}

/** Display only (the header's notification bell): one cheap query, no billing check. */
export async function hasActiveEnrollment(uid: string): Promise<boolean> {
  return !(await col("enrollments").where("studentId", "==", uid).where("status", "==", "active").limit(1).get()).empty;
}
