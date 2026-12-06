import { jsonBody, optionalOneOf } from "@/server/api/body";
import { LIST_ROLES } from "@/features/lists/list-invitations";
import { HANDLE, LIST_ID, UUID, segmentBefore } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { readPendingInvitations } from "@/features/lists/server/api/list-invitations-read";
import type { PoolClient } from "pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The owner's invitations on a list that nobody has answered yet (0155).
 *
 * GET lists them; the database shows them to the owner alone, so anybody
 * else reads an empty list. POST invites one by username: up to 20 people
 * with the collaborators, 30 invitations a day, refused for somebody already
 * collaborating (409) or blocked either way (404). role (CONTRIBUTOR, the
 * default, or EDITOR) is what accepting makes them (0159); inviting somebody
 * already invited with another role changes it. DELETE takes one back by
 * profile_id. Each answers the pending invitations.
 */
async function listId(client: PoolClient, ref: string) {
  const { rows } = await client.query<{ id: string }>(
    "select id from public.game_lists where id::text = $1 or public_id = $1 limit 1",
    [ref],
  );
  if (!rows[0]) throw new ApiFailure("not_found", "No list with that id.");
  return rows[0].id;
}

export const GET = apiRoute({
  scope: "lists.read",
  bucket: "read",
  handle: async ({ request, db }) => {
    const ref = segmentBefore(request, 1, "list id", LIST_ID);
    return db(async (client) => ({
      data: await readPendingInvitations(client, await listId(client, ref)),
    }));
  },
});

export const POST = apiRoute({
  scope: "lists.write",
  bucket: "write",
  status: 201,
  handle: async ({ request, db }) => {
    const ref = segmentBefore(request, 1, "list id", LIST_ID);
    const body = await jsonBody(request);
    const username = String(body.username ?? "")
      .trim()
      .replace(/^@/, "");
    if (!HANDLE.test(username))
      throw new ApiFailure("invalid_request", "username must be a username.");
    const role = optionalOneOf(body, "role", LIST_ROLES);
    return db(async (client) => {
      const id = await listId(client, ref);
      await client.query(
        "select public.invite_list_collaborator_as($1, $2, $3)",
        [id, username, role],
      );
      return { data: await readPendingInvitations(client, id) };
    });
  },
});

export const DELETE = apiRoute({
  scope: "lists.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const ref = segmentBefore(request, 1, "list id", LIST_ID);
    const profile = new URL(request.url).searchParams.get("profile_id") ?? "";
    if (!UUID.test(profile))
      throw new ApiFailure(
        "invalid_request",
        "profile_id must be a profile id.",
      );
    return db(async (client) => {
      const id = await listId(client, ref);
      await client.query("select public.cancel_list_invitation($1, $2)", [
        id,
        profile,
      ]);
      return { data: await readPendingInvitations(client, id) };
    });
  },
});
