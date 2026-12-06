import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";
import {
  addDays,
  missionStreak,
  type MissionDayRow,
} from "../../src/features/missions/mission-streak.ts";

/**
 * Missões, phase 2 (migration 0158): two more daily missions, weekly and
 * monthly challenges joined explicitly and counted over their whole period,
 * rewards paid in minerals once and only to accounts the mineral rules
 * trust, the streak counted by the database exactly as the build counts it,
 * and the badge families fed by what was reached.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function today(tx: Tx) {
  await tx.query("reset role");
  const [row] = await tx.query<{ day: string }>(
    "select private.mission_day(now())::text as day",
  );
  return row.day;
}

/** An account the mineral rules trust: a confirmed email, eight days old. */
async function trusted(tx: Tx) {
  await tx.query("reset role");
  const id = await makeProfile(tx);
  await tx.query("reset role");
  await tx.query(
    "update public.profiles set created_at = now() - interval '8 days' where id = $1",
    [id],
  );
  return id;
}

/** A challenge running today, as a migration would seed one. */
async function challenge(
  tx: Tx,
  slug: string,
  kind: string,
  goal: number,
  draws = 1,
  period = "WEEK",
) {
  await tx.query("reset role");
  await tx.query(
    `insert into public.mission_challenges (slug, period, starts_on, ends_on, kind, goal, reward_draws)
     values ($1, $5, private.mission_day(now()) - 3, private.mission_day(now()) + 3, $2, $3, $4)`,
    [slug, kind, goal, draws, period],
  );
}

async function progress(tx: Tx, profile: string, slug: string) {
  await tx.query("reset role");
  const [row] = await tx.query<{ n: number }>(
    "select private.mission_challenge_progress($1, $2) as n",
    [profile, slug],
  );
  return row.n;
}

async function join(tx: Tx, profile: string, slug: string) {
  await tx.become("authenticated", profile);
  await tx.query("select public.join_mission_challenge($1)", [slug]);
}

async function settle(tx: Tx, profile: string) {
  await tx.become("authenticated", profile);
  await tx.query("select public.settle_my_missions()");
}

async function session(
  tx: Tx,
  owner: string,
  game: number,
  createdAt?: string,
) {
  await tx.query("reset role");
  await tx.query(
    `insert into public.diary_entries (profile_id, igdb_id, game_slug, created_at)
     values ($1, $2::int, 'game-' || $2::int, coalesce($3::timestamptz, now()))`,
    [owner, game, createdAt ?? null],
  );
}

const LONG =
  "A review long enough to say something about the game: its story, its music and how it plays.";

async function slugsRecorded(tx: Tx, profile: string) {
  await tx.query("reset role");
  return (
    await tx.query<{ slug: string }>(
      "select distinct slug from public.mission_progress where profile_id = $1 order by slug",
      [profile],
    )
  ).map((row) => row.slug);
}

test(
  "a review long enough and a shot in the Galeria are daily missions; a short review is not",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      await tx.query("reset role");
      await tx.query(
        `insert into public.reviews (profile_id, igdb_id, game_slug, content)
         values ($1, 8001, 'game-8001', 'Too short.')`,
        [me],
      );
      assert.deepEqual(await slugsRecorded(tx, me), []);
      await tx.query(
        `insert into public.reviews (profile_id, igdb_id, game_slug, content)
         values ($1, 8002, 'game-8002', $2)`,
        [me, LONG],
      );
      await tx.query(
        `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url)
         values ($1, 8003, 'game-8003', 1920, 1080, 'https://cdn.imgchest.com/files/mission-test.webp')`,
        [me],
      );
      assert.deepEqual(await slugsRecorded(tx, me), [
        "share-shot",
        "write-review",
      ]);
    }),
);

