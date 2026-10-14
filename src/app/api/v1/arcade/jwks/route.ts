import {
  arcadeJwks,
  arcadeSigningAvailable,
} from "@/features/arcade/server/identity-keys";
import { identityUnavailable } from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The public keys a game's server verifies identity and event tokens with:
 * every key in `sign` or `verify` state, so a rotation never strands a
 * token signed a moment ago. A plain handler: the answer is the same for
 * everybody, and shared caches (Cloudflare's included) may keep it for five
 * minutes, which is also the most the SDK's verifier keeps it.
 *
 * Without keys on this replica the answer is 503, never an empty set: a
 * verifier caching "no keys" for five minutes would refuse every token.
 */
export const GET = async () => {
  if (!arcadeSigningAvailable())
    return identityUnavailable({ "Cache-Control": "no-store" });
  return Response.json(arcadeJwks(), {
    headers: {
      "Cache-Control": "public, max-age=300, stale-while-revalidate=60",
    },
  });
};
