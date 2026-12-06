import { LIST_ID, UUID, lastSegment } from "@/server/api/path";
import { ApiFailure, apiRoute } from "@/server/api/route";
import type { PoolClient } from "pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The caller answers an invitation to a list (0155): POST accepts it and
 * makes them a collaborator, DELETE declines it without telling the owner.
 * Either id: the list's uuid, which the notification carries, or its public
 * id, which GET /lists/invitations gives. Only the invitee can answer; for
 * anybody else, and for an invitation that expired or was taken back, there
 * is nothing to answer (404).
 */
async function invitedListId(client: PoolClient, ref: string) {
  if (UUID.test(ref)) return ref;
  // A private list is not readable before accepting, so its public id is
  // matched among the caller's own invitations.
  const { rows } = await client.query<{ list_id: string }>(
    "select list_id from public.received_list_invitations() where list_public_id = $1",
    [ref],
  );
  if (!rows[0])
    throw new ApiFailure("not_found", "No invitation to that list.");
  return rows[0].list_id;
}

export const POST = apiRoute({
  scope: "lists.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const ref = lastSegment(request, "list id", LIST_ID);
    return db(async (client) => {
      const id = await invitedListId(client, ref);
      const [accepted] = (
        await client.query<{ accepted_at: string | null }>(
          "select accepted_at from public.accept_list_invitation($1)",
          [id],
        )
      ).rows;
      // A statement of its own: the one that accepts still reads the list
      // as it was, before the caller could see it.
      const [list] = (
        await client.query<{ public_id: string }>(
          "select public_id from public.game_lists where id = $1",
          [id],
        )
      ).rows;
      return {
        data: {
          list_id: id,
          public_id: list?.public_id ?? null,
          accepted_at: accepted?.accepted_at ?? null,
        },
      };
    });
  },
});

export const DELETE = apiRoute({
  scope: "lists.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const ref = lastSegment(request, "list id", LIST_ID);
    return db(async (client) => {
      const id = await invitedListId(client, ref);
      await client.query("select public.decline_list_invitation($1)", [id]);
      return { data: { list_id: id, declined: true } };
    });
  },
});
