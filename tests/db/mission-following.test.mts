import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Missões, phase 4 (migration 0161): the ranking among the people somebody
 * follows, and the mission streak on the public profile, both read under
 * the rules a badge is (the profile's visibility, blocks either way,
 * suspension) and the owner's switch.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";

let serial = 0;

/** A profile with a username of its own, unique within the run. */
async function person(tx: Tx, name: string) {
  await tx.query("reset role");
  serial += 1;
  const username = `mf${name}${Date.now().toString(36)}${serial}`.slice(0, 32);
  const id = await makeProfile(tx, { username });
  return { id, username };
}

async function today(tx: Tx) {
  await tx.query("reset role");
  const [row] = await tx.query<{ day: string; monday: string }>(
    `select private.mission_day(now())::text as day,
            date_trunc('week', private.mission_day(now())::timestamp)::date::text as monday`,
  );
  return row;
}

/** Days done, as offsets back from today, each with `done` missions. */
async function done(tx: Tx, profile: string, offsets: number[], count = 1) {
  const { day } = await today(tx);
  for (const n of offsets)
    await tx.query(
      `insert into public.mission_days (profile_id, day, done, complete)
       values ($1, $2::date - $3::int, $4::smallint, $4::smallint = 3)`,
      [profile, day, n, count],
    );
}

async function follow(tx: Tx, follower: string, following: string) {
  await tx.query("reset role");
  await tx.query(
    "insert into public.follows (follower_id, following_id) values ($1, $2)",
    [follower, following],
  );
}

type Row = {
  place: number;
  profile_id: string;
  username: string;
  streak: number;
  week_done: number;
  viewer: boolean;
};

async function ranking(tx: Tx, viewer: string) {
  await tx.become("authenticated", viewer);
  const rows = await tx.query<Row>(
    "select * from public.mission_following_ranking()",
  );
  await tx.query("reset role");
  return rows;
}

async function streakSeenBy(tx: Tx, target: string, viewer: string | null) {
  if (viewer) await tx.become("authenticated", viewer);
  else await tx.become("anon");
  const rows = await tx.query<{ streak: number; best: number }>(
    "select streak, best from public.profile_mission_streak($1)",
    [target],
  );
  await tx.query("reset role");
  return rows[0] ?? null;
}

test(
  "the ranking orders by streak, then by missions done this week, the reader included",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await person(tx, "me");
      const long = await person(tx, "long");
      const busy = await person(tx, "busy");
      const quiet = await person(tx, "quiet");
      const idle = await person(tx, "idle");
      const stranger = await person(tx, "stranger");
      for (const other of [long, busy, quiet, idle])
        await follow(tx, me.id, other.id);
      const { day, monday } = await today(tx);
      const sinceMonday = Math.round(
        (Date.parse(day) - Date.parse(monday)) / 86_400_000,
      );
      // Five days in a row ending today, one mission each.
      await done(tx, long.id, [0, 1, 2, 3, 4]);
      // Today alone, three missions: streak 1, three this week.
      await done(tx, busy.id, [0], 3);
      // Today alone, one mission: streak 1, one this week.
      await done(tx, quiet.id, [0]);
      // Long ago: no streak, nothing this week, so not ranked.
      await done(tx, idle.id, [40, 41]);
      // Not followed: never ranked, whatever they did.
      await done(tx, stranger.id, [0, 1, 2, 3, 4, 5, 6, 7], 3);
      // The reader did nothing and still has a row.
      const rows = await ranking(tx, me.id);
      assert.deepEqual(
        rows.map((row) => [row.username, row.place, row.streak, row.viewer]),
        [
          [long.username, 1, 5, false],
          [busy.username, 2, 1, false],
          [quiet.username, 3, 1, false],
          [me.username, 4, 0, true],
        ],
      );
      const byName = new Map(rows.map((row) => [row.username, row]));
      assert.equal(byName.get(busy.username)?.week_done, 3);
      assert.equal(byName.get(quiet.username)?.week_done, 1);
      // The week counts from Monday: of the five days, those on or after it.
      assert.equal(
        byName.get(long.username)?.week_done,
        Math.min(5, sinceMonday + 1),
      );
    }),
);

test(
  "the ranking holds 20 rows and the reader's own below them",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await person(tx, "lim");
      for (let i = 0; i < 22; i += 1) {
        const other = await person(tx, `f${i}`);
        await follow(tx, me.id, other.id);
        await done(tx, other.id, [0, 1]);
      }
      const rows = await ranking(tx, me.id);
      assert.equal(rows.length, 21);
      assert.deepEqual(
        rows.slice(0, 20).map((row) => row.place),
        Array.from({ length: 20 }, (_, i) => i + 1),
      );
      const last = rows[20];
      assert.equal(last.profile_id, me.id);
      assert.equal(last.viewer, true);
      assert.equal(last.place, 23);
      assert.ok(rows.slice(0, 20).every((row) => !row.viewer));
    }),
);

