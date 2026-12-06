import { apiRoute } from "@/server/api/route";
import { claimMissionRewards } from "@/features/missions/server/mission-read";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Paying the caller's Missões rewards: one mineral draw per draw owed by a
 * completed challenge or a streak mark, at the level minerals' odds
 * (`public.claim_mission_rewards`, migration 0158). Safe to repeat: each
 * draw has one row in the ledger, so a second call pays nothing and answers
 * with an empty list. Refused with `reason` (and `available_at` for a new
 * account) while the mineral rules do not trust the account yet; what was
 * reached waits for it.
 */
export const POST = apiRoute({
  scope: "profile.write",
  bucket: "write",
  handle: ({ db }) =>
    db(async (client) => ({
      data: { paid: await claimMissionRewards(client) },
    })),
});
