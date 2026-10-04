import { catalogPool } from "@/server/db/catalog-pool";
import { viewerIsStaff } from "@/features/moderation/server/staff";
import { catalogStatus } from "@/features/catalog/sync/catalog-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The catalogue's operational state for staff: sizes and the room left under
 * the storage ceiling, relevance tiers, job checkpoints, the webhook inbox,
 * community signals and embeds. Counts only. Anybody else gets a 404, so the
 * route does not advertise itself.
 */
export async function GET() {
  if (!(await viewerIsStaff()))
    return Response.json({ error: "not_found" }, { status: 404 });
  try {
    return Response.json(await catalogStatus(catalogPool()), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
}
