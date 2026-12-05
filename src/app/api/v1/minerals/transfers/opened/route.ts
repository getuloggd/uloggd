import { jsonBody } from "@/server/api/body";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { openGifts } from "@/features/wallet/server/mineral-transfers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Unwrapping what arrived. The wallet shows each received transfer as a
 * closed gift until its recipient opens it, once, wherever they open it;
 * `ids` names which, and leaving it out opens them all. Only the
 * recipient's own: anybody else's ids open nothing. Answers how many were
 * still closed.
 */
export const POST = apiRoute({
  scope: "profile.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const body = await jsonBody(request);
    const ids = body.ids;
    if (
      ids !== undefined &&
      ids !== null &&
      (!Array.isArray(ids) ||
        ids.length === 0 ||
        ids.length > 50 ||
        ids.some((id) => typeof id !== "string" || !ID.test(id)))
    )
      throw new ApiFailure(
        "invalid_request",
        "ids must be a list of 1 to 50 transfer ids.",
      );
    const opened = await db((client) =>
      openGifts(client, Array.isArray(ids) ? (ids as string[]) : null),
    );
    return { data: { opened } };
  },
});
