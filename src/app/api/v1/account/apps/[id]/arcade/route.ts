import { ApiFailure, apiRoute } from "@/server/api/route";
import { readApp } from "@/features/developers/server/apps";
import { enableArcadeRequestSchema } from "@/features/arcade/contracts";
import {
  readEligibility,
  readOwnerView,
} from "@/features/arcade/server/readers";
import { enableArcadeApp } from "@/features/arcade/server/arcade-calls";
import { appIdFrom, bodyOf } from "@/features/arcade/server/route-input";
import {
  arcadeFailure,
  arcadeRefusal,
} from "@/features/arcade/server/refusals";
import { arcadeTermsSha256 } from "@/features/arcade/server/terms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const missing = () =>
  new ApiFailure("not_found", "No app of yours with that id.", {
    reason: "app_not_found",
  });

/**
 * A developer app's place on Arcade: what stands between its owner and
 * publishing, and the game itself once it is there. Session only, as every
 * Arcade route in phase 1; the database checks the rest (the allowlist, the
 * second factor, the age, the terms) and says which one failed.
 */
export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    return {
      data: await db(async (client) => {
        if (!(await readApp(client, appId))) throw missing();
        return {
          eligibility: await readEligibility(client),
          app: await readOwnerView(client, appId),
        };
      }),
    };
  },
});

/** Puts the app on Arcade: reserves the slug and records the terms accepted. */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  status: 201,
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    const asked = await bodyOf(request, enableArcadeRequestSchema);
    const sha256 = arcadeTermsSha256();
    if (!sha256) throw arcadeFailure("terms_required");
    return {
      data: await db(async (client) => {
        if (!(await readApp(client, appId))) throw missing();
        await enableArcadeApp(client, appId, asked.slug, {
          version: asked.terms_version,
          sha256,
        });
        return { app: await readOwnerView(client, appId) };
      }),
    };
  },
});
