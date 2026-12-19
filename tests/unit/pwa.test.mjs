// PWA: manifest, push payload contract and service worker caching rules (no browser).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const { default: manifest } = await import("@/app/manifest");
const { buildPushPayload, PUSH_TOPICS, PUSH_TOPIC_FOR_TYPE } = await import("@/lib/notifications/push");
const { NOTIFICATION_TYPES } = await import("@/lib/notifications/types");

describe("web app manifest", () => {
  const m = manifest();
  test("names, standalone display and brand colours", () => {
    assert.equal(m.name, "Swaraanjanam – Carnatic Music Academy");
    assert.equal(m.short_name, "Swaraanjanam");
    assert.equal(m.display, "standalone");
    assert.equal(m.theme_color, "#7a1f2b");
    assert.equal(m.background_color, "#fbf6ee");
    assert.ok(m.start_url.startsWith("/dashboard"));
  });
  test("192 and 512 icons exist, plus a maskable icon", () => {
    for (const size of ["192x192", "512x512"]) assert.ok(m.icons.some((i) => i.sizes === size && i.purpose === "any"), size);
    assert.ok(m.icons.some((i) => i.purpose === "maskable"));
    for (const icon of m.icons) assert.ok(readFileSync(`public${icon.src}`).length > 0, icon.src);
  });
});

describe("push payload", () => {
  test("covers the five student topics", () => {
    assert.deepEqual(Object.keys(PUSH_TOPICS).sort(), ["announcement", "new_material", "recording_correction", "recording_feedback", "upcoming_class"]);
  });
  test("maps only real notification types", () => {
    for (const type of Object.keys(PUSH_TOPIC_FOR_TYPE)) assert.ok(NOTIFICATION_TYPES.includes(type), type);
  });
  test("keeps links same-site and trims long text", () => {
    const p = buildPushPayload({ topic: "announcement", title: "x".repeat(200), body: "y".repeat(400), link: "https://evil.test/", eventKey: "a1" });
    assert.equal(p.title.length, 120);
    assert.equal(p.body.length, 300);
    assert.equal(p.url, "/dashboard");
    assert.equal(p.tag, "announcement:a1");
    assert.equal(buildPushPayload({ topic: "new_material", title: "New", link: "/dashboard/courses/c1", eventKey: "m" }).url, "/dashboard/courses/c1");
  });
});

describe("service worker caching rules", () => {
  const sw = readFileSync("public/sw.js", "utf8");
  test("leaves non-GET, cross-origin and API requests to the network", () => {
    assert.match(sw, /request\.method !== "GET"\) return/);
    assert.match(sw, /url\.origin !== self\.location\.origin\) return/);
    assert.match(sw, /url\.pathname\.startsWith\("\/api\/"\) \|\| url\.pathname\.startsWith\("\/__\/"\)\) return/);
  });
  test("never stores page HTML or RSC payloads", () => {
    assert.match(sw, /headers\.get\("RSC"\)/);
    const navigate = sw.slice(sw.indexOf('request.mode === "navigate"'), sw.indexOf("// RSC payloads"));
    assert.doesNotMatch(navigate, /cache\.put/);
  });
});
