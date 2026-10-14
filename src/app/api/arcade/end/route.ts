import { apiRoute } from "@/server/api/route";
import {
  ACTIVE_SECONDS_MAX,
  endRequestSchema,
} from "@/features/arcade/contracts";
import { endPlay } from "@/features/arcade/server/arcade-calls";
import { bodyOf } from "@/features/arcade/server/route-input";
import { arcadeRefusal } from "@/features/arcade/server/refusals";
import { forgetPlays, recallPlay } from "@/features/arcade/server/play-memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Fechar, sent with `sendBeacon` as the page goes: the play ends, with the
 * active seconds no beat had written yet, and Redis forgets it, so a beat
 * sent after this one is answered by the database (closed) rather than from
 * the memory of a play that was running.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  noStore: true,
  refusal: arcadeRefusal,
  handle: async ({ request, identity, db }) => {
    const asked = await bodyOf(request, endRequestSchema);
    const play = await recallPlay(
      asked.instance_id,
      identity.profileId,
      asked.frame_id,
    );
    await db((client) =>
      endPlay(
        client,
        asked.instance_id,
        asked.frame_id,
        Math.min(
          ACTIVE_SECONDS_MAX,
          (play?.pendingSeconds ?? 0) + asked.active_seconds,
        ),
      ),
    );
    await forgetPlays([asked.instance_id]);
    return new Response(null, { status: 204 });
  },
});
