import { ApiFailure, apiRoute } from "@/server/api/route";
import { releaseDraftInputSchema } from "@/features/arcade/contracts";
import { readOwnerView } from "@/features/arcade/server/readers";
import { saveRelease } from "@/features/arcade/server/arcade-calls";
import {
  appIdFrom,
  bodyOf,
  canonicalRelease,
  releaseIdFrom,
} from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Replaces a draft release whole; a submitted one never changes. */
export const PUT = apiRoute({
  sessionOnly: true,
  bucket: "write",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    const releaseId = releaseIdFrom(request);
    const fields = canonicalRelease(
      await bodyOf(request, releaseDraftInputSchema),
    );
    return {
      data: await db(async (client) => {
        await saveRelease(client, appId, releaseId, fields);
        const view = await readOwnerView(client, appId);
        const release = view?.releases.find((one) => one.id === releaseId);
        if (!release)
          throw new ApiFailure("internal", "The release could not be read.");
        return { release };
      }),
    };
  },
});
