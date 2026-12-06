import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Missões (migration 0156): three daily missions, the same for everybody,
 * the day counted in America/Sao_Paulo, recorded only by the database.
 *
 * Each mission is exercised the way the site writes its rows, so the
 * statement-level triggers record it; undoing and redoing the same thing
 * the same day counts once; an import counts nothing; the day turns at
 * 03:00 UTC; a failing recorder never fails the write; the owner's read
 * heals what a trigger lost; and the tables are read by their owner alone
 * and written by nobody.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function today(tx: Tx) {
  const [row] = await tx.query<{ day: string }>(
    "select private.mission_day(now())::text as day",
  );
  return row.day;
}

/** The caller's progress rows, as the owner of the tables sees them. */
async function progress(tx: Tx, profile: string) {
  await tx.query("reset role");
  const rows = await tx.query<{ day: string; slug: string; target: string }>(
    `select day::text, slug, target from public.mission_progress
      where profile_id = $1 order by day, slug, target`,
    [profile],
  );
  return rows.map((row) => `${row.day} ${row.slug} ${row.target}`);
}

async function missionDays(tx: Tx, profile: string) {
  await tx.query("reset role");
  return tx.query<{ day: string; done: number; complete: boolean }>(
    `select day::text, done, complete from public.mission_days
      where profile_id = $1 order by day`,
    [profile],
  );
}

/** Makes the day's plan exactly these missions, before anything is recorded. */
async function planFor(tx: Tx, day: string, slugs: string[]) {
  await tx.query("reset role");
  await tx.query(
    `insert into public.mission_days_plan (day, slugs) values ($1, $2)
     on conflict (day) do update set slugs = excluded.slugs`,
    [day, slugs],
  );
}

async function session(
  tx: Tx,
  owner: string,
  game: number,
  createdAt?: string,
  playedOn?: string,
) {
  await tx.query("reset role");
  await tx.query(
    `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, created_at)
     values ($1, $2::int, 'game-' || $2::int, coalesce($4::date, current_date), coalesce($3::timestamptz, now()))`,
    [owner, game, createdAt ?? null, playedOn ?? null],
  );
}

test(
  "a session counts for the São Paulo day it was logged, not the day it says it was played",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const day = await today(tx);
      await session(tx, me, 7001, undefined, "2020-01-01");
      assert.deepEqual(await progress(tx, me), [`${day} log-session 7001`]);
    }),
);

test("the day turns at midnight in São Paulo, 03:00 UTC", { skip }, () =>
  withRollback(async (tx) => {
    const me = await makeProfile(tx);
    await session(tx, me, 7002, "2026-05-02T02:59:59Z");
    await session(tx, me, 7003, "2026-05-02T03:00:00Z");
    assert.deepEqual(await progress(tx, me), [
      "2026-05-01 log-session 7002",
      "2026-05-02 log-session 7003",
    ]);
  }),
);

test(
  "everybody gets the same three missions a day, written once and kept",
  { skip },
  () =>
    withRollback(async (tx) => {
      await tx.query("reset role");
      const [first] = await tx.query<{ slugs: string[] }>(
        "select private.ensure_mission_plan('2031-03-04') as slugs",
      );
      assert.equal(first.slugs.length, 3);
      const catalogue = (
        await tx.query<{ slug: string }>(
          'select slug from public.missions order by "position"',
        )
      ).map((row) => row.slug);
      assert.deepEqual(
        first.slugs,
        catalogue.filter((slug) => first.slugs.includes(slug)),
        "in the catalogue's order",
      );
      // A mission switched off later does not change a day already written.
      await tx.query(
        "update public.missions set active = false where slug = $1",
        [first.slugs[0]],
      );
      const [again] = await tx.query<{ slugs: string[] }>(
        "select private.ensure_mission_plan('2031-03-04') as slugs",
      );
      assert.deepEqual(again.slugs, first.slugs);
      // And a day not yet written leaves it out.
      const [next] = await tx.query<{ slugs: string[] }>(
        "select private.ensure_mission_plan('2031-03-05') as slugs",
      );
      assert.ok(!next.slugs.includes(first.slugs[0]));
    }),
);

