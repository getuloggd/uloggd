import { apiRoute } from "@/server/api/route";
import {
  identityRequestSchema,
  type IdentityResponse,
} from "@/features/arcade/contracts";
import { identityClaims } from "@/features/arcade/server/arcade-calls";
import { bodyOf } from "@/features/arcade/server/route-input";
import {
  arcadeRefusal,
  identityUnavailable,
} from "@/features/arcade/server/refusals";
import {
  arcadeSigningAvailable,
  signArcadeToken,
} from "@/features/arcade/server/identity-keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** How long an identity token lives: one login, to one app (`arcade.md` 5.2). */
const TOKEN_SECONDS = 300;

/**
 * `getIdentityToken`: a five-minute token the game's server verifies offline
 * against the JWKS. The database decides whether to issue (the caller's own
 * recent play, an unrevoked `identify` grant or the review persona, a
 * playable app or the right to review or test it, the nonce's shape, the
 * rate limits) and returns the claims; this route only signs them. No key
 * on this replica: 503, before anything is spent.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  noStore: true,
  refusal: arcadeRefusal,
  handle: async ({ request, db }) => {
    if (!arcadeSigningAvailable()) return identityUnavailable();
    const asked = await bodyOf(request, identityRequestSchema);
    const claims = await db((client) =>
      identityClaims(client, asked.instance_id, asked.nonce),
    );
    const issuedAt = Math.floor(Date.now() / 1000);
    const expires = issuedAt + TOKEN_SECONDS;
    const token = signArcadeToken("uloggd-arcade-id+jwt", {
      aud: claims.aud,
      sub: claims.sub,
      nickname: claims.nickname,
      scope: claims.scope,
      iid: claims.iid,
      mode: claims.mode,
      nonce: asked.nonce,
      iat: issuedAt,
      exp: expires,
    });
    const answer: IdentityResponse = {
      token,
      expires_at: new Date(expires * 1000).toISOString(),
    };
    return answer;
  },
});
