import {
  jsonBody,
  optionalBool,
  optionalUuid,
  optionalOneOf,
  optionalText,
} from "@/server/api/body";
import { ApiFailure, apiRoute } from "@/server/api/route";
import {
  COMMENTABLE,
  resolveTarget,
  type Commentable,
} from "@/server/api/targets";
import {
  commentGifInput,
  commentWords,
  readPostComments,
  readWallComments,
} from "@/features/comments/server/api/comment-thread";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function target(url: URL) {
  const on = url.searchParams.get("on") ?? "";
  if (!(COMMENTABLE as readonly string[]).includes(on))
    throw new ApiFailure(
      "invalid_request",
      `on must be one of ${COMMENTABLE.join(", ")}.`,
    );
  const id = url.searchParams.get("id");
  if (!id) throw new ApiFailure("invalid_request", "id is required.");
  return { on: on as Commentable, id };
}

/**
 * A conversation, whatever it hangs from, tombstones included (the rows and
 * why they keep deleted comments are in `comment-thread.ts`).
 *
 * The database keeps replies to a profile and replies to a post in two tables
 * with two sets of functions, which is an accident of the order they were
 * built in rather than a difference anybody reading them cares about. One
 * resource with an `on` covers both, and the split stays where it belongs.
 */
// Public, like what the comments hang from. The database decides who may read
// which thread: `get_content_comments` checks `content_comments_visible`, and
// profile comments have their own read policy for `anon`. This route asking
// for an identity first was the only thing standing between a visitor and the
// replies under a public review, and the review page drew them as a thread
// that never finished loading.
export const GET = apiRoute({
  public: true,
  scope: "comments.read",
  bucket: "read",
  handle: async ({ request, db }) => {
    const { on, id } = target(new URL(request.url));

    return await db(async (client) => {
      const targetId = await resolveTarget(client, on, id);
      return {
        data:
          on === "profile"
            ? await readWallComments(client, targetId)
            : await readPostComments(client, on, targetId),
      };
    });
  },
});

export const POST = apiRoute({
  scope: "comments.write",
  bucket: "write",
  status: 201,
  handle: async ({ request, db }) => {
    const body = await jsonBody(request);
    const on = optionalOneOf(body, "on", COMMENTABLE);
    if (!on) throw new ApiFailure("invalid_request", "on is required.");
    const id = optionalText(body, "id", 64);
    if (!id) throw new ApiFailure("invalid_request", "id is required.");
    // One GIF at most, and then the words may be left out: a comment can be
    // a GIF alone. Without one, words are required as they always were.
    const gif = commentGifInput(body);
    const said = commentWords(optionalText(body, "body", 2000));
    if (!said && !gif)
      throw new ApiFailure("invalid_request", "body is required.");
    const parent = optionalUuid(body, "parent_id");
    // The author's own mark. Staff's is separate and set only by staff.
    const spoilers = optionalBool(body, "contains_spoilers") ?? false;
    const attached = gif ? JSON.stringify(gif) : null;

    return await db(async (client) => {
      const targetId = await resolveTarget(client, on, id);
      const { rows } =
        on === "profile"
          ? await client.query(
              `select id, public_id, parent_id, author_id, body, created_at,
                      contains_spoilers, author_spoilers, staff_spoilers, gif
                 from public.create_profile_comment(
                   target_profile => $1, comment_body => $2,
                   parent_comment => $3, spoilers => $4::boolean,
                   gif => $5::jsonb)`,
              [targetId, said ?? "", parent, spoilers, attached],
            )
          : await client.query(
              `select id, public_id, parent_id, author_id, body, created_at,
                      contains_spoilers, author_spoilers, staff_spoilers, gif
                 from public.create_content_comment(
                   target_type => $1, target_id => $2, comment_body => $3,
                   parent_comment => $4, spoilers => $5::boolean,
                   gif => $6::jsonb)`,
              [on, targetId, said ?? "", parent, spoilers, attached],
            );
      return { data: rows[0] ?? null };
    });
  },
});
