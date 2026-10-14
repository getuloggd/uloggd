import { apiRoute } from "@/server/api/route";
import { directoryQuerySchema } from "@/features/arcade/contracts";
import { readDirectory } from "@/features/arcade/server/readers";
import { queryOf } from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_PAGE = 30;

/**
 * The listed games, newest approval first, searched by name. Public: the
 * directory is read from approved snapshots only, and a key or a visitor
 * reads the same page.
 */
export const GET = apiRoute({
  public: true,
  bucket: "read",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const asked = queryOf(request, directoryQuerySchema);
    return await db((client) =>
      readDirectory(client, {
        search: asked.q?.trim() || null,
        cursor: asked.cursor || null,
        limit: asked.limit ?? DEFAULT_PAGE,
      }),
    );
  },
});
