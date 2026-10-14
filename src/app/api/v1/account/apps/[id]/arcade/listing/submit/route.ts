import { apiRoute } from "@/server/api/route";
import { readOwnerView } from "@/features/arcade/server/readers";
import { submitListing } from "@/features/arcade/server/arcade-calls";
import { appIdFrom } from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";
import { sendArcadeMail } from "@/features/arcade/server/arcade-mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Sends the draft for review. A recent sign-in, because what a store page
 * says reaches players once approved, and the owner is emailed so a session
 * that was not theirs is noticed.
 */
export const POST = apiRoute({
  sessionOnly: true,
  recentSignIn: true,
  bucket: "write",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    const view = await db(async (client) => {
      await submitListing(client, appId);
      return readOwnerView(client, appId);
    });
    const listing = view?.listing.pending ?? null;
    void sendArcadeMail(
      appId,
      view?.listing.approved?.name ?? listing?.name ?? view?.slug ?? null,
      { kind: "listing_submitted" },
    );
    return { data: { listing } };
  },
});
