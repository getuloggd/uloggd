import { jsonBody, optionalText } from "@/server/api/body";
import { LIST_ID, segmentBefore } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { holdsScope } from "@/server/auth/identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** As create_game_list and duplicate_game_list count a name. */
const NAME_LIMIT = 100;

/**
 * A copy of a list the caller can read, as a private draft of their own.
 *
 * Any list the caller may read: their own, one they edit with its owner, or
 * somebody else's visible list taken as a template. `duplicate_game_list`
 * runs as the caller, so the list is found through the caller's own read
 * policies and the copy is written under their write rules (the hourly list
 * limit, a suspended account, the second factor): nothing here repeats any
 * of them. Somebody else's draft is refused even to a collaborator who can
 * read it, with the same 404 as a list that does not exist.
 *
 * The answer is the new list as `POST /lists` answers one, so a client that
 * makes lists already reads it. That answer carries the original's
 * description and kind (and its name, when the client sends none), and a 201
 * against a 404 says whether a list exists, so a key needs lists.read as
 * well as lists.write: a key that may not read a list may not copy it either.
 */
export const POST = apiRoute({
  scope: "lists.write",
  bucket: "write",
  status: 201,
  handle: async ({ request, identity, db }) => {
    if (!holdsScope(identity, "lists.read"))
      throw new ApiFailure(
        "insufficient_scope",
        "This key does not hold lists.read, which copying a list it reads needs.",
        { scope: "lists.read" },
      );
    const listRef = segmentBefore(request, 1, "list id", LIST_ID);
    const body = await jsonBody(request);
    // The name a client composes is the original's plus a word ("(copy)"),
    // so the copy of a long name runs past the limit through no fault of
    // the client's. It is cut, as the database cuts it, rather than
    // refused, which would make every client measure names first. The
    // bound below only keeps what is plainly not a name out of the request.
    const asked = optionalText(body, "name", 1000);
    const cut =
      asked === null
        ? ""
        : [...asked.trim()].slice(0, NAME_LIMIT).join("").trim();

    return await db(async (client) => {
      const { rows: lists } = await client.query<{ id: string }>(
        `select id from public.game_lists
          where id::text = $1 or public_id = $1
          limit 1`,
        [listRef],
      );
      const source = lists[0];
      if (!source) throw new ApiFailure("not_found", "No list with that id.");

      // An empty name is the original's, which the function decides.
      const { rows } = await client.query(
        `select id, public_id, name, description, visibility, ranked, kind,
                tier_shape, comments_scope, created_at, draft
           from public.duplicate_game_list(
             source_list => $1, copy_name => $2)`,
        [source.id, cut || null],
      );
      return { data: rows[0] };
    });
  },
});