test(
  "the ranking leaves out blocks either way, suspension, a closed profile and the switch off",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await person(tx, "rule");
      const blocked = await person(tx, "blocked");
      const blocker = await person(tx, "blocker");
      const suspended = await person(tx, "susp");
      const hidden = await person(tx, "off");
      const visible = await person(tx, "ok");
      const others = [blocked, blocker, suspended, hidden, visible];
      for (const other of others) {
        await follow(tx, me.id, other.id);
        await done(tx, other.id, [0, 1, 2]);
      }
      const names = async () =>
        (await ranking(tx, me.id))
          .filter((row) => !row.viewer)
          .map((row) => row.username)
          .sort();
      assert.deepEqual(
        await names(),
        others.map((other) => other.username).sort(),
      );

      await tx.query(
        "insert into public.blocks (blocker_id, blocked_id) values ($1, $2)",
        [me.id, blocked.id],
      );
      await tx.query(
        "insert into public.blocks (blocker_id, blocked_id) values ($1, $2)",
        [blocker.id, me.id],
      );
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, banned_until, reason) values ($1, null, 'test suspension')",
        [suspended.id],
      );
      await tx.become("authenticated", hidden.id);
      await tx.query("select public.set_mission_streak_visible(false)");
      await tx.query("reset role");
      assert.deepEqual(await names(), [visible.username]);

      // Somebody followed whose profile is for followers only is still
      // ranked: following is what opens it.
      await tx.query(
        "update public.profiles set profile_visibility = 'FOLLOWERS' where id = $1",
        [visible.id],
      );
      assert.deepEqual(await names(), [visible.username]);

      // The reader's own row stays with the switch off.
      await tx.become("authenticated", me.id);
      await tx.query("select public.set_mission_streak_visible(false)");
      await tx.query("reset role");
      await done(tx, me.id, [0]);
      const mine = (await ranking(tx, me.id)).find((row) => row.viewer);
      assert.equal(mine?.streak, 1);
    }),
);

test("the ranking needs somebody signed in", { skip }, () =>
  withRollback(async (tx) => {
    await tx.become("anon");
    assert.equal(
      await tx.attempt("select * from public.mission_following_ranking()"),
      "42501",
    );
    await tx.query("reset role");
  }),
);

test(
  "the profile's streak is read under the badge rules and the switch",
  { skip },
  () =>
    withRollback(async (tx) => {
      const owner = await person(tx, "own");
      const follower = await person(tx, "fol");
      const stranger = await person(tx, "str");
      await follow(tx, follower.id, owner.id);
      // Three days, a gap, then two up to yesterday: streak 2, best 3.
      await done(tx, owner.id, [8, 7, 6, 2, 1]);
      const expected = { streak: 2, best: 3 };
      assert.deepEqual(await streakSeenBy(tx, owner.id, null), expected);
      assert.deepEqual(await streakSeenBy(tx, owner.id, stranger.id), expected);
      assert.deepEqual(await streakSeenBy(tx, owner.id, owner.id), expected);

      // Nothing done yet is a streak of nothing, not a missing answer.
      assert.deepEqual(await streakSeenBy(tx, stranger.id, null), {
        streak: 0,
        best: 0,
      });

      // A profile for followers only.
      await tx.query(
        "update public.profiles set profile_visibility = 'FOLLOWERS' where id = $1",
        [owner.id],
      );
      assert.equal(await streakSeenBy(tx, owner.id, null), null);
      assert.equal(await streakSeenBy(tx, owner.id, stranger.id), null);
      assert.deepEqual(await streakSeenBy(tx, owner.id, follower.id), expected);
      await tx.query(
        "update public.profiles set profile_visibility = 'EVERYONE' where id = $1",
        [owner.id],
      );

      // Blocked, either way.
      await tx.query(
        "insert into public.blocks (blocker_id, blocked_id) values ($1, $2)",
        [stranger.id, owner.id],
      );
      assert.equal(await streakSeenBy(tx, owner.id, stranger.id), null);
      assert.deepEqual(await streakSeenBy(tx, owner.id, follower.id), expected);

      // The switch off hides it from everybody, the owner too.
      await tx.become("authenticated", owner.id);
      await tx.query("select public.set_mission_streak_visible(false)");
      await tx.query("reset role");
      for (const viewer of [null, follower.id, owner.id])
        assert.equal(await streakSeenBy(tx, owner.id, viewer), null);
      await tx.become("authenticated", owner.id);
      await tx.query("select public.set_mission_streak_visible(true)");
      await tx.query("reset role");

      // Suspended: hidden from visitors.
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, banned_until, reason) values ($1, null, 'test suspension')",
        [owner.id],
      );
      assert.equal(await streakSeenBy(tx, owner.id, follower.id), null);
      assert.equal(await streakSeenBy(tx, owner.id, null), null);
    }),
);

test("an owner moves only their own switch, on by default", { skip }, () =>
  withRollback(async (tx) => {
    const mine = await person(tx, "swm");
    const theirs = await person(tx, "swt");
    const read = async (id: string) =>
      (
        await tx.query<{ v: boolean }>(
          "select mission_streak_visible as v from public.profiles where id = $1",
          [id],
        )
      )[0].v;
    assert.equal(await read(mine.id), true);
    await tx.become("authenticated", mine.id);
    await tx.query("select public.set_mission_streak_visible(false)");
    assert.equal(
      await tx.attempt(
        "update public.profiles set mission_streak_visible = false where id = $1",
        [theirs.id],
      ),
      "42501",
    );
    await tx.query("reset role");
    assert.equal(await read(mine.id), false);
    assert.equal(await read(theirs.id), true);
    await tx.become("anon");
    assert.equal(
      await tx.attempt("select public.set_mission_streak_visible(false)"),
      "42501",
    );
    await tx.query("reset role");
  }),
);
