import { apiRoute } from "@/server/api/route";
import { listingDraftInputSchema } from "@/features/arcade/contracts";
import { readOwnerView } from "@/features/arcade/server/readers";
import { saveListing } from "@/features/arcade/server/arcade-calls";
import { appIdFrom, bodyOf } from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The store page's one draft, created or replaced whole. Players keep seeing
 * the approved snapshot until a moderator approves a submitted revision.
 */
export const PUT = apiRoute({
  sessionOnly: true,
  bucket: "write",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    const fields = await bodyOf(request, listingDraftInputSchema);
    return {
      data: await db(async (client) => {
        await saveListing(client, appId, fields);
        const view = await readOwnerView(client, appId);
        return { listing: view?.listing.draft ?? null };
      }),
    };
  },
});