test(
  "removing a game and adding it back the same day counts once",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const day = await today(tx);
      await planFor(tx, day, ["log-session", "add-game", "rate-game"]);
      await tx.become("authenticated", me);
      for (let round = 0; round < 3; round++) {
        await tx.query(
          "select public.set_game_card_action(7010, 'game-7010', 'status', true, 'BACKLOG')",
        );
        await tx.query("select public.remove_game_from_library(7010)");
      }
      assert.deepEqual(await progress(tx, me), [`${day} add-game 7010`]);
      assert.deepEqual(await missionDays(tx, me), [
        { day, done: 1, complete: false },
      ]);
    }),
);

test(
  "rating counts when a rating is given or changed, not when it is taken away",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const day = await today(tx);
      await tx.become("authenticated", me);
      await tx.query(
        "select public.set_game_card_action(7020, 'game-7020', 'status', true, 'BACKLOG')",
      );
      await tx.query("select public.set_game_rating(7020, 'game-7020', null)");
      assert.deepEqual(await progress(tx, me), [`${day} add-game 7020`]);
      await tx.become("authenticated", me);
      await tx.query("select public.set_game_rating(7020, 'game-7020', 80)");
      await tx.query("select public.set_game_rating(7020, 'game-7020', 90)");
      // A new game rated in one go is added and rated.
      await tx.query("select public.set_game_rating(7021, 'game-7021', 70)");
      assert.deepEqual(await progress(tx, me), [
        `${day} add-game 7020`,
        `${day} add-game 7021`,
        `${day} rate-game 7020`,
        `${day} rate-game 7021`,
      ]);
    }),
);

test("a game added to a list counts for whoever added it", { skip }, () =>
  withRollback(async (tx) => {
    const me = await makeProfile(tx);
    const friend = await makeProfile(tx);
    const day = await today(tx);
    await tx.query("reset role");
    const [collection] = await tx.query<{ id: string }>(
      "insert into public.game_lists (profile_id, name) values ($1, 'Picks') returning id",
      [me],
    );
    await tx.become("authenticated", me);
    await tx.query("select public.add_game_to_list($1, 7030, 'game-7030')", [
      collection.id,
    ]);
    // A collaborator's pick is theirs (game_list_items.added_by).
    await tx.query("reset role");
    await tx.query(
      `insert into public.game_list_items (list_id, igdb_id, game_slug, added_by)
         values ($1, 7031, 'game-7031', $2)`,
      [collection.id, friend],
    );
    assert.deepEqual(await progress(tx, me), [
      `${day} add-to-list ${collection.id}:7030`,
    ]);
    assert.deepEqual(await progress(tx, friend), [
      `${day} add-to-list ${collection.id}:7031`,
    ]);
  }),
);

test(
  "a Backloggd import adds games without completing any mission",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const day = await today(tx);
      const items = Array.from({ length: 5 }, (_, i) => ({
        igdb_id: 7100 + i,
        game_slug: `imported-${i}`,
        status: "COMPLETED",
        playing: false,
        backlog: false,
        wishlist: false,
        quick_rating: 80,
      }));
      await tx.query("reset role");
      const [run] = await tx.query<{ id: string }>(
        `insert into public.backloggd_imports
           (profile_id, source_username, status, source_count, validated_count, items)
         values ($1, 'someone', 'PREVIEWED', 5, 5, $2::jsonb) returning id`,
        [me, JSON.stringify(items)],
      );
      await tx.become("authenticated", me);
      const [answer] = await tx.query<{ result: { importedCount: number } }>(
        "select public.commit_backloggd_import($1) as result",
        [run.id],
      );
      assert.equal(answer.result.importedCount, 5);
      // The read's second pass tells the imported rows apart too.
      await tx.become("authenticated", me);
      await tx.query("select public.settle_my_missions()");
      assert.deepEqual(await progress(tx, me), []);
      // The flag is the import's alone: a game added after it counts.
      await tx.become("authenticated", me);
      await tx.query("select public.set_game_rating(7200, 'game-7200', 60)");
      assert.deepEqual(await progress(tx, me), [
        `${day} add-game 7200`,
        `${day} rate-game 7200`,
      ]);
    }),
);

