import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { signInDestination } = await import("@/lib/auth/constants");

describe("where a sign-in leads", () => {
  test("pages of the user's own area are honoured, with their query", () => {
    assert.equal(signInDestination("student", "/dashboard/billing"), "/dashboard/billing");
    assert.equal(signInDestination("student", "/dashboard/enrol/swara?edit=1"), "/dashboard/enrol/swara?edit=1");
    assert.equal(signInDestination("teacher", "/teacher/classes?tab=completed"), "/teacher/classes?tab=completed");
  });

  test("a receipt link from an email survives signing in", () => {
    assert.equal(signInDestination("student", "/receipts/rzp_pay_1"), "/receipts/rzp_pay_1");
    assert.equal(signInDestination("teacher", "/receipts/rzp_pay_1"), "/receipts/rzp_pay_1");
  });

  test("another role's area, other sites and look-alikes fall back to the role's home", () => {
    assert.equal(signInDestination("student", "/teacher"), "/dashboard");
    assert.equal(signInDestination("student", "/dashboard/../teacher"), "/dashboard");
    assert.equal(signInDestination("teacher", "/dashboard"), "/teacher");
    for (const bad of ["//evil.example", "https://evil.example", "/\\evil.example", "/dashboardx", "/receipts", "", null, undefined, 7]) {
      assert.equal(signInDestination("student", bad), "/dashboard", String(bad));
    }
  });
});
