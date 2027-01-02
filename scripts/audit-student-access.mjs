// Who would be refused by the student access check (lib/lms/student-access.ts), and which
// enrolments no teacher created. READ ONLY: it never writes. Run it before deploying.
//
//   npm run audit:student-access
//
// Credentials come from .env.local (FIREBASE_ADMIN_*). Only record ids are printed, never names or emails.
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd(), false, { info: () => {}, error: console.error });
const { col } = await import("@/lib/lms/server/db");
const { classifyStudentAccess } = await import("@/lib/lms/student-access");

const all = async (name) => (await col(name).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const [users, enrollments, accounts, registrations, members, classes, packages] = await Promise.all(["users", "enrollments", "billingAccounts", "registrations", "batchMembers", "liveClasses", "packages"].map(all));

const by = (rows) => Map.groupBy(rows, (r) => String(r.studentId ?? ""));
const [enrolmentsOf, accountsOf, registrationsOf, membersOf, classesOf, packagesOf] = [enrollments, accounts, registrations, members.filter((m) => m.status === "active"), classes.filter((c) => c.status === "scheduled"), packages.filter((p) => p.status === "active")].map(by);

const counts = {};
const check = [];
for (const user of users.filter((u) => u.role === "student")) {
  const own = (map) => map.get(user.id) ?? [];
  const state = classifyStudentAccess({
    hasProfile: true,
    enrollments: own(enrolmentsOf).map((e) => ({ courseId: String(e.courseId ?? ""), status: String(e.status ?? "") })),
    suspendedCourseIds: new Set(own(accountsOf).filter((a) => a.suspension?.active === true).map((a) => String(a.courseId ?? ""))),
    registrations: own(registrationsOf).map((r) => ({ status: String(r.status ?? "") })),
  });
  counts[state] = (counts[state] ?? 0) + 1;
  const signs = { batches: own(membersOf).length, scheduledClasses: own(classesOf).length, packages: own(packagesOf).length };
  if (!["approved", "suspended", "revoked"].includes(state) && Object.values(signs).some(Boolean)) check.push({ student: user.id, state, ...signs });
}
console.log("Student accounts by access state:", counts);
console.log(`\nLearning with the academy but WITHOUT an active enrolment (refused after the deployment; enrol them on the course's Students page): ${check.length}`);
if (check.length) console.table(check);

const SYSTEM = new Set(["razorpay", "enrolment", "payment-sync"]);
const automatic = enrollments.filter((e) => e.status === "active" && SYSTEM.has(String(e.enrolledBy ?? "")));
console.log(`\nActive enrolments created automatically after a payment, never confirmed by a teacher (they keep access; review them): ${automatic.length}`);
if (automatic.length) console.table(automatic.map((e) => ({ enrolment: e.id, source: e.source ?? "", by: e.enrolledBy })));
process.exit(0);
