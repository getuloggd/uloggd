import { ApiFailure, apiRoute } from "@/server/api/route";
import { grantPatchSchema } from "@/features/arcade/contracts";
import {
  forgetGrant,
  revokeGrant,
  setNickname,
} from "@/features/arcade/server/arcade-calls";
import { readOpenPlays } from "@/features/arcade/server/readers";
import { bodyOf, grantAppIdFrom } from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";
import { forgetPlays } from "@/features/arcade/server/play-memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The nickname a game knows the caller by; the game is told it changed. */
export const PATCH = apiRoute({
  sessionOnly: true,
  bucket: "write",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = grantAppIdFrom(request);
    const { nickname } = await bodyOf(request, grantPatchSchema);
    return {
      data: {
        grant: await db((client) => setNickname(client, appId, nickname)),
      },
    };
  },
});

/**
 * Revogar keeps the caller's id for the game; `?forget=true` (Esquecer este
 * jogo) gives a new one next time. Either way issuance stops at once, the
 * game's server is told through a data event, and a running frame hears it
 * on its next heartbeat: the caller's open plays of the game are forgotten
 * in Redis, whose memory of them still holds the scopes from before, so
 * that beat asks the database.
 */
export const DELETE = apiRoute({
  sessionOnly: true,
  bucket: "write",
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    const appId = grantAppIdFrom(request);
    const forget = new URL(request.url).searchParams.get("forget");
    if (forget !== null && forget !== "true" && forget !== "false")
      throw new ApiFailure("invalid_request", "forget must be true or false.");
    const open = await db(async (client) => {
      await (forget === "true"
        ? forgetGrant(client, appId)
        : revokeGrant(client, appId));
      return readOpenPlays(client, appId);
    });
    await forgetPlays(open);
    return { data: null };
  },
});
