import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Missões, phase 3 (migration 0160): the streak-at-risk notice late in the
 * São Paulo day, the reward notice once per reward and only to accounts
 * that may claim, both under their switch and kept to once by a ledger,
 * and the genre challenges fed by genres the worker copies from the
 * catalogue.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function today(tx: Tx) {
  await tx.query("reset role");
  const [row] = await tx.query<{ day: string }>(
    "select private.mission_day(now())::text as day",
  );
  return row.day;
}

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

/** Days with a mission done, `from` to `to` days before today. */
async function days(tx: Tx, profile: string, from: number, to: number) {
  await tx.query("reset role");
  await tx.query(
    `insert into public.mission_days (profile_id, day, done, complete)
     select $1, private.mission_day(now()) - n, 1, false from generate_series($2::int, $3::int) n
     on conflict (profile_id, day) do nothing`,
    [profile, from, to],
  );
}

/** The risk turn as the worker runs it, at a São Paulo hour of today. */
async function riskTurn(tx: Tx, hour: string) {
  const day = await today(tx);
  await tx.query("set local role uloggd_backend");
  const [row] = await tx.query<{ written: number }>(
    `select private.notify_mission_streak_risk(
       ($1::date + $2::time) at time zone 'America/Sao_Paulo') as written`,
    [day, hour],
  );
  await tx.query("reset role");
  return row.written;
}

async function rewardTurn(tx: Tx) {
  await tx.query("set local role uloggd_backend");
  const [row] = await tx.query<{ written: number }>(
    "select private.notify_mission_rewards() as written",
  );
  await tx.query("reset role");
  return row.written;
}

async function notices(tx: Tx, profile: string, kind: string) {
  await tx.query("reset role");
  return tx.query<{ actor_id: string | null; target_id: string }>(
    "select actor_id, target_id from public.notifications where recipient_id = $1 and kind = $2",
    [profile, kind],
  );
}

test(
  "the streak at risk is told once, late in the day, only when midnight would break it",
  { skip },
  () =>
    withRollback(async (tx) => {
      const atRisk = await makeProfile(tx);
      await days(tx, atRisk, 1, 5);
      const doneToday = await makeProfile(tx);
      await days(tx, doneToday, 0, 5);
      const short = await makeProfile(tx);
      await days(tx, short, 1, 2);
      // Eight days in a row up to yesterday: a protection covers tonight.
      const covered = await makeProfile(tx);
      await days(tx, covered, 1, 8);
      const quiet = await makeProfile(tx);
      await days(tx, quiet, 1, 5);
      await tx.query("reset role");
      await tx.query(
        "insert into public.notification_preferences (profile_id, missions_enabled) values ($1, false)",
        [quiet],
      );

      assert.equal(await riskTurn(tx, "19:59"), 0, "not before 20:00");
      assert.equal(await riskTurn(tx, "22:00"), 0, "not from 22:00");
      assert.equal(
        (await notices(tx, atRisk, "mission_streak_risk")).length,
        0,
      );

      await riskTurn(tx, "20:30");
      const [told] = await notices(tx, atRisk, "mission_streak_risk");
      assert.ok(told, "a 5-day streak with nothing done today is told");
      assert.equal(told.actor_id, null, "from nobody");
      for (const person of [doneToday, short, covered, quiet])
        assert.equal(
          (await notices(tx, person, "mission_streak_risk")).length,
          0,
        );

      // Once a day, even when the notice was deleted before the next turn.
      await tx.query(
        "delete from public.notifications where recipient_id = $1",
        [atRisk],
      );
      await riskTurn(tx, "21:30");
      assert.equal(
        (await notices(tx, atRisk, "mission_streak_risk")).length,
        0,
      );

      // Switched off is skipped, not marked: switched on, it comes.
      await tx.query(
        "update public.notification_preferences set missions_enabled = true where profile_id = $1",
        [quiet],
      );
      await riskTurn(tx, "21:45");
      assert.equal((await notices(tx, quiet, "mission_streak_risk")).length, 1);
    }),
);

