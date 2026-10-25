import {
  clearing,
  jsonBody,
  optionalBool,
  optionalText,
} from "@/server/api/body";
import { lastSegment, UUID } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";
import {
  commentGifInput,
  commentKey,
  commentWords,
  readCommentConversation,
} from "@/features/comments/server/api/comment-thread";
import type { PoolClient } from "pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Which of the two tables this id belongs to.
 *
 * The caller does not say, and should not have to: an id is an id. Both are
 * uuids from the same generator, so one of the two lookups answers and the
 * other does not, and a collision between them is not a thing that happens.
 */
async function locate(client: PoolClient, id: string) {
  const { rows } = await client.query<{ kind: string }>(
    `select 'content' as kind from public.content_comments
      where id = $1 and deleted_at is null
      union all
     select 'profile' from public.profile_comments
      where id = $1 and deleted_at is null
      limit 1`,
    [id],
  );
  if (!rows[0]) throw new ApiFailure("not_found", "No comment with that id.");
  return rows[0].kind;
}

/** What the address may hold before it is told apart: a uuid or a public id. */
const COMMENT_SEGMENT = /^[0-9A-Za-z-]{10,36}$/;

/**
 * One comment with the chain above it, its replies and the item it sits
 * under: what a comment's own page draws, and where a notification about a
 * comment leads. Public, like the thread it is cut from; the database
 * decides what the reader may see, and a comment or an item they may not
 * see is 404 rather than 403, so a hidden one is not confirmed either.
 */
export const GET = apiRoute({
  public: true,
  scope: "comments.read",
  bucket: "read",
  handle: async ({ request, db }) => {
    const key = commentKey(lastSegment(request, "comment id", COMMENT_SEGMENT));
    if (!key)
      throw new ApiFailure("invalid_request", "That is not a comment id.");

    const found = await db((client) => readCommentConversation(client, key));
    if (!found) throw new ApiFailure("not_found", "No comment with that id.");
    return found;
  },
});

export const PATCH = apiRoute({
  scope: "comments.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const id = lastSegment(request, "comment id", UUID);
    const body = await jsonBody(request);
    // Still required, and now it may be empty: a comment that keeps its GIF,
    // or gets one, may be the GIF alone. The database refuses an empty one
    // that would be left with nothing.
    const said = commentWords(optionalText(body, "body", 2000));
    if (said === null)
      throw new ApiFailure("invalid_request", "body is required.");
    // Null keeps the author's mark as it is, so a client that never sends it
    // changes the words only. A moderator's mark is not the author's to clear.
    const spoilers = optionalBool(body, "contains_spoilers");
    // Not the spoiler mark's rule: here leaving the field out keeps the GIF,
    // and null takes it away, because a GIF can be removed and a mark is only
    // ever true or false.
    const gif = commentGifInput(body);
    const keepGif = gif === null && !clearing(body, "gif");
    const attached = gif ? JSON.stringify(gif) : null;

    return await db(async (client) => {
      const kind = await locate(client, id);
      const { rows } = await client.query(
        kind === "profile"
          ? `select id, public_id, parent_id, author_id, body, updated_at,
                    contains_spoilers, author_spoilers, staff_spoilers, gif
               from public.update_profile_comment(
                 target_comment => $1, comment_body => $2, spoilers => $3::boolean,
                 gif => $4::jsonb, keep_gif => $5::boolean)`
          : `select id, public_id, parent_id, author_id, body, updated_at,
                    contains_spoilers, author_spoilers, staff_spoilers, gif
               from public.update_content_comment(
                 target_comment => $1, comment_body => $2, spoilers => $3::boolean,
                 gif => $4::jsonb, keep_gif => $5::boolean)`,
        [id, said, spoilers, attached, keepGif],
      );
      return { data: rows[0] ?? null };
    });
  },
});

export const DELETE = apiRoute({
  scope: "comments.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const id = lastSegment(request, "comment id", UUID);

    return await db(async (client) => {
      const kind = await locate(client, id);
      const { rows } = await client.query<{ done: boolean }>(
        kind === "profile"
          ? "select public.delete_profile_comment(target_comment => $1) as done"
          : "select public.delete_content_comment(target_comment => $1) as done",
        [id],
      );
      if (rows[0]?.done === false)
        throw new ApiFailure("not_found", "No comment of yours with that id.");
      return { data: { id, deleted: true } };
    });
  },
});