test("the database counts the streak exactly as the build does", { skip }, () =>
  withRollback(async (tx) => {
    const day = await today(tx);
    const histories: number[][] = [
      [],
      [0],
      [1],
      [5, 4, 3, 2],
      [7, 6, 5, 4, 3, 2, 1],
      [8, 7, 6, 5, 4, 3, 2, 0],
      [9, 8, 7, 6, 5, 4, 3, 0],
      [
        21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2,
        1,
      ],
      [14, 13, 12, 11, 10, 9, 8, 6, 5, 4, 3, 2, 1],
      [
        30, 29, 28, 27, 26, 25, 24, 22, 20, 19, 18, 17, 16, 15, 14, 12, 11, 2,
        1, 0,
      ],
    ];
    for (const offsets of histories) {
      const me = await makeProfile(tx);
      await tx.query("reset role");
      for (const n of offsets)
        await tx.query(
          "insert into public.mission_days (profile_id, day, done, complete) values ($1, $2::date - $3::int, 1, false)",
          [me, day, n],
        );
      const rows: MissionDayRow[] = offsets.map((n) => ({
        day: addDays(day, -n),
        done: 1,
        complete: false,
      }));
      const expected = missionStreak(rows, day);
      const [sql] = await tx.query<{
        streak: number;
        best: number;
        protections: number;
      }>(
        "select streak, best, protections from private.mission_streak($1, $2::date)",
        [me, day],
      );
      assert.deepEqual(
        sql,
        {
          streak: expected.current,
          best: expected.best,
          protections: expected.protections,
        },
        `history ${offsets.join(",")}`,
      );
    }
  }),
);

test("each kind of challenge counts its whole period", { skip }, () =>
  withRollback(async (tx) => {
    const me = await makeProfile(tx);
    const day = await today(tx);
    await challenge(tx, "test-games", "COMPLETE_GAMES", 2);
    await challenge(tx, "test-days", "COMPLETE_DAYS", 2);
    await challenge(tx, "test-sessions", "SESSIONS", 2);
    await challenge(tx, "test-reviews", "REVIEWS", 2);
    await challenge(tx, "test-curated", "CURATED", 1);
    await tx.query(
      "insert into public.mission_challenge_games (challenge, igdb_id) values ('test-curated', 8105)",
    );

    // Finishing, unfinishing and finishing again is one game.
    await tx.become("authenticated", me);
    for (const status of ["COMPLETED", "PLAYING", "COMPLETED"])
      await tx.query(
        "select public.set_game_card_action(8101, 'game-8101', 'status', true, $1::public.\"GameStatus\")",
        [status],
      );
    assert.equal(await progress(tx, me, "test-games"), 1);

    await tx.query(
      `insert into public.mission_days (profile_id, day, done, complete) values
         ($1, $2::date - 1, 3, true), ($1, $2::date - 2, 1, false), ($1, $2::date - 10, 3, true)`,
      [me, day],
    );
    assert.equal(
      await progress(tx, me, "test-days"),
      1,
      "only days inside the week",
    );

    await session(
      tx,
      me,
      8105,
      new Date(Date.parse(`${day}T15:00:00Z`) - 86_400_000).toISOString(),
    );
    await session(tx, me, 8106);
    await session(tx, me, 8107);
    assert.equal(
      await progress(tx, me, "test-sessions"),
      2,
      "days, not sessions",
    );
    assert.equal(await progress(tx, me, "test-curated"), 1);

    await tx.query(
      `insert into public.reviews (profile_id, igdb_id, game_slug, content) values
         ($1, 8110, 'game-8110', $2), ($1, 8111, 'game-8111', 'Too short.')`,
      [me, LONG],
    );
    assert.equal(await progress(tx, me, "test-reviews"), 1);
  }),
);

