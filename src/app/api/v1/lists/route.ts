import {
  jsonBody,
  optionalBool,
  optionalOneOf,
  optionalText,
  optionalTrimmedText,
} from "@/server/api/body";
import { ownedCollection } from "@/features/lists/server/api/collection";
import { LIST_KINDS, TIER_SHAPES } from "@/features/lists/lists-types";
import { VISIBILITIES } from "@/server/api/enums";
import { applyCommentsScope } from "@/features/comments/server/api/comments";
import { ApiFailure, apiRoute } from "@/server/api/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = ownedCollection({
  scope: "lists.read",
  table: "game_lists",
  columns:
    "id, public_id, name, description, visibility, ranked, kind, tier_shape, created_at, updated_at",
  order: "updated_at desc, id desc",
});

export const POST = apiRoute({
  scope: "lists.write",
  bucket: "write",
  status: 201,
  handle: async ({ request, db }) => {
    const body = await jsonBody(request);
    const name = optionalText(body, "name", 100);
    if (!name || !name.trim())
      throw new ApiFailure("invalid_request", "name is required.");
    // A plain collection, a tier list (which seeds its own rows) or a bingo
    // card. A pyramid is a tier list of another shape, so it is asked for
    // with the shape, and create_game_list takes it as its own word.
    const kind = optionalOneOf(body, "kind", LIST_KINDS) ?? "COLLECTION";
    const shape = optionalOneOf(body, "tier_shape", TIER_SHAPES) ?? "ROWS";
    if (shape === "PYRAMID" && kind !== "TIERLIST")
      throw new ApiFailure(
        "invalid_request",
        "tier_shape PYRAMID is only for kind TIERLIST.",
        { field: "tier_shape" },
      );

    const created = await db(async (client) => {
      // Through the function the website uses, not a plain insert: it is what
      // validates the name, and it is what seeds a tierlist's five rows. A
      // tierlist made by inserting the row alone would have no tiers to put
      // anything in.
      const { rows } = await client.query(
        `select id, public_id, name, description, visibility, ranked, kind,
                tier_shape, comments_scope, created_at
           from public.create_game_list(
             list_name => $1, list_description => $2,
             list_visibility => $3::public."Visibility",
             list_ranked => $4, list_kind => $5)`,
        [
          name.trim(),
          // As create_game_list counts it: 500 code points once trimmed.
          optionalTrimmedText(body, "description", 500),
          optionalOneOf(body, "visibility", VISIBILITIES) ?? "PUBLIC",
          optionalBool(body, "ranked") ?? false,
          shape === "PYRAMID" ? "PYRAMID" : kind,
        ],
      );
      const made = rows[0];
      await applyCommentsScope(client, "list", made.id, body);
      // A draft starts private and stays so until it is published, which is
      // when its visibility is chosen.
      if (optionalBool(body, "draft")) {
        const { rows: marked } = await client.query(
          `select draft, visibility from public.set_game_list_draft(
             target_list => $1, is_draft => true)`,
          [made.id],
        );
        return { ...made, ...marked[0] };
      }
      return { ...made, draft: false };
    });

    return { data: created };
  },
});
