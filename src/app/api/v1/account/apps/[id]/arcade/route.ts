import { ApiFailure, apiRoute } from "@/server/api/route";
import { readApp } from "@/features/developers/server/apps";
import { ARCADE_DEVELOPER_TERMS_VERSION } from "@/features/legal/legal-content";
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

/** The version named is the one input a `terms_required` here is about. */
const notCurrent = () =>
  arcadeFailure("terms_required", { field: "terms_version" });

function enableRefusal(error: unknown) {
  const refusal = arcadeRefusal(error);
  return refusal?.extra?.reason === "terms_required" ? notCurrent() : refusal;
}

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

/**
 * Puts the app on Arcade: reserves the slug and records the terms accepted.
 * The hash recorded is of the text this build shows, so a version other
 * than this build's is refused before the database, as the terms route
 * does: while a deploy rolls, the database may already call a newer version
 * current, and an older replica would otherwise record its own text under
 * that version's name, an acceptance of terms the developer was never shown.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  status: 201,
  refusal: enableRefusal,
  handle: async ({ request, db }) => {
    const appId = appIdFrom(request);
    const asked = await bodyOf(request, enableArcadeRequestSchema);
    const sha256 = arcadeTermsSha256();
    if (!sha256 || asked.terms_version !== ARCADE_DEVELOPER_TERMS_VERSION)
      throw notCurrent();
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
