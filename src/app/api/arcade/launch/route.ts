import { apiRoute } from "@/server/api/route";
import { UUID } from "@/server/api/path";
import {
  ARCADE_SLUG,
  launchRequestSchema,
  type LaunchResponse,
} from "@/features/arcade/contracts";
import { parseArcadeUrl, parseOverrideUrl } from "@/features/arcade/url-rules";
import { requestSiteHosts } from "@/shared/security/content-security-policy";
import { launchArcadeApp } from "@/features/arcade/server/arcade-calls";
import { bodyOf, e2eOrigins } from "@/features/arcade/server/route-input";
import {
  arcadeFailure,
  arcadeRefusal,
} from "@/features/arcade/server/refusals";
import {
  frameAllowFor,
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
 *
 * `override` (by app id) opens the owner's development URL, a test play on
 * its origin, under its own rules (`parseOverrideUrl`): plain http and any
 * port on the owner's machine, never the host the site was asked on.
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
      const verdict =
        asked.kind === "override"
          ? parseOverrideUrl(launched.entry_url, {
              siteHost: requestSiteHosts(
                request.headers,
                new URL(request.url).hostname,
              ),
            })
          : parseArcadeUrl(launched.entry_url, "entry", {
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
      // A development URL on the owner's machine may reach it; nothing else
      // reaches the local network (`launch-policy.ts`).
      allow: frameAllowFor(record.origin, {
        developmentUrl: asked.kind === "override",
      }),
      heartbeat_seconds: heartbeatSeconds(),
      // The bridge builds the launch URL with these (`arcade.md` 3.5): the
      // request's own, already validated.
      platform: asked.platform,
      locale: asked.locale,
    };
    return launch;
  },
});
