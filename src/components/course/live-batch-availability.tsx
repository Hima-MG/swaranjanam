"use client";

import { useEffect, useState } from "react";

import { BatchAvailabilityList, BatchStatsLine } from "@/components/course/batch-availability";
import type { PublicBatch } from "@/lib/lms/batch-availability";

/** How often an open page re-reads availability while it is visible. */
const REFRESH_MS = 45_000;

/**
 * Batch timings and seats left that stay current while the page is open: the
 * server-rendered list is shown first, then re-read from the public batches
 * endpoint every 45 seconds while the tab is visible (and when it becomes
 * visible again). Firestore is never read from the browser — batches are
 * server-only (firestore.rules) — so this polls the cached server view, which
 * every batch or membership change in the dashboard invalidates.
 * Display only: no batch can be chosen or reserved here.
 */
export function LiveBatchAvailability({ slug, initial, showStats = true }: { slug: string; initial: PublicBatch[]; showStats?: boolean }) {
  const [batches, setBatches] = useState<PublicBatch[]>(initial);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch(`/api/public/batches/${encodeURIComponent(slug)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { ok: boolean; batches?: PublicBatch[] };
        if (!cancelled && data.ok && Array.isArray(data.batches)) setBatches(data.batches);
      } catch {
        // Offline or a transient error: keep showing the last known availability.
      }
    };
    const timer = window.setInterval(load, REFRESH_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [slug]);

  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      {showStats && <BatchStatsLine batches={batches} />}
      <BatchAvailabilityList batches={batches} />
    </div>
  );
}