test(
  "a reward is told once, to an account that may claim it, and not after it was claimed",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await trusted(tx);
      // Seven days in a row up to today: the 7-day mark, one draw.
      await days(tx, me, 0, 6);
      const fresh = await makeProfile(tx);
      await days(tx, fresh, 0, 6);
      const quick = await trusted(tx);
      await days(tx, quick, 0, 6);

      // The one who claims before the worker comes round is never told.
      await tx.become("authenticated", quick);
      await tx.query("select public.settle_my_missions()");
      await tx.query("select * from public.claim_mission_rewards()");

      await rewardTurn(tx);
      const [told] = await notices(tx, me, "mission_reward");
      assert.ok(told, "the mark was written by the worker and told");
      assert.equal(told.actor_id, null);
      assert.equal((await notices(tx, quick, "mission_reward")).length, 0);
      assert.equal(
        (await notices(tx, fresh, "mission_reward")).length,
        0,
        "a new account's reward waits, untold",
      );

      await rewardTurn(tx);
      assert.equal((await notices(tx, me, "mission_reward")).length, 1, "once");

      // Trusted later, it is told then.
      await tx.query(
        "update public.profiles set created_at = now() - interval '8 days' where id = $1",
        [fresh],
      );
      await rewardTurn(tx);
      assert.equal((await notices(tx, fresh, "mission_reward")).length, 1);
    }),
);

test(
  "a genre challenge counts finished games of its genre once the worker copied them",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const day = await today(tx);
      await tx.query(
        `insert into public.mission_challenges (slug, period, starts_on, ends_on, kind, goal, reward_draws, params)
       values ('test-genre', 'WEEK', $1::date - 3, $1::date + 3, 'GENRE', 2, 1,
               '{"genre_id": 12, "genre": "Role-playing (RPG)"}')`,
        [day],
      );
      await tx.query("savepoint bare");
      await assert.rejects(
        tx.query(
          `insert into public.mission_challenges (slug, period, starts_on, ends_on, kind, goal, reward_draws)
         values ('test-genre-bare', 'WEEK', $1::date, $1::date, 'GENRE', 1, 1)`,
          [day],
        ),
        /mission_challenges_genre_params/,
      );
      await tx.query("rollback to savepoint bare");

      await tx.become("authenticated", me);
      for (const game of [8501, 8502])
        await tx.query(
          "select public.set_game_card_action($1, $2, 'status', true, 'COMPLETED'::public.\"GameStatus\")",
          [game, `game-${game}`],
        );
      const progress = async () => {
        await tx.query("reset role");
        const [row] = await tx.query<{ n: number }>(
          "select private.mission_challenge_progress($1, 'test-genre') as n",
          [me],
        );
        return row.n;
      };
      assert.equal(await progress(), 0, "nothing copied yet");

      await tx.query("set local role uloggd_backend");
      const due = await tx.query<{ igdb_id: number }>(
        "select igdb_id from private.mission_genre_games_due()",
      );
      assert.ok(due.some((row) => row.igdb_id === 8501));
      assert.ok(due.some((row) => row.igdb_id === 8502));
      const [copied] = await tx.query<{ n: number }>(
        "select private.record_mission_game_genres($1::jsonb) as n",
        [
          JSON.stringify([
            { igdb_id: 8501, genre_ids: [12, 31] },
            { igdb_id: 8502, genre_ids: [31] },
          ]),
        ],
      );
      assert.equal(copied.n, 2);
      const [again] = await tx.query<{ n: number }>(
        "select private.record_mission_game_genres($1::jsonb) as n",
        [JSON.stringify([{ igdb_id: 8501, genre_ids: [5] }])],
      );
      assert.equal(again.n, 0, "a game is copied once");
      const left = await tx.query<{ igdb_id: number }>(
        "select igdb_id from private.mission_genre_games_due()",
      );
      assert.ok(!left.some((row) => [8501, 8502].includes(row.igdb_id)));
      assert.equal(await progress(), 1, "only the role-playing game counts");
    }),
);

test(
  "requests cannot run the worker's functions or read its ledgers",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      for (const call of [
        "select private.notify_mission_streak_risk()",
        "select private.notify_mission_rewards()",
        "select * from private.mission_genre_games_due()",
        "select private.record_mission_game_genres('[]'::jsonb)",
        "select count(*) from private.mission_notices",
        "select count(*) from private.mission_game_genres",
      ]) {
        await tx.become("authenticated", me);
        await assert.rejects(
          tx.query(`savepoint s; ${call}`),
          /permission denied/,
        );
        await tx.query("rollback to savepoint s");
      }
    }),
);
