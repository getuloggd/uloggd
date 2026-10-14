import { apiRoute } from "@/server/api/route";
import { UUID } from "@/server/api/path";
import {
  ARCADE_SLUG,
  launchRequestSchema,
  type LaunchResponse,
} from "@/features/arcade/contracts";
import { parseArcadeUrl } from "@/features/arcade/url-rules";
import { launchArcadeApp } from "@/features/arcade/server/arcade-calls";
import { bodyOf, e2eOrigins } from "@/features/arcade/server/route-input";
import {
  arcadeFailure,
  arcadeRefusal,
} from "@/features/arcade/server/refusals";
import {
  FRAME_ALLOW,
  frameSandbox,
  heartbeatSeconds,
} from "@/features/arcade/server/launch-policy";
import { keepPlay } from "@/features/arcade/server/play-memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Starts a play. The database decides whether the caller may (the app's
 * state and flags, the developer's ban, the caller's rights for the kind,
 * their age against the rating and the floor, the rate limit) and records
 * it; this route then runs the URL rules on the entry again, so a rule
 * tightened after approval reaches live games at their next launch. A URL
 * that no longer passes rolls the play back: the transaction is the same.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  noStore: true,
  refusal: arcadeRefusal,
  handle: async ({ request, identity, db }) => {
    const asked = await bodyOf(request, launchRequestSchema);
    if (
      asked.kind === "live"
        ? !ARCADE_SLUG.test(asked.target)
        : !UUID.test(asked.target)
    )
      throw arcadeFailure("fields_invalid", { field: "target" });

    const record = await db(async (client) => {
      const launched = await launchArcadeApp(client, asked);
      const verdict = parseArcadeUrl(launched.entry_url, "entry", {
        e2eOrigins: e2eOrigins(),
      });
      if (!verdict.ok || verdict.origin !== launched.origin)
        throw arcadeFailure("not_playable", {
          detail: verdict.ok ? "origin_mismatch" : verdict.reason,
        });
      return { ...launched, entry_url: verdict.href };
    });

    // The heartbeat reads the play from here, and falls back to the
    // database when it is not, so a Redis that is down costs a query. The
    // role and the slug say whether its beats may read the game's shared
    // state: only a player's do.
    await keepPlay(record.instance_id, {
      profileId: identity.profileId,
      appId: record.app_id,
      frameId: record.frame_id,
      lastWriteMs: Date.now(),
      scopes: record.grant?.scopes ?? [],
      pendingSeconds: 0,
      role: record.role,
      slug: record.game.slug,
    });

    const launch: LaunchResponse = {
      ...record,
      sandbox: frameSandbox(record.capabilities),
      allow: [...FRAME_ALLOW],
      heartbeat_seconds: heartbeatSeconds(),
      // The bridge builds the launch URL with these (`arcade.md` 3.5): the
      // request's own, already validated.
      platform: asked.platform,
      locale: asked.locale,
    };
    return launch;
  },
});
