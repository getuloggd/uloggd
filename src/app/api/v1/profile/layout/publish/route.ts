import { ApiFailure, apiRoute } from "@/server/api/route";
import { readLayoutPublish } from "@/features/profile/server/api/profile-layout-contract";
import { publishOwnLayout } from "@/features/profile/server/api/profile-layout";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Makes the saved draft the layout visitors see. The version is the one the
 * editor is showing, so what goes live is exactly what the owner looked at.
 */
export const POST = apiRoute({
  scope: "profile.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const publish = readLayoutPublish(await request.text());
    if (!publish.ok) throw new ApiFailure("invalid_request", publish.detail);
    return {
      data: await db((client) => publishOwnLayout(client, publish.version)),
    };
  },
});
