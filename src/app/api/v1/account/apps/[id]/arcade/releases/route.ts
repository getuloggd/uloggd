import { ApiFailure, apiRoute } from "@/server/api/route";
import { releaseDraftInputSchema } from "@/features/arcade/contracts";
import { readOwnerView } from "@/features/arcade/server/readers";
import { saveRelease } from "@/features/arcade/server/arcade-calls";
import {
  appIdFrom,
  bodyOf,
  canonicalRelease,
} from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every release of the game, newest first, each with its last check. */
export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    const view = await db((client) => readOwnerView(client, appId));
    return { data: view?.releases ?? [] };
  },
});

/**
 * A new draft release. Its URLs go through the static rules first and are
 * stored in their canonical form; the database then checks the denylist and
 * who holds the origin.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  status: 201,
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    const fields = canonicalRelease(
      await bodyOf(request, releaseDraftInputSchema),
    );
    return {
      data: await db(async (client) => {
        const id = await saveRelease(client, appId, null, fields);
        const view = await readOwnerView(client, appId);
        const release = view?.releases.find((one) => one.id === id);
        if (!release)
          throw new ApiFailure("internal", "The release could not be read.");
        return { release };
      }),
    };
  },
});
