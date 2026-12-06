import { apiRoute } from "@/server/api/route";
import { readReceivedInvitations } from "@/features/lists/server/api/list-invitations-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The invitations to edit a list that wait on the caller, newest first
 * (0155). Each names the list and who invited them, even a private list the
 * caller cannot open until they accept, and the role accepting gives them
 * (0159). Expired ones are left out.
 */
export const GET = apiRoute({
  scope: "lists.read",
  bucket: "read",
  handle: async ({ identity, db }) => ({
    data: await db((client) =>
      readReceivedInvitations(client, identity.profileId),
    ),
  }),
});
