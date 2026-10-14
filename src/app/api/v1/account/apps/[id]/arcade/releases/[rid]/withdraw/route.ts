import { ApiFailure, apiRoute } from "@/server/api/route";
import { readOwnerView } from "@/features/arcade/server/readers";
import { withdrawRelease } from "@/features/arcade/server/arcade-calls";
import { appIdFrom, releaseIdFrom } from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Takes a submitted release back out of the review queue. */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    const releaseId = releaseIdFrom(request);
    return {
      data: await db(async (client) => {
        await withdrawRelease(client, appId, releaseId);
        const view = await readOwnerView(client, appId);
        const release = view?.releases.find((one) => one.id === releaseId);
        if (!release)
          throw new ApiFailure("internal", "The release could not be read.");
        return { release };
      }),
    };
  },
});
