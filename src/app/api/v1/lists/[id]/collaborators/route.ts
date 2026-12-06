import { jsonBody, optionalOneOf, requireOneOf } from "@/server/api/body";
import { LIST_ROLES } from "@/features/lists/list-invitations";
import { HANDLE, LIST_ID, UUID, segmentBefore } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The people who edit a list's games with its owner.
 *
 * GET lists them (as visible as the list). POST invites one by username, the
 * owner only: since 0155 that is an invitation the person accepts before
 * they collaborate (as POST /lists/{id}/invitations), so the answer, still
 * the people who collaborate, gains them only once they accept; role
 * (CONTRIBUTOR, the default, or EDITOR) is what accepting makes them (0159).
 * PATCH gives one of them, by profile_id, another role: the owner only.
 * DELETE removes one: the owner removes anybody, a collaborator removes
 * themselves (leaves, which tells the owner). Every rule lives in the
 * database functions.
 */
async function listId(
  client: {
    query: (
      sql: string,
      values: unknown[],
    ) => Promise<{ rows: { id: string }[] }>;
  },
  ref: string,
) {
  const { rows } = await client.query(
    "select id from public.game_lists where id::text = $1 or public_id = $1 limit 1",
    [ref],
  );
  if (!rows[0]) throw new ApiFailure("not_found", "No list with that id.");
  return rows[0].id;
}

const SELECT = `select c.profile_id, p.username, p.display_name, p.avatar_url, p.verified, c.role
  from public.list_collaborators c join public.profiles p on p.id = c.profile_id
  where c.list_id = $1 order by c.created_at asc`;

export const GET = apiRoute({
  public: true,
  scope: "lists.read",
  bucket: "read",
  handle: async ({ request, db }) => {
    const ref = segmentBefore(request, 1, "list id", LIST_ID);
    return db(async (client) => {
      const id = await listId(client, ref);
      return { data: (await client.query(SELECT, [id])).rows };
    });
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
      return { data: (await client.query(SELECT, [id])).rows };
    });
  },
});

export const PATCH = apiRoute({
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
    const role = requireOneOf(await jsonBody(request), "role", LIST_ROLES);
    return db(async (client) => {
      const id = await listId(client, ref);
      await client.query(
        "select public.set_list_collaborator_role($1, $2, $3)",
        [id, profile, role],
      );
      return { data: (await client.query(SELECT, [id])).rows };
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
      await client.query("select public.remove_list_collaborator($1, $2)", [
        id,
        profile,
      ]);
      return { data: (await client.query(SELECT, [id])).rows };
    });
  },
});
