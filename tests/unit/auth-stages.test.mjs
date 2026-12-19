import assert from "node:assert/strict";
import { test } from "node:test";

import { authErrorMessage, isSupersededRequest } from "../../src/lib/auth/errors.ts";
import { AuthStageError, withTimeout } from "../../src/lib/auth/stages.ts";

test("withTimeout passes a settled result through", async () => {
  assert.equal(await withTimeout(Promise.resolve("ok"), 50, "init"), "ok");
  await assert.rejects(withTimeout(Promise.reject(new Error("boom")), 50, "init"), /boom/);
});

test("withTimeout rejects a stalled stage with a stage error", async () => {
  const stalled = new Promise(() => {});
  await assert.rejects(withTimeout(stalled, 20, "popup"), (err) => {
    assert.ok(err instanceof AuthStageError);
    assert.equal(err.stage, "popup");
    assert.equal(err.message, "auth/popup-timeout");
    return true;
  });
});

test("every stage failure has a specific message, never the generic one", () => {
  const generic = authErrorMessage(null);
  for (const [stage, reason] of [
    ["init", "timeout"],
    ["popup", "timeout"],
    ["popup", "redirect-incomplete"],
    ["id-token", "timeout"],
    ["session", "timeout"],
    ["session", "network"],
  ]) {
    const message = authErrorMessage(new AuthStageError(stage, reason));
    assert.notEqual(message, generic, `${stage}-${reason}`);
    assert.doesNotMatch(message, /auth\//);
  }
});

test("Google popup outcomes are explained; only a superseded request is silent", () => {
  for (const code of ["auth/popup-blocked", "auth/popup-closed-by-user", "auth/network-request-failed", "auth/unauthorized-domain", "auth/user-cancelled"]) {
    assert.notEqual(authErrorMessage({ code }), authErrorMessage(null), code);
  }
  assert.equal(isSupersededRequest({ code: "auth/cancelled-popup-request" }), true);
  assert.equal(isSupersededRequest({ code: "auth/popup-closed-by-user" }), false);
});
