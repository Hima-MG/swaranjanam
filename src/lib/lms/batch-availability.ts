// Batch availability (seats left) and how batch timings are written for the
// public website — PURE rules.
//
// No runtime imports beyond other pure modules: unit-tested and safe in Client
// Components. The server computes every figure (lib/lms/server/batches.ts);
// the browser only displays them.
//
// The academy allocates batches. Students see timings and how many seats are
// left so they can decide whether to enrol, but never choose or reserve a
// batch: after their payment is verified, an administrator or teacher assigns
// them to a batch from the dashboard.
//
//   seats left = course batch capacity − places held by ACTIVE members
//
// A Learn Together enrolment (two learners, one login) holds two places.
// Occupied places are the larger of the batch's transactional counter
// (memberCount) and the active member records actually found, so a drifted
// counter can never show — or allow — more room than really exists. Seats left
// never go below zero.

import { WEEKDAY_LABELS, WEEKDAYS, type Weekday, type WeeklySchedule } from "@/lib/lms/registration";

/** Places held in a batch: never negative, never less than the active member records found. */
export function occupiedSeats(memberCount: number, activeMemberSeats: number | null = null): number {
  const counter = Number.isFinite(memberCount) ? Math.max(0, Math.trunc(memberCount)) : 0;
  const counted = activeMemberSeats !== null && Number.isFinite(activeMemberSeats) ? Math.max(0, Math.trunc(activeMemberSeats)) : 0;
  return Math.max(counter, counted);
}

/** Seats left in a batch (never negative). */
export function seatsLeft(capacity: number, occupied: number): number {
  return Math.max(0, Math.trunc(capacity) - Math.max(0, Math.trunc(occupied)));
}

export type BatchAvailabilityStatus = "new" | "open" | "full";

/** "new": nobody placed yet; "full": no seat left; otherwise "open". */
export function availabilityStatus(capacity: number, occupied: number): BatchAvailabilityStatus {
  if (seatsLeft(capacity, occupied) === 0) return "full";
  return occupied <= 0 ? "new" : "open";
}

/** "5 seats left", "1 seat left" or "Full". */
export function seatsLeftLabel(left: number): string {
  if (left <= 0) return "Full";
  return `${left} seat${left === 1 ? "" : "s"} left`;
}

/** "19:00" → "7 PM", "19:30" → "7:30 PM", "00:15" → "12:15 AM". */
function clock(time: string): { text: string; meridiem: "AM" | "PM" } {
  const [h, m] = time.split(":").map(Number);
  const meridiem = h < 12 ? "AM" : "PM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return { text: m ? `${hour}:${String(m).padStart(2, "0")}` : String(hour), meridiem };
}

/** "19:00"–"20:00" → "7–8 PM"; "11:00"–"12:30" → "11 AM–12:30 PM". */
export function timeRangeLabel(start: string, end: string): string {
  const a = clock(start);
  const b = clock(end);
  return a.meridiem === b.meridiem ? `${a.text}–${b.text} ${b.meridiem}` : `${a.text} ${a.meridiem}–${b.text} ${b.meridiem}`;
}

/** ["tue", "sat"] → "Tuesday & Saturday"; three or more → "Monday, Wednesday & Friday". */
export function daysLabel(days: readonly Weekday[]): string {
  const names = WEEKDAYS.filter((d) => days.includes(d)).map((d) => WEEKDAY_LABELS[d]);
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}

/** What the public website shows for one active batch. Never the Meet link, teacher or members. */
export interface PublicBatch {
  id: string;
  /** "Wednesday" / "Tuesday & Saturday"; null for an older batch with a text-only schedule. */
  days: string | null;
  /** "7–8 PM"; null for an older batch with a text-only schedule. */
  time: string | null;
  /** The full schedule text (always set): "Wednesday, 7–8 PM IST", or the stored text for older batches. */
  schedule: string;
  capacity: number;
  occupied: number;
  seatsAvailable: number;
  status: BatchAvailabilityStatus;
  full: boolean;
  /** Sort key: first class day, then start time. */
  sortKey: string;
}

/** One batch's public availability from its stored schedule, the course capacity and its occupied places. */
export function toPublicBatch(
  batch: { id: string; schedule: string; weekly: WeeklySchedule | null },
  capacity: number,
  occupied: number,
): PublicBatch {
  const left = seatsLeft(capacity, occupied);
  const status = availabilityStatus(capacity, occupied);
  const days = batch.weekly && batch.weekly.days.length ? daysLabel(batch.weekly.days) : null;
  const time = batch.weekly ? timeRangeLabel(batch.weekly.start, batch.weekly.end) : null;
  const firstDay = batch.weekly?.days.length ? WEEKDAYS.indexOf(WEEKDAYS.find((d) => batch.weekly!.days.includes(d))!) : 9;
  return {
    id: batch.id,
    days,
    time,
    schedule: days && time ? `${days}, ${time} IST` : batch.schedule || "Timing to be announced",
    capacity,
    occupied,
    seatsAvailable: left,
    status,
    full: status === "full",
    sortKey: `${firstDay}-${batch.weekly?.start ?? "99:99"}-${batch.schedule}`,
  };
}

export interface CourseBatchStats {
  /** Active batches of the course. */
  activeBatches: number;
  /** Seats left across every active batch. */
  seatsAvailable: number;
  /** Active batches with no seat left. */
  fullBatches: number;
}

export function courseBatchStats(batches: readonly Pick<PublicBatch, "seatsAvailable" | "full">[]): CourseBatchStats {
  return {
    activeBatches: batches.length,
    seatsAvailable: batches.reduce((sum, b) => sum + Math.max(0, b.seatsAvailable), 0),
    fullBatches: batches.filter((b) => b.full).length,
  };
}
