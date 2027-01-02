import assert from "node:assert/strict";
import { describe, test } from "node:test";

const { clientNetwork, GUEST_REGISTRATION_LIMITS, waitLabel } = await import("@/lib/lms/rate-limit");
const from = (values) => clientNetwork(new Headers(values), true);

describe("guest registration limits: the visitor's network", () => {
  test("uses the address Vercel sets, and ignores it anywhere else (it could be forged)", () => {
    assert.equal(from({ "x-forwarded-for": "203.0.113.7" }), "203.0.113.7");
    assert.equal(from({ "x-vercel-forwarded-for": "203.0.113.7", "x-forwarded-for": "198.51.100.1" }), "203.0.113.7");
    assert.equal(clientNetwork(new Headers({ "x-forwarded-for": "203.0.113.7" }), false), null);
  });

  test("missing or malformed addresses are never counted as one shared visitor", () => {
    for (const value of ["", "unknown", "999.1.1.1", "<script>"]) assert.equal(from({ "x-forwarded-for": value }), null);
    assert.equal(from({}), null);
  });

  test("every address inside one IPv6 /64 is the same network, however it is written", () => {
    assert.equal(from({ "x-forwarded-for": "2001:db8:1:2:aaaa::1" }), "2001:db8:1:2::/64");
    assert.equal(from({ "x-forwarded-for": "2001:0DB8:0001:0002:ffff:1:2:3" }), "2001:db8:1:2::/64");
    assert.equal(from({ "x-forwarded-for": "2001:db8::5" }), "2001:db8:0:0::/64");
    assert.notEqual(from({ "x-forwarded-for": "2001:db8:1:3::1" }), from({ "x-forwarded-for": "2001:db8:1:2::1" }));
    assert.equal(from({ "x-forwarded-for": "::ffff:203.0.113.7" }), "203.0.113.7");
  });
});

test("guest registration limits: waiting times are rounded up and readable", () => {
  assert.equal(waitLabel(1), "about a minute");
  assert.equal(waitLabel(4 * 60_000 + 1), "about 5 minutes");
  assert.equal(waitLabel(60 * 60_000), "about an hour");
  assert.equal(waitLabel(61 * 60_000), "about 2 hours");
});

test("guest registration limits: a shared network gets more room than one email address", () => {
  assert.ok(GUEST_REGISTRATION_LIMITS.network[0].max > GUEST_REGISTRATION_LIMITS.email[0].max);
});
