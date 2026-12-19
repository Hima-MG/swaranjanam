// Notification centre: Today / Yesterday / Earlier grouping, timestamps, unread counts (no Firestore).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const { groupNotifications, notificationTime, sortAndCount } = await import("@/lib/notifications/present");
const { NOTIFICATION_TYPES } = await import("@/lib/notifications/types");

const TZ = "Asia/Kolkata";
const now = new Date("2026-12-19T10:00:00+05:30");
const n = (id, createdAt, isRead = false) => ({ id, type: "announcement", title: id, message: "", link: "/dashboard", isRead, createdAt });

describe("grouping", () => {
  const items = [
    n("old", "2026-12-10T09:00:00+05:30", true),
    n("today-early", "2026-12-19T00:10:00+05:30"),
    n("yesterday-late", "2026-12-18T23:50:00+05:30"),
    n("today-late", "2026-12-19T09:30:00+05:30"),
  ];
  test("splits by the student's calendar day, newest first", () => {
    const groups = groupNotifications(items, now, TZ);
    assert.deepEqual(groups.map((g) => g.label), ["Today", "Yesterday", "Earlier"]);
    assert.deepEqual(groups[0].items.map((i) => i.id), ["today-late", "today-early"]);
    assert.deepEqual(groups[1].items.map((i) => i.id), ["yesterday-late"]);
    assert.deepEqual(groups[2].items.map((i) => i.id), ["old"]);
  });
  test("leaves out empty groups", () => {
    assert.deepEqual(groupNotifications([items[0]], now, TZ).map((g) => g.label), ["Earlier"]);
    assert.deepEqual(groupNotifications([], now, TZ), []);
  });
  test("counts unread", () => {
    assert.equal(sortAndCount(items).unreadCount, 3);
    assert.equal(sortAndCount(items).items[0].id, "today-late");
  });
});

describe("timestamps", () => {
  test("relative today, time yesterday, date earlier", () => {
    assert.equal(notificationTime("2026-12-19T09:59:40+05:30", now, TZ), "Just now");
    assert.equal(notificationTime("2026-12-19T09:48:00+05:30", now, TZ), "12 min ago");
    assert.equal(notificationTime("2026-12-19T07:00:00+05:30", now, TZ), "3 h ago");
    assert.match(notificationTime("2026-12-18T16:30:00+05:30", now, TZ), /^Yesterday, 4:30\s?pm$/i);
    assert.match(notificationTime("2026-12-02T08:05:00+05:30", now, TZ), /^2 Dec, 8:05\s?am$/i);
    assert.match(notificationTime("2025-11-02T08:05:00+05:30", now, TZ), /^2 Nov 2025, 8:05\s?am$/i);
  });
});

describe("event types", () => {
  test("every requested event has a type", () => {
    for (const t of ["class_scheduled", "class_rescheduled", "class_reminder", "material_added", "recording_submitted", "recording_approved", "recording_correction", "announcement", "payment_due", "payment_overdue", "payment_success"]) {
      assert.ok(NOTIFICATION_TYPES.includes(t), t);
    }
  });
  test("security rules: owner-only read, no client writes", () => {
    const rules = readFileSync("firestore.rules", "utf8");
    const block = rules.slice(rules.indexOf("match /notifications/{notificationId}"), rules.indexOf("match /users/{uid}"));
    assert.match(block, /allow get, list: if isSignedIn\(\) && resource\.data\.userId == request\.auth\.uid;/);
    assert.match(block, /allow write: if false;/);
  });
});
