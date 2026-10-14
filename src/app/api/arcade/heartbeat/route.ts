import { apiRoute } from "@/server/api/route";
import {
  ACTIVE_SECONDS_MAX,
  heartbeatRequestSchema,
  type HeartbeatResponse,
} from "@/features/arcade/contracts";
import {
  readFramePolicy,
  readPlayRole,
} from "@/features/arcade/server/readers";
import { touchPlay } from "@/features/arcade/server/arcade-calls";
import { bodyOf } from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";
import { cachedAppState } from "@/features/arcade/server/arcade-cache";
import {
  carries,
  keepPlay,
  recallPlay,
  sharedStateSlug,
} from "@/features/arcade/server/play-memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The play row is written at most this often (`arcade.md` 4.5). */
const WRITE_EVERY_MS = 120_000;

/**
 * Every 30 seconds from a running game, bound to its instance and frame id.
 *
 * A kill lands here. For a player's play the game's state comes from Redis
 * (30 s, deleted by every kill path), so a suspended game answers CLOSE 4010
 * within a minute without a query per beat. That key is shared by every
 * play of the game, so it is filled only from whether the game is on the
 * air for players (its live frame policy, which the database also refuses
 * under a global or an app flag), never from one play's answer: a play that
 * ended, a banned player or a reviewer's lapsed claim would otherwise close
 * the game for everybody, and a reviewer's or an owner's play, which may
 * open a suspended or hidden game, would keep it open for everybody.
 *
 * What belongs to one play comes back from the database, uncached: the play
 * row, and the active seconds a reviewer's approval counts, are written
 * every 2 minutes, on every beat of a reviewer's or an owner's play, and on
 * any beat that finds nothing remembered, which is also how a Redis outage
 * degrades: to the database, never to a play that looks dead.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  noStore: true,
  refusal: arcadeRefusal,
  handle: async ({ request, identity, db }): Promise<HeartbeatResponse> => {
    const asked = await bodyOf(request, heartbeatRequestSchema);
    const now = Date.now();
    const play = await recallPlay(
      asked.instance_id,
      identity.profileId,
      asked.frame_id,
    );
    const slug = play && carries(play) ? sharedStateSlug(play) : null;

    if (play && slug) {
      let state: "playable" | "closed" | null;
      try {
        state = await cachedAppState(play.appId, async () => {
          const policy = await db((client) =>
            readFramePolicy(client, "live", slug),
          );
          return policy.app_id === play.appId ? "playable" : "closed";
        });
      } catch {
        state = null;
      }
      if (state === "closed")
        return { state: "closed", close_code: 4010, scopes: [] };
      if (state === "playable" && now - play.lastWriteMs < WRITE_EVERY_MS) {
        // Read again just before writing it back: the consent route may have
        // just added a scope, and the grants route forgets the play when a
        // grant is revoked. Only this beat's seconds are this beat's to add;
        // anything else is taken as it stands now.
        const latest = await recallPlay(
          asked.instance_id,
          identity.profileId,
          asked.frame_id,
        );
        if (latest && carries(latest)) {
          await keepPlay(asked.instance_id, {
            ...latest,
            pendingSeconds: Math.min(
              ACTIVE_SECONDS_MAX,
              (latest.pendingSeconds ?? 0) + asked.active_seconds,
            ),
          });
          return { state: "ok", close_code: null, scopes: latest.scopes ?? [] };
        }
      }
    }

    const { fresh, role } = await db(async (client) => {
      const touched = await touchPlay(
        client,
        asked.instance_id,
        asked.frame_id,
        Math.min(
          ACTIVE_SECONDS_MAX,
          (play?.pendingSeconds ?? 0) + asked.active_seconds,
        ),
      );
      // A memory that lost the role (Redis lost the entry, or an older build
      // wrote it) gets it back here, or every later beat would come here too.
      return {
        fresh: touched,
        role:
          touched.state === "ok"
            ? (play?.role ?? (await readPlayRole(client, asked.instance_id)))
            : undefined,
      };
    });
    if (fresh.state === "ok")
      await keepPlay(asked.instance_id, {
        profileId: identity.profileId,
        appId: fresh.app_id,
        frameId: asked.frame_id,
        lastWriteMs: now,
        scopes: fresh.scopes,
        pendingSeconds: 0,
        ...(role ? { role } : {}),
        slug: fresh.slug,
      });
    return {
      state: fresh.state,
      close_code: fresh.close_code,
      scopes: fresh.scopes,
    };
  },
});
