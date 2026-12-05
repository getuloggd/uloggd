import { apiRoute } from "@/server/api/route";
import { readTransfers } from "@/features/wallet/server/mineral-transfers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The wallet: what has been earned, and what has changed hands.
 *
 * The grants policy is `using (true)` (a wallet is public the way a level is),
 * so the profile clause here is the scoping, not the index hint it looks
 * like. The transfers are the owner's own and stay that way; each says when
 * its recipient unwrapped it (`opened_at`, null while it waits in the
 * wallet as a gift) and whether its sender confirmed it was them.
 */
export const GET = apiRoute({
  scope: "profile.read",
  bucket: "read",
  handle: async ({ identity, db }) =>
    db(async (client) => {
      const { rows: grants } = await client.query(
        `select level, mineral, created_at
           from public.mineral_grants
          where profile_id = $1
          order by level desc`,
        [identity.profileId],
      );
      const transfers = await readTransfers(client, identity.profileId);
      return { data: { grants, transfers } };
    }),
});

/**
 * Collecting what a level owes.
 *
 * Idempotent by construction: the grant rows are keyed on the profile and the
 * level, so asking twice inserts nothing the second time and answers with an
 * empty list. Nothing owed is the common case and says nothing at all.
 */
export const POST = apiRoute({
  scope: "profile.write",
  bucket: "write",
  handle: async ({ db }) => {
    const claimed = await db(async (client) => {
      const { rows } = await client.query(
        "select level, mineral from public.claim_level_minerals()",
      );
      return rows;
    });
    return { data: claimed };
  },
});