test(
  "joining is explicit, counts from the start of the period, and a completed challenge stays",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await trusted(tx);
      await challenge(tx, "test-join", "SESSIONS", 1);
      await tx.query(
        `insert into public.mission_challenges (slug, period, starts_on, ends_on, kind, goal, reward_draws)
         values ('test-later', 'WEEK', private.mission_day(now()) + 10, private.mission_day(now()) + 16, 'SESSIONS', 1, 1)`,
      );
      await session(tx, me, 8201);
      await settle(tx, me);
      await tx.query("reset role");
      assert.equal(
        (
          await tx.query(
            "select 1 from public.mission_challenge_completions where profile_id = $1",
            [me],
          )
        ).length,
        0,
        "not joined, not completed",
      );

      await tx.become("authenticated", me);
      assert.equal(
        await tx.attempt("select public.join_mission_challenge('test-later')"),
        "22023",
      );
      assert.equal(
        await tx.attempt("select public.join_mission_challenge('no-such-one')"),
        "P0002",
      );
      await join(tx, me, "test-join");
      await join(tx, me, "test-join");
      await settle(tx, me);
      await tx.query("reset role");
      assert.equal(
        (
          await tx.query(
            "select 1 from public.mission_challenge_completions where profile_id = $1 and slug = 'test-join'",
            [me],
          )
        ).length,
        1,
        "the session before joining counts",
      );
      await tx.become("authenticated", me);
      assert.equal(
        await tx.attempt("select public.leave_mission_challenge('test-join')"),
        "22023",
      );

      await challenge(tx, "test-leave", "SESSIONS", 5);
      await join(tx, me, "test-leave");
      await tx.query("select public.leave_mission_challenge('test-leave')");
      await tx.query("reset role");
      assert.equal(
        (
          await tx.query(
            "select 1 from public.mission_challenge_entries where profile_id = $1 and slug = 'test-leave'",
            [me],
          )
        ).length,
        0,
      );
    }),
);

test(
  "a reward is paid once, in minerals the wallet counts, and the badges follow",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await trusted(tx);
      const day = await today(tx);
      await challenge(tx, "test-pay", "SESSIONS", 1, 2, "MONTH");
      await session(tx, me, 8301);
      // Seven days in a row up to today: the streak's first mark.
      await tx.query("reset role");
      await tx.query(
        `insert into public.mission_days (profile_id, day, done, complete)
         select $1, $2::date - n, 1, false from generate_series(0, 6) n
         on conflict (profile_id, day) do nothing`,
        [me, day],
      );
      await join(tx, me, "test-pay");

      const before = async () => {
        await tx.query("reset role");
        const [row] = await tx.query<{ total: string }>(
          "select sum(amount)::text as total from public.profile_minerals($1)",
          [me],
        );
        return Number(row.total);
      };
      const start = await before();

      await tx.become("authenticated", me);
      const paid = await tx.query<{
        reward_key: string;
        draw: number;
        mineral: string;
      }>(
        "select reward_key, draw, mineral::text from public.claim_mission_rewards() order by reward_key, draw",
      );
      assert.deepEqual(
        paid.map((row) => `${row.reward_key}#${row.draw}`),
        ["challenge:test-pay#1", "challenge:test-pay#2", "streak:7#1"],
      );
      assert.equal(
        await before(),
        start + 3,
        "profile_minerals counts the draws",
      );

      await tx.become("authenticated", me);
      assert.equal(
        (await tx.query("select * from public.claim_mission_rewards()")).length,
        0,
        "asking again pays nothing",
      );
      const owed = await tx.query<{
        reward_key: string;
        draws: number;
        paid: number;
      }>(
        "select reward_key, draws, paid from public.my_mission_rewards() order by reward_key",
      );
      assert.ok(owed.every((row) => row.paid === row.draws));

      await tx.query("reset role");
      const badges = (
        await tx.query<{ slug: string }>(
          "select slug from public.profile_badges where profile_id = $1 and slug in ('monthly-challenges-1', 'mission-streak-7') order by slug",
          [me],
        )
      ).map((row) => row.slug);
      assert.deepEqual(badges, ["mission-streak-7", "monthly-challenges-1"]);
    }),
);

test(
  "an account the mineral rules do not trust yet waits for its rewards",
  { skip },
  () =>
    withRollback(async (tx) => {
      const fresh = await makeProfile(tx);
      await challenge(tx, "test-wait", "SESSIONS", 1);
      await session(tx, fresh, 8401);
      await join(tx, fresh, "test-wait");
      await settle(tx, fresh);
      await tx.become("authenticated", fresh);
      const [wait] = await tx.query<{
        reason: string;
        available_at: Date | null;
      }>("select reason, available_at from public.mission_reward_wait()");
      assert.equal(wait.reason, "account_too_new");
      assert.ok(wait.available_at);
      assert.equal(
        await tx.attempt("select * from public.claim_mission_rewards()"),
        "42501",
      );

      const unconfirmed = await trusted(tx);
      await tx.query(
        'update uloggd_auth."user" set email_verified = false where id = $1',
        [unconfirmed],
      );
      await tx.become("authenticated", unconfirmed);
      const [second] = await tx.query<{ reason: string }>(
        "select reason from public.mission_reward_wait()",
      );
      assert.equal(second.reason, "email_unverified");

      await tx.query("reset role");
      assert.equal(
        (
          await tx.query(
            "select 1 from public.mission_rewards where profile_id in ($1, $2)",
            [fresh, unconfirmed],
          )
        ).length,
        0,
      );
      await tx.query(
        "update public.profiles set created_at = now() - interval '8 days' where id = $1",
        [fresh],
      );
      await tx.become("authenticated", fresh);
      assert.equal(
        (await tx.query("select * from public.claim_mission_rewards()")).length,
        1,
        "what was reached was kept for it",
      );
    }),
);

