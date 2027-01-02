// Who may use the student area (lib/lms/student-access.ts), and a check that every
// student page and Server Action calls the server guard.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const { ACCOUNT_STATUS_PATH, classifyStudentAccess, STUDENT_ACCESS_MESSAGES, studentDestination } = await import("@/lib/lms/student-access");

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8").replaceAll("\r\n", "\n");
const state = (o = {}) => classifyStudentAccess({ hasProfile: true, enrollments: [], suspendedCourseIds: new Set(), registrations: [], ...o });
const enrolled = (status, courseId = "c1") => ({ courseId, status });

describe("classifyStudentAccess", () => {
  test("only an active enrolment approves a student", () => {
    assert.equal(state(), "not_enrolled");
    assert.equal(state({ registrations: [{ status: "pending_payment" }] }), "payment_pending");
    for (const status of ["paid", "assigned", "scheduled"]) assert.equal(state({ registrations: [{ status }] }), "verification_pending", status);
    assert.equal(state({ registrations: [{ status: "cancelled" }] }), "not_enrolled");
    assert.equal(state({ enrollments: [enrolled("active")] }), "approved");
  });
  test("revoked, suspended, unknown statuses and a missing student record are refused", () => {
    assert.equal(state({ enrollments: [enrolled("revoked")], registrations: [{ status: "paid" }] }), "revoked");
    assert.equal(state({ enrollments: [enrolled("active")], suspendedCourseIds: new Set(["c1"]) }), "suspended");
    assert.equal(state({ enrollments: [enrolled("active"), enrolled("active", "c2")], suspendedCourseIds: new Set(["c1"]) }), "approved", "the other course stays open");
    for (const status of ["", "ACTIVE", "approved", "pending"]) assert.notEqual(state({ enrollments: [enrolled(status)] }), "approved", status);
    assert.notEqual(state({ enrollments: [enrolled("active", "")] }), "approved");
    assert.notEqual(state({ hasProfile: false, enrollments: [enrolled("active")] }), "approved");
  });
});

describe("studentDestination", () => {
  const refused = Object.keys(STUDENT_ACCESS_MESSAGES);
  test("everyone without approval lands on the account status page", () => {
    for (const s of refused) for (const path of ["/dashboard", "/dashboard/courses/x", "/dashboard/enrol/../courses/x"]) assert.equal(studentDestination(path, s), ACCOUNT_STATUS_PATH, `${s} ${path}`);
    assert.equal(studentDestination("/dashboard/courses/x", "approved"), "/dashboard/courses/x");
  });
  test("registering, receipts and paying while suspended stay possible", () => {
    for (const s of refused) assert.equal(studentDestination("/dashboard/enrol/swara?mode=batch", s), "/dashboard/enrol/swara?mode=batch");
    assert.equal(studentDestination("/dashboard/billing", "suspended"), "/dashboard/billing");
    assert.equal(studentDestination("/dashboard/billing", "revoked"), ACCOUNT_STATUS_PATH);
  });
});

describe("every student page and action is guarded on the server", () => {
  const files = (dir) => readdirSync(join(root, dir)).flatMap((n) => (statSync(join(root, dir, n)).isDirectory() ? files(`${dir}/${n}`) : [`${dir}/${n}`]));
  const dashboard = files("src/app/(account)/dashboard");

  test("pages: requireEnrolledStudent, except the registration page", () => {
    const pages = dashboard.filter((f) => f.endsWith("/page.tsx"));
    assert.ok(pages.length >= 6);
    for (const page of pages) {
      if (page.includes("/enrol/")) assert.match(read(page), /await requireRole\("student"/, page);
      else assert.match(read(page), /await requireEnrolledStudent\(/, page);
    }
  });

  test("actions: enrolment guard, unless listed here with the reason", () => {
    // Open without an enrolment: these never return learning content and only touch the caller's own records.
    const open = {
      sendMyVerificationEmail: "verifies the account's own address",
      saveMyRegistration: "this is how someone applies",
      startOnlinePayment: "paying precedes the academy's approval",
      confirmOnlinePayment: "a payment already taken must always be recorded",
      checkOnlinePayment: "a payment already taken must always be recorded",
      withdrawTestimonial: "consent can always be withdrawn",
    };
    const seen = [];
    for (const file of dashboard.filter((f) => f.endsWith("actions.ts"))) {
      for (const part of read(file).split("export async function ").slice(1)) {
        const name = part.match(/^\w+/)[0];
        seen.push(name);
        if (open[name]) assert.match(part, /requireActionUser\("student"\)/, name);
        else assert.match(part, /requireEnrolledActionUser\(|authorizeStudentForCourse\(|getActiveEnrollment\(|getStudentCourseAccess\(|authorize\w*\(/, name);
      }
    }
    for (const name of Object.keys(open)) assert.ok(seen.includes(name), `${name} no longer exists`);
  });

  test("no payment path enrols a student or places them in a batch", () => {
    for (const file of ["gateway.ts", "guest-enrolment.ts"]) assert.doesNotMatch(read(`src/lib/lms/server/${file}`), /autoAssignBatch|grantProgrammeAccess|addMemberTx/, file);
    assert.doesNotMatch(read("src/app/(account)/teacher/payment-actions.ts"), /autoAssignBatch|grantProgrammeAccess/);
    assert.equal((read("src/lib/lms/server/class-billing.ts").match(/grantProgrammeAccess\(/g) ?? []).length, 1, "declared, never called by payments");
  });
});
