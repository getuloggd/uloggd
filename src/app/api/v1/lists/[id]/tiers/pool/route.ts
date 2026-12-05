import { setPoolHidden } from "@/features/tierlists/server/pool-hidden";
import { jsonBody, requireInt } from "@/server/api/body";
import { LIST_ID, segmentBefore } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Takes a game out of the caller's pool on one tierlist, or puts it back:
 * `{ igdb_id, hidden }`. The pool is the editor's own library, so this
 * changes nothing in the library and nothing anybody else sees.
 */
export const PATCH = apiRoute({
  scope: "lists.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const listRef = segmentBefore(request, 2, "list id", LIST_ID);
    const body = await jsonBody(request);
    const igdbId = requireInt(body, "igdb_id");
    if (igdbId <= 0)
      throw new ApiFailure("invalid_request", "igdb_id must be above zero.");
    if (typeof body.hidden !== "boolean")
      throw new ApiFailure("invalid_request", "hidden must be true or false.");
    const hidden = body.hidden;

    return await db(async (client) => {
      const { rows } = await client.query<{ id: string; kind: string }>(
        `select id, kind from public.game_lists
          where id::text = $1 or public_id = $1
          limit 1`,
        [listRef],
      );
      const list = rows[0];
      if (!list || list.kind !== "TIERLIST")
        throw new ApiFailure("not_found", "No tierlist with that id.");
      return { data: await setPoolHidden(client, list.id, igdbId, hidden) };
    });
  },
});
