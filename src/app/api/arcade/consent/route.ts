import { createHash } from "node:crypto";
import { apiRoute } from "@/server/api/route";
import { consentRequestSchema } from "@/features/arcade/contracts";
import {
  ARCADE_CONSENT_VERSION,
  arcadeConsentText,
} from "@/features/arcade/consent";
import { readConsentContext } from "@/features/arcade/server/readers";
import { grantScopes } from "@/features/arcade/server/arcade-calls";
import { bodyOf } from "@/features/arcade/server/route-input";
import {
  arcadeFailure,
  arcadeRefusal,
} from "@/features/arcade/server/refusals";
import {
  carries,
  keepPlay,
  recallPlay,
} from "@/features/arcade/server/play-memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The player's consent to `identify` (LGPD arts. 8 and 9).
 *
 * The text is rendered here, from the same function the dialog drew it with
 * and the fields of the caller's own play, never taken from the request, and
 * its sha256 is stored with the grant: the proof of what was shown (art. 8
 * §2) is only one if the browser could not have chosen it. A version this
 * build does not render is refused rather than hashed as something else.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  noStore: true,
  refusal: arcadeRefusal,
  handle: async ({ request, identity, db }) => {
    const asked = await bodyOf(request, consentRequestSchema);
    if (asked.consent_version !== ARCADE_CONSENT_VERSION)
      throw arcadeFailure("fields_invalid", { field: "consent_version" });

    const granted = await db(async (client) => {
      const context = await readConsentContext(client, asked.instance_id);
      if (!context) throw arcadeFailure("play_not_found");
      const text = arcadeConsentText(asked.locale, context);
      return grantScopes(client, asked.instance_id, {
        scopes: asked.scopes,
        nickname: asked.nickname,
        version: ARCADE_CONSENT_VERSION,
        sha256: createHash("sha256").update(text, "utf8").digest("hex"),
      });
    });

    // The remembered play follows at once: the next heartbeat would
    // otherwise answer the scopes from before, and the host would read that
    // as the grant being taken away.
    const play = await recallPlay(asked.instance_id, identity.profileId, null);
    if (play && carries(play))
      await keepPlay(asked.instance_id, { ...play, scopes: granted.scopes });

    return { scopes: granted.scopes, nickname: granted.nickname };
  },
});
