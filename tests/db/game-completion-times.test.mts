import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * The community's time to beat (0151): the median of what people who
 * finished a game recorded, from public libraries only and from five people
 * on, so nobody's own time can be read back from it.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

/** Ids well outside the catalogue, so the site's real rows are not in the way. */
const GAME = 990_101;
const OTHER = 990_102;

async function finish(
  tx: Tx,
  game: number,
  minutes: number[],
  profile: Record<string, string> = {},
  status = "COMPLETED",
) {
  const ids: string[] = [];
  for (const time of minutes) {
    const id = await makeProfile(tx, profile);
    await tx.query(
      `insert into public.user_games (profile_id, igdb_id, game_slug, status, playtime_minutes)
       values ($1, $2, $3, $4::"GameStatus", $5)`,
      [id, game, `completion-fixture-${game}`, status, time],
    );
    ids.push(id);
  }
  return ids;
}

async function rebuild(tx: Tx) {
  await tx.query("reset role");
  await tx.query("set local role uloggd_backend");
  await tx.query("select private.rebuild_game_completion_times()");
  await tx.query("reset role");
}

async function timeOf(tx: Tx, game: number) {
  await tx.become("anon");
  const [row] = await tx.query<{ players: number; median_minutes: number }>(
    `select players, median_minutes from public.game_completion_times where igdb_id = $1`,
    [game],
  );
  await tx.query("reset role");
  return row ?? null;
}

test("five finishers give a median; four give nothing", { skip }, async () => {
  await withRollback(async (tx) => {
    await finish(tx, GAME, [600, 660, 720, 780, 6000]);
    await finish(tx, OTHER, [300, 320, 340, 360]);
    await rebuild(tx);
    assert.deepEqual(await timeOf(tx, GAME), {
      players: 5,
      median_minutes: 720,
    });
    assert.equal(await timeOf(tx, OTHER), null, "four people made a median");
  });
});

test(
  "hidden libraries, private accounts, unfinished games and no time stay out",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      await finish(tx, GAME, [600, 600, 600, 600]);
      await finish(tx, GAME, [9000], { library_visibility: "FOLLOWERS" });
      await finish(tx, GAME, [9000], { library_visibility: "PRIVATE" });
      await finish(tx, GAME, [9000], { is_private: "true" });
      await finish(tx, GAME, [9000], {}, "PLAYING");
      await finish(tx, GAME, [0]);
      await rebuild(tx);
      assert.equal(
        await timeOf(tx, GAME),
        null,
        "a hidden or unfinished library made up the fifth person",
      );
    });
  },
);

test("a banned account is left out", { skip }, async () => {
  await withRollback(async (tx) => {
    await finish(tx, GAME, [600, 600, 600, 600]);
    const [banned] = await finish(tx, GAME, [600]);
    await tx.query(
      `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
       values ($1, null, 'fixture', $1)
       on conflict (profile_id) do update set banned_until = null`,
      [banned],
    );
    await rebuild(tx);
    assert.equal(await timeOf(tx, GAME), null);
  });
});

test("a game that falls under five loses its row", { skip }, async () => {
  await withRollback(async (tx) => {
    const ids = await finish(tx, GAME, [600, 600, 600, 600, 600]);
    await rebuild(tx);
    assert.equal((await timeOf(tx, GAME))?.players, 5);
    await tx.query(
      `update public.profiles set library_visibility = 'PRIVATE' where id = $1`,
      [ids[0]],
    );
    await rebuild(tx);
    assert.equal(await timeOf(tx, GAME), null, "a stale median stayed");
  });
});

test(
  "no browser role writes the table or runs the rebuild",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const id = await makeProfile(tx);
      await tx.become("authenticated", id);
      assert.equal(
        await tx.attempt(
          `insert into public.game_completion_times (igdb_id, players, median_minutes) values ($1, 5, 60)`,
          [GAME],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt(`select private.rebuild_game_completion_times()`),
        "42501",
      );
    });
  },
);