test(
  "a day is done with one of its missions and complete with all three; others do not count",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const day = await today(tx);
      await planFor(tx, day, ["log-session", "add-game", "rate-game"]);
      await tx.query("reset role");
      const [list] = await tx.query<{ id: string }>(
        "insert into public.game_lists (profile_id, name) values ($1, 'Picks') returning id",
        [me],
      );
      await tx.become("authenticated", me);
      await tx.query("select public.add_game_to_list($1, 7300, 'game-7300')", [
        list.id,
      ]);
      assert.deepEqual(await missionDays(tx, me), [], "not one of the day's");
      await session(tx, me, 7300);
      assert.deepEqual(await missionDays(tx, me), [
        { day, done: 1, complete: false },
      ]);
      await tx.become("authenticated", me);
      await tx.query("select public.set_game_rating(7300, 'game-7300', 100)");
      assert.deepEqual(await missionDays(tx, me), [
        { day, done: 3, complete: true },
      ]);
      // Deleting what did it does not take the day back.
      await tx.become("authenticated", me);
      await tx.query("select public.remove_game_from_library(7300)");
      await tx.query("reset role");
      await tx.query("delete from public.diary_entries where profile_id = $1", [
        me,
      ]);
      assert.deepEqual(await missionDays(tx, me), [
        { day, done: 3, complete: true },
      ]);
    }),
);

test(
  "a recorder that fails leaves the write standing, and the owner's read records it",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const day = await today(tx);
      await tx.query("reset role");
      const [original] = await tx.query<{ body: string }>(
        "select pg_get_functiondef('private.ensure_mission_plan(date)'::regprocedure) as body",
      );
      await tx.query(`create or replace function private.ensure_mission_plan(target date)
        returns text[] language plpgsql as $$ begin raise exception 'broken on purpose'; end $$`);
      await session(tx, me, 7400);
      const [entry] = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.diary_entries where profile_id = $1",
        [me],
      );
      assert.equal(entry.n, 1, "the session was written");
      assert.deepEqual(await progress(tx, me), []);

      await tx.query(original.body);
      await tx.become("authenticated", me);
      const [settled] = await tx.query<{ day: string }>(
        "select public.settle_my_missions()::text as day",
      );
      assert.equal(settled.day, day);
      assert.deepEqual(await progress(tx, me), [`${day} log-session 7400`]);
    }),
);

test(
  "missions are read by their owner only and written by nobody",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const stranger = await makeProfile(tx);
      const day = await today(tx);
      await planFor(tx, day, ["log-session", "add-game", "rate-game"]);
      await session(tx, me, 7500);

      await tx.become("authenticated", me);
      assert.equal(
        (
          await tx.query(
            "select 1 from public.mission_progress where profile_id = $1",
            [me],
          )
        ).length,
        1,
      );
      assert.equal(
        (
          await tx.query(
            "select 1 from public.mission_days where profile_id = $1",
            [me],
          )
        ).length,
        1,
      );

      await tx.become("authenticated", stranger);
      assert.equal(
        (
          await tx.query(
            "select 1 from public.mission_progress where profile_id = $1",
            [me],
          )
        ).length,
        0,
      );
      assert.equal(
        (
          await tx.query(
            "select 1 from public.mission_days where profile_id = $1",
            [me],
          )
        ).length,
        0,
      );
      assert.equal(
        await tx.attempt(
          "insert into public.mission_progress (profile_id, day, slug, target) values ($1, current_date, 'add-game', '1')",
          [stranger],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt(
          "insert into public.mission_days (profile_id, day, done, complete) values ($1, current_date, 3, true)",
          [stranger],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt(
          "update public.mission_days_plan set slugs = array['add-game']",
        ),
        "42501",
      );
      assert.equal(await tx.attempt("delete from public.missions"), "42501");
      assert.equal(
        await tx.attempt(
          "select private.record_missions('add_game', array[$1::uuid], array[current_date], array['1'])",
          [stranger],
        ),
        "42501",
      );

      await tx.become("anon");
      assert.equal(
        await tx.attempt("select 1 from public.mission_progress"),
        "42501",
      );
      assert.ok(
        (await tx.query("select slug from public.missions")).length >= 4,
      );
      assert.equal(
        await tx.attempt("select public.settle_my_missions()"),
        "42501",
      );
    }),
);
