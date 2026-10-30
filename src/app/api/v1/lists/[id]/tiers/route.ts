import { getTierlist } from "@/features/tierlists/server/api/tierlist-read";
import { listRefusal } from "@/features/lists/server/api/list-refusals";
import type { TierShape } from "@/features/lists/lists-types";
import { jsonBody } from "@/server/api/body";
import { LIST_ID, segmentBefore } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A tierlist's rows and where every game sits, saved as one thing.
 *
 * Not a PATCH of each item: a tierlist is only ever meaningful whole. Saving
 * a row and its contents separately would leave a moment where a game is in a
 * tier nobody defined, and the database writes both in one statement for
 * exactly that reason.
 *
 * A pyramid's rules are save_tierlist's too (five rows, the k-th holding at
 * most k games), and a save that breaks them changes nothing; its refusal
 * carries a `reason` the editor can put in its own words.
 */
export const PUT = apiRoute({
  scope: "lists.write",
  bucket: "write",
  refusal: listRefusal,
  handle: async ({ request, db }) => {
    const listRef = segmentBefore(request, 1, "list id", LIST_ID);
    const body = await jsonBody(request);

    if (!Array.isArray(body.tiers) || !Array.isArray(body.items))
      throw new ApiFailure(
        "invalid_request",
        "tiers and items are both required, and both are lists.",
      );

    return await db(async (client) => {
      const { rows: lists } = await client.query<{ id: string; kind: string }>(
        `select id, kind from public.game_lists
          where id::text = $1 or public_id = $1
          limit 1`,
        [listRef],
      );
      const list = lists[0];
      if (!list) throw new ApiFailure("not_found", "No list with that id.");

      await client.query(
        `select public.save_tierlist(
           target_list => $1, tiers => $2::jsonb, items => $3::jsonb)`,
        [list.id, JSON.stringify(body.tiers), JSON.stringify(body.items)],
      );
      return { data: { id: list.id, saved: true } };
    });
  },
});

export const GET = apiRoute({
  public: true,
  scope: "lists.read",
  bucket: "read",
  handle: async ({ request, identity, db }) =>
    db(async (client) => {
      const id = segmentBefore(request, 1, "list id", LIST_ID);
      const { rows } = await client.query<{
        id: string;
        profile_id: string;
        kind: string;
        tier_shape: TierShape;
      }>(
        "select id,profile_id,kind,tier_shape from public.game_lists where id::text=$1 or public_id=$1 limit 1",
        [id],
      );
      const list = rows[0];
      if (!list || list.kind !== "TIERLIST")
        throw new ApiFailure("not_found", "No visible tierlist with that id.");
      // The pool is the editing viewer's own library: the owner's for the
      // owner, a collaborator's own for them.
      const wantsPool =
        new URL(request.url).searchParams.get("pool") === "1" &&
        Boolean(identity?.profileId);
      const canEdit = wantsPool
        ? (
            await client.query<{ can_edit: boolean }>(
              "select private.can_edit_list($1) as can_edit",
              [list.id],
            )
          ).rows[0]?.can_edit === true
        : false;
      return {
        data: await getTierlist(
          client,
          list.id,
          canEdit ? identity!.profileId : list.profile_id,
          { includePool: canEdit, shape: list.tier_shape },
        ),
      };
    }),
});
