import { connection } from "next/server";

import { getPublicBatches } from "@/lib/catalog/batches";
import { getPublishedCourseBySlug } from "@/lib/catalog/server";

/**
 * Live batch timings and seats left for one publicly listed course, so an open
 * course page keeps its availability current without a reload. Read-only and
 * public: only schedule and seat counts (never the Meet link, teacher or
 * members). Served from the batch cache, which every batch or membership
 * change in the dashboard invalidates (updateTag(BATCHES_TAG)).
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/public/batches/[slug]">) {
  await connection();
  const { slug } = await ctx.params;
  const headers = { "Cache-Control": "no-store" };
  const result = await getPublishedCourseBySlug(slug);
  if (!result.ok) return Response.json({ ok: false }, { status: 503, headers });
  const course = result.data;
  if (!course) return Response.json({ ok: false }, { status: 404, headers });
  const batches = course.availability === "open" && !course.programme ? await getPublicBatches(course.id) : [];
  return Response.json({ ok: true, batches }, { headers });
}
