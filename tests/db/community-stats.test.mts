import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";

/**
 * uloggd's own popularity and trending (public.game_community_stats), the
 * numbers that replaced IGDB's in every ranking. What they must resist:
 * one person repeating themselves, banned accounts, and old activity
 * passing for new.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";
type Tx = Awaited<Parameters<Parameters<typeof withRollback>[0]>[0]>;

const SPAMMED = 991_001;
const SHARED = 991_002;
const FRESH = 991_003;
const STALE = 991_004;
const BANNED = 991_005;

async function sessions(
  tx: Tx,
  game: number,
  profile: string,
  count: number,
  daysAgo = 0,
) {
  for (let index = 0; index < count; index++)
    await tx.query(
      `insert into public.diary_entries (profile_id, igdb_id, game_slug, created_at)
       values ($1, $2, $3, now() - make_interval(days => $4))`,
      [profile, game, `stats-fixture-${game}`, daysAgo],
    );
}

async function stats(tx: Tx) {
  await tx.query("select private.rebuild_game_community_stats()");
  const rows = await tx.query<{
    igdb_id: number;
    session_count: number;
    popularity_score: number;
    trending_score: number;
    library_count: number;
  }>(
    "select igdb_id, session_count, popularity_score, trending_score, library_count from public.game_community_stats where igdb_id = any($1::integer[])",
    [[SPAMMED, SHARED, FRESH, STALE, BANNED]],
  );
  return new Map(rows.map((row) => [Number(row.igdb_id), row]));
}

test(
  "fifty sessions from one person count as one person",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const spammer = await makeProfile(tx, { role: "USER" });
      await sessions(tx, SPAMMED, spammer, 50);
      for (let index = 0; index < 5; index++)
        await sessions(tx, SHARED, await makeProfile(tx, { role: "USER" }), 1);
      const seen = await stats(tx);
      assert.equal(seen.get(SPAMMED)!.session_count, 1);
      assert.equal(seen.get(SHARED)!.session_count, 5);
      assert(
        seen.get(SHARED)!.popularity_score >
          seen.get(SPAMMED)!.popularity_score,
      );
      assert(
        seen.get(SHARED)!.trending_score > seen.get(SPAMMED)!.trending_score,
      );
    });
  },
);

test(
  "activity from three weeks ago does not trend like today's",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      for (let index = 0; index < 5; index++) {
        await sessions(
          tx,
          FRESH,
          await makeProfile(tx, { role: "USER" }),
          1,
          0,
        );
        await sessions(
          tx,
          STALE,
          await makeProfile(tx, { role: "USER" }),
          1,
          20,
        );
      }
      const seen = await stats(tx);
      assert.equal(
        seen.get(STALE)!.session_count,
        5,
        "still counted as played",
      );
      assert(seen.get(FRESH)!.trending_score > seen.get(STALE)!.trending_score);
      assert.equal(
        seen.get(STALE)!.trending_score,
        0,
        "nothing in the last week",
      );
    });
  },
);

test("a banned account adds nothing", { skip }, async () => {
  await withRollback(async (tx) => {
    const banned = await makeProfile(tx, { role: "USER" });
    const moderator = await makeProfile(tx, { role: "ADMIN" });
    await sessions(tx, BANNED, banned, 3);
    await tx.query(
      `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
       values ($1, null, 'fixture', $2)`,
      [banned, moderator],
    );
    const seen = await stats(tx);
    assert.equal(seen.get(BANNED)?.session_count ?? 0, 0);
    assert.equal(seen.get(BANNED)?.trending_score ?? 0, 0);
  });
});
