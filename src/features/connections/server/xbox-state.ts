import "server-only";
import { sharedRedis } from "@/integrations/redis/redis-client";
import { logIntegrationFailure } from "@/server/logging/server-log";

/**
 * Marks an Xbox connect state as used, for as long as it could be valid.
 * True for the first arrival, false for any later one: a replayed callback
 * stops here even on another replica, before its code is spent.
 *
 * Without Redis (development, a Redis outage) the claim cannot be shared, and
 * the protections that remain are the ones the protocol gives: the state
 * cookie is deleted on the first answer, the code is single use at Microsoft,
 * and it cannot be redeemed without this browser's PKCE verifier.
 */
export async function claimXboxState(nonce: string): Promise<boolean> {
  const redis = sharedRedis();
  if (!redis) return true;
  try {
    return await redis.setIfAbsent(`xbox:oauth-state:${nonce}`, "1", 600_000);
  } catch (error) {
    logIntegrationFailure("xbox/state-claim", error);
    return true;
  }
}
