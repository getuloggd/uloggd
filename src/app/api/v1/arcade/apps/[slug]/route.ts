import { ApiFailure, apiRoute } from "@/server/api/route";
import { lastSegment } from "@/server/api/path";
import { ARCADE_SLUG } from "@/features/arcade/contracts";
import { readAppPage } from "@/features/arcade/server/readers";
import { arcadeRefusal } from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A game's store page, built only from its approved listing: what a player
 * reads before choosing to play, never what the developer is still editing.
 */
export const GET = apiRoute({
  public: true,
  bucket: "read",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const slug = lastSegment(request, "game slug", ARCADE_SLUG);
    const page = await db((client) => readAppPage(client, slug));
    if (!page)
      throw new ApiFailure("not_found", "No game on Arcade with that slug.", {
        reason: "app_not_found",
      });
    return { data: page };
  },
});
