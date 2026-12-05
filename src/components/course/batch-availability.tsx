import { CalendarClock, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { courseBatchStats, seatsLeftLabel, type PublicBatch } from "@/lib/lms/batch-availability";
import { cn } from "@/lib/utils";

// Batch timings and seats left, as shown to students. INFORMATION ONLY: there
// is no control to choose, request or reserve a batch — the academy assigns
// every student to a batch after their payment is verified.

/** "2 active batches · 7 seats available" */
export function BatchStatsLine({ batches, className }: { batches: readonly PublicBatch[]; className?: string }) {
  const stats = courseBatchStats(batches);
  if (stats.activeBatches === 0) return null;
  return (
    <p className={cn("text-sm text-muted-foreground", className)}>
      {stats.activeBatches} active {stats.activeBatches === 1 ? "batch" : "batches"} ·{" "}
      {stats.seatsAvailable > 0 ? `${stats.seatsAvailable} ${stats.seatsAvailable === 1 ? "seat" : "seats"} available` : "all batches are full"}
    </p>
  );
}

/** One line per active batch: "Wednesday, 7–8 PM IST — 5 seats left", "Full", plus "New batch" when nobody has joined yet. */
export function BatchAvailabilityList({ batches, className }: { batches: readonly PublicBatch[]; className?: string }) {
  if (batches.length === 0) {
    return (
      <p className={cn("flex items-start gap-2 rounded-xl border border-dashed border-border bg-cream-deep/50 px-4 py-3 text-sm text-brown", className)}>
        <Sparkles className="mt-0.5 size-4 shrink-0 text-gold" aria-hidden="true" />
        <span>New batches are being planned. Enrol now and the academy will place you in a batch and share its timing on your dashboard.</span>
      </p>
    );
  }
  return (
    <ul className={cn("flex flex-col gap-2", className)} aria-label="Batch timings and seats left">
      {batches.map((b) => (
        <li
          key={b.id}
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm shadow-soft",
            b.full && "bg-cream-deep/40",
          )}
        >
          <span className="inline-flex items-center gap-2 font-medium text-brown">
            <CalendarClock className="size-4 shrink-0 text-gold" aria-hidden="true" />
            {b.days && b.time ? (
              <span>
                {b.days}, {b.time} <span className="text-xs font-normal text-muted-foreground">IST</span>
              </span>
            ) : (
              <span>{b.schedule}</span>
            )}
          </span>
          <span className="flex flex-wrap items-center gap-1.5">
            {b.status === "new" && <Badge variant="maroon">New batch</Badge>}
            <Badge variant={b.full ? "secondary" : "gold"}>{seatsLeftLabel(b.seatsAvailable)}</Badge>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Why there is no batch picker. */
export const BATCH_ALLOCATION_NOTE =
  "Timings are shown for information. You don't choose a batch: after your payment is verified, the academy assigns you to a batch with a free seat, and its details appear on your dashboard.";