test(
  "challenges are public, everything a person reached is theirs alone, and nobody writes it",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await trusted(tx);
      const stranger = await makeProfile(tx);
      await challenge(tx, "test-rls", "SESSIONS", 1);
      await session(tx, me, 8501);
      await join(tx, me, "test-rls");
      await tx.become("authenticated", me);
      await tx.query("select * from public.claim_mission_rewards()");

      for (const table of [
        "mission_challenge_entries",
        "mission_challenge_completions",
        "mission_rewards",
      ]) {
        await tx.become("authenticated", me);
        assert.equal(
          (
            await tx.query(
              `select 1 from public.${table} where profile_id = $1`,
              [me],
            )
          ).length,
          1,
          table,
        );
        await tx.become("authenticated", stranger);
        assert.equal(
          (
            await tx.query(
              `select 1 from public.${table} where profile_id = $1`,
              [me],
            )
          ).length,
          0,
          table,
        );
        await tx.become("anon");
        assert.equal(
          await tx.attempt(`select 1 from public.${table}`),
          "42501",
          table,
        );
      }

      await tx.become("authenticated", stranger);
      assert.equal(
        await tx.attempt(
          "insert into public.mission_challenge_entries (slug, profile_id) values ('test-rls', $1)",
          [stranger],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt(
          "insert into public.mission_rewards (profile_id, reward_key, draw, mineral) values ($1, 'streak:7', 1, 'RUBY')",
          [stranger],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt(
          "insert into public.mission_challenge_completions (slug, profile_id) values ('test-rls', $1)",
          [stranger],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt("delete from public.mission_challenges"),
        "42501",
      );

      await tx.become("anon");
      assert.ok(
        (await tx.query("select slug from public.mission_challenges")).length >
          0,
      );
      const [counts] = await tx.query<{ joined: number; completed: number }>(
        "select joined, completed from public.mission_challenge_counts() where slug = 'test-rls'",
      );
      assert.deepEqual(counts, { joined: 1, completed: 1 });
      assert.equal(
        await tx.attempt("select * from public.claim_mission_rewards()"),
        "42501",
      );
      assert.equal(
        await tx.attempt("select public.join_mission_challenge('test-rls')"),
        "42501",
      );
    }),
);

test(
  "the seeded calendar has a week for every Monday and a month for every month",
  { skip },
  () =>
    withRollback(async (tx) => {
      await tx.query("reset role");
      const weeks = await tx.query<{
        starts_on: string;
        ends_on: string;
        dow: number;
      }>(
        `select starts_on::text, ends_on::text, extract(isodow from starts_on)::int as dow
         from public.mission_challenges where period = 'WEEK' and slug like 'week-%' order by starts_on`,
      );
      assert.ok(weeks.length >= 17);
      for (const [index, week] of weeks.entries()) {
        assert.equal(week.dow, 1, `${week.starts_on} is a Monday`);
        assert.equal(week.ends_on, addDays(week.starts_on, 6));
        if (index > 0)
          assert.equal(week.starts_on, addDays(weeks[index - 1].starts_on, 7));
      }
      const months = await tx.query<{
        starts_on: string;
        ends_on: string;
        draws: number;
      }>(
        `select starts_on::text, ends_on::text, reward_draws as draws
         from public.mission_challenges where period = 'MONTH' and slug like 'month-%' order by starts_on`,
      );
      for (const month of months) {
        assert.ok(month.starts_on.endsWith("-01"));
        assert.equal(addDays(month.ends_on, 1).slice(8), "01");
        assert.equal(month.draws, 2);
      }
    }),
);
