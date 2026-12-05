// Unit tests for public batch availability (src/lib/lms/batch-availability.ts)
// and for admin-controlled batch allocation in the enrolment form rules
// (src/lib/lms/registration.ts): students see timings and seats left but never
// choose, request or reserve a batch.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

const {
  availabilityStatus,
  courseBatchStats,
  daysLabel,
  occupiedSeats,
  seatsLeft,
  seatsLeftLabel,
  timeRangeLabel,
  toPublicBatch,
} = await import("@/lib/lms/batch-availability");
const { parseRegistrationDetails } = await import("@/lib/lms/registration");

const weekly = (days, start, end) => ({ days, start, end });
const batch = (id, w, schedule = "") => ({ id, weekly: w, schedule });

describe("seats left = capacity − active assigned students", () => {
  test("capacity 10 with 5 assigned → 5 seats left; one more → 4; filled → Full", () => {
    assert.equal(seatsLeft(10, occupiedSeats(5)), 5);
    assert.equal(seatsLeftLabel(seatsLeft(10, 5)), "5 seats left");
    assert.equal(seatsLeftLabel(seatsLeft(10, 6)), "4 seats left");
    assert.equal(seatsLeftLabel(seatsLeft(10, 9)), "1 seat left");
    assert.equal(seatsLeftLabel(seatsLeft(10, 10)), "Full");
  });

  test("never negative, even when a batch is over capacity (capacity lowered later)", () => {
    assert.equal(seatsLeft(10, 12), 0);
    assert.equal(seatsLeft(3, 5), 0);
    assert.equal(occupiedSeats(-2), 0);
    assert.equal(occupiedSeats(Number.NaN), 0);
  });

  test("occupied places use the larger of the counter and the active member records (no overbooking on drift)", () => {
    assert.equal(occupiedSeats(3, 5), 5, "counter behind the records");
    assert.equal(occupiedSeats(5, 3), 5, "records not yet visible");
    assert.equal(occupiedSeats(4, null), 4);
  });

  test("status: new (nobody yet), open, full", () => {
    assert.equal(availabilityStatus(10, 0), "new");
    assert.equal(availabilityStatus(10, 4), "open");
    assert.equal(availabilityStatus(10, 10), "full");
    assert.equal(availabilityStatus(10, 11), "full");
  });
});

describe("timings are written like the academy says them", () => {
  test("12-hour ranges", () => {
    assert.equal(timeRangeLabel("19:00", "20:00"), "7–8 PM");
    assert.equal(timeRangeLabel("15:00", "16:00"), "3–4 PM");
    assert.equal(timeRangeLabel("18:30", "19:30"), "6:30–7:30 PM");
    assert.equal(timeRangeLabel("11:00", "12:30"), "11 AM–12:30 PM");
    assert.equal(timeRangeLabel("00:00", "01:00"), "12–1 AM");
  });

  test("days in week order", () => {
    assert.equal(daysLabel(["wed"]), "Wednesday");
    assert.equal(daysLabel(["sat", "tue"]), "Tuesday & Saturday");
    assert.equal(daysLabel(["fri", "mon", "wed"]), "Monday, Wednesday & Friday");
  });

  test("public view of one batch: days, time, seats — and nothing private", () => {
    const view = toPublicBatch(batch("b1", weekly(["wed"], "19:00", "20:00")), 10, 5);
    assert.deepEqual(
      { days: view.days, time: view.time, schedule: view.schedule, seats: view.seatsAvailable, status: view.status, full: view.full },
      { days: "Wednesday", time: "7–8 PM", schedule: "Wednesday, 7–8 PM IST", seats: 5, status: "open", full: false },
    );
    assert.deepEqual(Object.keys(view).sort(), ["capacity", "days", "full", "id", "occupied", "schedule", "seatsAvailable", "sortKey", "status", "time"]);
  });

  test("an older text-only batch keeps its stored schedule", () => {
    const view = toPublicBatch(batch("old", null, "Saturdays 7 PM"), 5, 5);
    assert.equal(view.schedule, "Saturdays 7 PM");
    assert.equal(view.days, null);
    assert.equal(view.full, true);
  });

  test("batches sort by first class day, then start time", () => {
    const list = [
      toPublicBatch(batch("sat6", weekly(["sat"], "18:00", "19:00")), 10, 10),
      toPublicBatch(batch("sat3", weekly(["sat"], "15:00", "16:00")), 10, 8),
      toPublicBatch(batch("wed7", weekly(["wed"], "19:00", "20:00")), 10, 5),
    ].sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    assert.deepEqual(
      list.map((b) => `${b.schedule} — ${seatsLeftLabel(b.seatsAvailable)}`),
      ["Wednesday, 7–8 PM IST — 5 seats left", "Saturday, 3–4 PM IST — 2 seats left", "Saturday, 6–7 PM IST — Full"],
    );
  });
});

describe("course statistics come from the batches themselves", () => {
  test("active batches, total seats available, full batches", () => {
    const list = [toPublicBatch(batch("a", weekly(["wed"], "19:00", "20:00")), 10, 5), toPublicBatch(batch("b", weekly(["sat"], "15:00", "16:00")), 10, 8), toPublicBatch(batch("c", weekly(["sat"], "18:00", "19:00")), 10, 10)];
    assert.deepEqual(courseBatchStats(list), { activeBatches: 3, seatsAvailable: 7, fullBatches: 1 });
    assert.deepEqual(courseBatchStats([]), { activeBatches: 0, seatsAvailable: 0, fullBatches: 0 });
  });
});

describe("students never choose a batch", () => {
  const base = {
    fullName: "Anjali Menon",
    age: "30",
    email: "anjali@example.com",
    mobile: "9847000000",
    address: "12 Temple Road, Kochi",
    notes: "",
  };

  test("a batch enrolment needs no preferred days or times", () => {
    const { value, errors } = parseRegistrationDetails({ ...base, preferredDays: [], preferredTimes: [] }, "2026-12-05", { batchAllocation: true });
    assert.deepEqual(errors, {});
    assert.deepEqual(value.preferredDays, []);
    assert.deepEqual(value.preferredTimes, []);
  });

  test("a batch id or preferences sent from the browser are ignored, never stored", () => {
    const { value } = parseRegistrationDetails(
      { ...base, preferredBatchId: "batch123", preferredDays: ["wed"], preferredTimes: [{ start: "19:00", end: "20:00" }] },
      "2026-12-05",
      { batchAllocation: true },
    );
    assert.equal(value.preferredBatchId, null);
    assert.deepEqual(value.preferredDays, []);
    assert.deepEqual(value.preferredTimes, []);
  });

  test("one-to-one enrolments still give preferred days and times, and still never a batch", () => {
    assert.ok(parseRegistrationDetails({ ...base, preferredDays: [], preferredTimes: [] }, "2026-12-05").errors.preferredDays);
    const { value } = parseRegistrationDetails({ ...base, preferredBatchId: "batch123", preferredDays: ["wed"], preferredTimes: [{ start: "19:00", end: "20:00" }] }, "2026-12-05");
    assert.deepEqual(value.preferredDays, ["wed"]);
    assert.equal(value.preferredBatchId, null);
  });
});
