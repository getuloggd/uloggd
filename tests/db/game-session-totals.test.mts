import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";
import { GAME_SESSION_TOTALS } from "../../src/features/activity/server/api/game-session-totals";

/**
 * The totals under a game's own log: sessions, minutes and days played.
 *
 * `days` added up each session's own span, so two sessions on one evening
 * read as two days, and a weekend session that overlapped another was counted
 * twice. The live session still open counted as a session too. This runs the
 * route's own statement against sessions that hit each of those cases.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";
const GAME = 1074;

test(
  "each calendar day counts once, and the open session not at all",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const add = (
        played: string,
        ended: string | null,
        minutes: number | null,
        open = false,
      ) =>
        tx.query(
          `insert into public.diary_entries
           (profile_id, igdb_id, game_slug, played_on, ended_on, minutes,
            open_since)
         values ($1, $2, 'super-mario-bros', $3::date, $4::date, $5,
                 case when $6 then now() else null end)`,
          [owner, GAME, played, ended, minutes, open],
        );
      // Two sessions on the 1st: one day, not two.
      await add("2026-03-01", null, 30);
      await add("2026-03-01", null, 45);
      // The 3rd to the 5th, and a session on the 4th inside it: three days.
      await add("2026-03-03", "2026-03-05", 120);
      await add("2026-03-04", null, 15);
      // The live session, still open: not a session, not a day, no minutes.
      await add("2026-03-09", null, null, true);

      await tx.become("authenticated", owner);
      const [totals] = await tx.query<{
        sessions: number;
        minutes: string;
        days: number;
      }>(GAME_SESSION_TOTALS, [GAME, owner, null]);
      assert.equal(totals.sessions, 4);
      assert.equal(Number(totals.minutes), 210);
      // 1st, 3rd, 4th, 5th. The old sum said 1 + 1 + 3 + 1 + 1 = 7.
      assert.equal(totals.days, 4);
    });
  },
);

test("nothing logged is zero everywhere, not null", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { role: "USER" });
    await tx.become("authenticated", owner);
    const [totals] = await tx.query<{
      sessions: number;
      minutes: string;
      days: number;
    }>(GAME_SESSION_TOTALS, [GAME, owner, null]);
    assert.deepEqual(
      { ...totals, minutes: Number(totals.minutes) },
      { sessions: 0, minutes: 0, days: 0 },
    );
  });
});
