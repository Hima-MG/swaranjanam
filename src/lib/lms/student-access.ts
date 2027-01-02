// Whether a signed-in student may use the student area. Pure rules, shared by the
// server guard (lib/lms/server/student-access.ts), the sign-in route and the tests.
//
// Signing in proves who someone is; it never proves they are an enrolled student.
// Access comes only from an enrolment record the academy has activated
// (enrollments/{courseId}_{uid}.status == "active"). Registrations and payments
// explain why access is still waiting — they never grant it.

export type StudentAccessState =
  /** At least one active enrolment that is not paused for unpaid fees. */
  | "approved"
  /** Actively enrolled, but every enrolled course is paused for an overdue invoice. */
  | "suspended"
  /** The academy withdrew the student's enrolment. */
  | "revoked"
  /** Paid (or already placed), but there is no active enrolment yet. */
  | "verification_pending"
  /** Registered; the initial payment has not been verified. */
  | "payment_pending"
  /** Signed in, but never registered for a course. */
  | "not_enrolled";

export interface StudentAccessFacts {
  /** The server-written users/{uid} profile exists. */
  hasProfile: boolean;
  enrollments: readonly { courseId: string; status: string }[];
  /** Courses whose class billing is suspended (invoice unpaid after its deadline). */
  suspendedCourseIds: ReadonlySet<string>;
  registrations: readonly { status: string }[];
}

const PAID_STATUSES: readonly string[] = ["paid", "assigned", "scheduled"];

/** Anything not positively known to be approved is refused (unknown statuses included). */
export function classifyStudentAccess(facts: StudentAccessFacts): StudentAccessState {
  const active = facts.enrollments.filter((e) => e.status === "active" && e.courseId);
  if (facts.hasProfile && active.length > 0) {
    return active.every((e) => facts.suspendedCourseIds.has(e.courseId)) ? "suspended" : "approved";
  }
  if (facts.enrollments.some((e) => e.status === "revoked")) return "revoked";
  if (facts.registrations.some((r) => PAID_STATUSES.includes(r.status))) return "verification_pending";
  if (facts.registrations.some((r) => r.status === "pending_payment")) return "payment_pending";
  return "not_enrolled";
}

export const ACCOUNT_STATUS_PATH = "/account-status";

export const STUDENT_ACCESS_MESSAGES: Record<Exclude<StudentAccessState, "approved">, { title: string; message: string }> = {
  not_enrolled: {
    title: "You are not enrolled yet",
    message: "You are signed in, but student access is available only after the academy has verified your enrolment. Choose a course to register.",
  },
  payment_pending: {
    title: "Your payment is pending",
    message: "Your registration is saved. Student access is available after your payment is verified and the academy has confirmed your enrolment.",
  },
  verification_pending: {
    title: "Waiting for the academy to confirm your enrolment",
    message: "Your payment has been received. Student access opens as soon as the academy has verified your enrolment. You do not need to pay again.",
  },
  revoked: {
    title: "Your student access has been withdrawn",
    message: "The academy has withdrawn access for this account. Please contact the academy if you think this is a mistake.",
  },
  suspended: {
    title: "Your student access is paused",
    message: "An invoice is unpaid after its payment deadline. Access is restored once the payment is verified. Nothing has been deleted.",
  },
};

/**
 * Pages a signed-in student may open without an approved enrolment: registering
 * for a course, their own receipts and, while suspended, paying their fees.
 * Each of these pages checks its own records on the server.
 */
function openWithoutApproval(pathname: string, state: StudentAccessState): boolean {
  if (pathname.startsWith("/dashboard/enrol/") || pathname.startsWith("/receipts/")) return true;
  return state === "suspended" && pathname === "/dashboard/billing";
}

/** Where a student goes after signing in; `destination` is already limited to their own area. */
export function studentDestination(destination: string, state: StudentAccessState): string {
  if (state === "approved") return destination;
  return openWithoutApproval(new URL(destination, "https://site.invalid").pathname, state) ? destination : ACCOUNT_STATUS_PATH;
}
