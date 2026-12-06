import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Badges, migration 0162: the ladders added to the families of 0147 and
 * 0158, and the four new families (collaborations on other people's lists,
 * rated games, active months, perfect mission days), the awards counted by
 * year and the mission streak's 365-day mark. Each rule is exercised the way
 * the site writes its rows, with what must not count beside what must; the
 * backfill is the same function over everybody.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";

/** A moment n minutes into a fixed day, so the crossing times are exact. */
const at = (minutes: number) =>
  new Date(Date.UTC(2026, 4, 1, 12, minutes)).toISOString();

async function earned(tx: Tx, profile: string) {
  await tx.query("reset role");
  const rows = await tx.query<{ slug: string; earned_at: Date }>(
    "select slug, earned_at from public.profile_badges where profile_id = $1 order by slug",
    [profile],
  );
  return new Map(rows.map((row) => [row.slug, row.earned_at.toISOString()]));
}

async function slugsSeenBy(tx: Tx, profile: string, who: string | null) {
  await tx.query("reset role");
  if (who) await tx.become("authenticated", who);
  else await tx.become("anon");
  const rows = await tx.query<{ slug: string }>(
    "select slug from public.profile_badges where profile_id = $1 order by slug",
    [profile],
  );
  await tx.query("reset role");
  return rows.map((row) => row.slug);
}

async function list(tx: Tx, owner: string, name = "Lista") {
  const [row] = await tx.query<{ id: string }>(
    "insert into public.game_lists (profile_id, name) values ($1, $2) returning id",
    [owner, name],
  );
  return row.id;
}

/** Joins somebody's list as an accepted collaborator, at the given time. */
async function collaborate(tx: Tx, listId: string, who: string, when: string) {
  await tx.query(
    `insert into public.list_collaborators (list_id, profile_id, added_by, accepted_at)
     select $1, $2, l.profile_id, $3 from public.game_lists l where l.id = $1`,
    [listId, who, when],
  );
}

test(
  "collaborations count the different owners, from the first collaboration with each",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const ana = await makeProfile(tx);
      const bia = await makeProfile(tx);
      const caio = await makeProfile(tx);
      await tx.query("reset role");
      const anaFirst = await list(tx, ana, "A1");
      const anaSecond = await list(tx, ana, "A2");
      await collaborate(tx, anaFirst, me, at(1));
      let mine = await earned(tx, me);
      assert.equal(mine.get("collabs-1"), at(1));

      // A second list of the same person is not a second person.
      await collaborate(tx, anaSecond, me, at(2));
      await collaborate(tx, await list(tx, bia), me, at(3));
      assert.equal((await earned(tx, me)).has("collabs-3"), false);

      // A collaboration from before invitations has no accepted_at: its
      // created_at stands in.
      const old = await list(tx, caio);
      await tx.query(
        "insert into public.list_collaborators (list_id, profile_id, added_by, created_at) values ($1, $2, $3, $4)",
        [old, me, caio, at(5)],
      );
      mine = await earned(tx, me);
      assert.equal(mine.get("collabs-3"), at(5));

      // The owners themselves earn nothing, and leaving takes nothing back.
      assert.equal((await earned(tx, ana)).has("collabs-1"), false);
      await tx.query(
        "delete from public.list_collaborators where profile_id = $1",
        [me],
      );
      mine = await earned(tx, me);
      assert.ok(mine.has("collabs-1") && mine.has("collabs-3"));

      // Progress counts people, not lists.
      const fresh = await makeProfile(tx);
      await tx.query("reset role");
      await collaborate(tx, anaFirst, fresh, at(10));
      await collaborate(tx, anaSecond, fresh, at(11));
      await tx.become("authenticated", fresh);
      const [progress] = await tx.query<{ current: string }>(
        "select current from public.badge_progress() where slug = 'collabs-3'",
      );
      assert.equal(progress.current, "1");
    });
  },
);

test(
  "rated games count, unrated ones do not, and they follow the library's visibility",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      const stranger = await makeProfile(tx);
      const follower = await makeProfile(tx);
      await tx.query("reset role");
      await tx.query(
        "insert into public.follows (follower_id, following_id) values ($1, $2)",
        [follower, owner],
      );
      await tx.query(
        `insert into public.user_games (profile_id, igdb_id, game_slug, status, quick_rating)
         select $1, 8000 + i, 'g-' || i, 'BACKLOG', case when i <= 9 then 70 end
           from generate_series(1, 14) i`,
        [owner],
      );
      assert.equal((await earned(tx, owner)).has("rated-10"), false);
      // Wishlisting changes a row but rates nothing.
      await tx.query(
        "update public.user_games set wishlist = true where profile_id = $1 and quick_rating is null",
        [owner],
      );
      assert.equal((await earned(tx, owner)).has("rated-10"), false);
      await tx.query(
        "update public.user_games set quick_rating = 90 where profile_id = $1 and igdb_id = 8010",
        [owner],
      );
      assert.equal((await earned(tx, owner)).has("rated-10"), true);
      assert.equal((await earned(tx, owner)).has("rated-100"), false);

      assert.deepEqual(await slugsSeenBy(tx, owner, stranger), [
        "early-member",
        "rated-10",
      ]);
      await tx.query(
        "update public.profiles set library_visibility = 'FOLLOWERS' where id = $1",
        [owner],
      );
      assert.deepEqual(await slugsSeenBy(tx, owner, stranger), [
        "early-member",
      ]);
      assert.deepEqual(await slugsSeenBy(tx, owner, null), ["early-member"]);
      assert.deepEqual(await slugsSeenBy(tx, owner, follower), [
        "early-member",
        "rated-10",
      ]);
      assert.deepEqual(await slugsSeenBy(tx, owner, owner), [
        "early-member",
        "rated-10",
      ]);
    });
  },
);

test(
  "active months are São Paulo's months of when sessions and reviews were written",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const player = await makeProfile(tx);
      await tx.query("reset role");
      // January to March by sessions, all typed as played long ago: the
      // date typed never decides the month.
      await tx.query(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes, created_at)
         select $1, 7001, 'g-1', date '2020-01-01', 30, make_timestamptz(2026, m, 15, 12, 0, 0, 'UTC')
           from generate_series(1, 3) m`,
        [player],
      );
      // April by a review, June by a session.
      await tx.query(
        "insert into public.reviews (profile_id, igdb_id, game_slug, created_at) values ($1, 9101, 'r-1', '2026-04-20T12:00:00Z')",
        [player],
      );
      await tx.query(
        "insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes, created_at) values ($1, 7001, 'g-1', '2026-06-15', 30, '2026-06-15T12:00:00Z')",
        [player],
      );
      // A session still running in May is not one yet.
      await tx.query(
        "insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes, open_since, created_at) values ($1, 7002, 'g-2', '2026-05-10', 0, now(), '2026-05-10T12:00:00Z')",
        [player],
      );
      assert.equal((await earned(tx, player)).has("active-months-6"), false);

      // 02:00 UTC on 1 June is 23:00 on 31 May in São Paulo: May, the sixth
      // month (in UTC it would be June again, already counted). Months count
      // in the order they came, so the sixth was reached with June's row.
      await tx.query(
        "insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes, created_at) values ($1, 7001, 'g-1', '2026-06-01', 30, '2026-06-01T02:00:00Z')",
        [player],
      );
      assert.equal(
        (await earned(tx, player)).get("active-months-6"),
        "2026-06-15T12:00:00.000Z",
      );
      assert.equal((await earned(tx, player)).has("active-months-12"), false);
    });
  },
);

test(
  "a perfect day is all three missions of a day, counted once",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const me = await makeProfile(tx);
      await tx.query("reset role");
      await tx.query(
        "insert into public.mission_days (profile_id, day, done, complete) values ($1, '2026-12-01', 2, false)",
        [me],
      );
      assert.equal((await earned(tx, me)).has("perfect-days-1"), false);
      await tx.query(
        "update public.mission_days set done = 3, complete = true where profile_id = $1",
        [me],
      );
      const first = (await earned(tx, me)).get("perfect-days-1");
      assert.ok(first);
      // Written again later the same day: still one perfect day.
      await tx.query(
        "update public.mission_days set updated_at = now() where profile_id = $1",
        [me],
      );
      await tx.query(
        `insert into public.mission_days (profile_id, day, done, complete)
         select $1, date '2026-10-01' + d, 3, d % 2 = 0 from generate_series(0, 47) d`,
        [me],
      );
      // One plus 24 complete of the 48 days: 25.
      const mine = await earned(tx, me);
      assert.equal(mine.get("perfect-days-1"), first);
      assert.equal(mine.has("perfect-days-25"), true);
      assert.equal(mine.has("perfect-days-100"), false);
    });
  },
);

test(
  "a year of missions in a row is a mark, and the mark the last streak badge",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const me = await makeProfile(tx);
      await tx.query("reset role");
      await tx.query(
        `insert into public.mission_days (profile_id, day, done, complete)
         select $1, private.mission_day(now()) - d, 1, false from generate_series(0, 364) d`,
        [me],
      );
      await tx.query("select private.record_mission_reached($1)", [me]);
      const marks = await tx.query<{ mark: number }>(
        "select mark from public.mission_streak_marks where profile_id = $1 order by mark",
        [me],
      );
      assert.deepEqual(
        marks.map((row) => row.mark),
        [7, 30, 100, 365],
      );
      const mine = await earned(tx, me);
      for (const slug of [
        "mission-streak-7",
        "mission-streak-30",
        "mission-streak-100",
        "mission-streak-365",
      ])
        assert.ok(mine.has(slug), slug);
      assert.equal(
        await tx.attempt(
          "insert into public.mission_streak_marks (profile_id, mark) values ($1, 200)",
          [me],
        ),
        "23514",
      );
    });
  },
);

test(
  "awards count the different years of the published editions",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const host = await makeProfile(tx);
      await tx.query("reset role");
      const edition = (year: number, status: string, mode = "PERSONAL") =>
        tx.query(
          `insert into public.game_awards (profile_id, name, year, mode, categories, status)
           values ($1, 'GOTY', $2, $3, $4, $5)`,
          [
            host,
            year,
            mode,
            JSON.stringify([
              {
                id: randomUUID(),
                name: "Game of the year",
                description: "",
                max_nominees: 5,
                nominees: [1, 2],
                winner: 1,
              },
            ]),
            status,
          ],
        );
      await edition(2024, "PUBLISHED");
      await edition(2024, "PUBLISHED", "PREDICTIONS");
      await edition(2024, "PUBLISHED");
      await edition(2025, "DRAFT");
      let mine = await earned(tx, host);
      assert.equal(mine.has("awards-1"), true);
      assert.equal(mine.has("awards-3"), false);
      await edition(2025, "PUBLISHED");
      await edition(2026, "PUBLISHED");
      mine = await earned(tx, host);
      assert.equal(mine.has("awards-3"), true);
      assert.equal(mine.has("awards-5"), false);
    });
  },
);

test(
  "the new rungs of the old families, from the first step",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const member = await makeProfile(tx);
      const fans: string[] = [];
      for (let i = 0; i < 10; i++) fans.push(await makeProfile(tx));
      await tx.query("reset role");

      await tx.query(
        "insert into public.user_games (profile_id, igdb_id, game_slug, status) values ($1, 7000, 'g', 'COMPLETED')",
        [member],
      );
      assert.equal((await earned(tx, member)).has("played-1"), true);

      await tx.query(
        `insert into public.follows (follower_id, following_id, created_at)
         select fan, $1, $3::timestamptz + make_interval(mins => ord::int)
           from unnest($2::uuid[]) with ordinality as f(fan, ord)`,
        [member, fans, at(0)],
      );
      assert.equal((await earned(tx, member)).get("followers-10"), at(10));

      // A like on one's own review is not the first like; somebody else's is.
      const [review] = await tx.query<{ id: string }>(
        "insert into public.reviews (profile_id, igdb_id, game_slug, created_at) values ($1, 9200, 'r', $2) returning id",
        [member, at(20)],
      );
      await tx.query(
        "insert into public.content_likes (profile_id, content_type, content_id, created_at) values ($1, 'review', $2, $3)",
        [member, review.id, at(21)],
      );
      assert.equal((await earned(tx, member)).has("likes-received-1"), false);
      await tx.query(
        "insert into public.content_likes (profile_id, content_type, content_id, created_at) values ($1, 'review', $2, $3)",
        [fans[0], review.id, at(22)],
      );
      let mine = await earned(tx, member);
      assert.equal(mine.get("likes-received-1"), at(22));
      assert.equal(mine.get("reviews-1"), at(20));

      // A deleted comment is not the first one.
      await tx.query(
        "insert into public.profile_comments (profile_id, author_id, body, created_at, deleted_at) values ($2, $1, '', $3, now())",
        [member, fans[1], at(30)],
      );
      assert.equal((await earned(tx, member)).has("comments-1"), false);
      await tx.query(
        "insert into public.profile_comments (profile_id, author_id, body, created_at) values ($2, $1, 'Oi', $3)",
        [member, fans[1], at(31)],
      );
      assert.equal((await earned(tx, member)).get("comments-1"), at(31));

      // Three days in a row, and ten hours crossed by the third session.
      await tx.query(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes, created_at)
         select $1, 7000, 'g', date '2026-03-01' + d, 200 + d * 10, $2::timestamptz + make_interval(mins => d)
           from generate_series(0, 2) d`,
        [member, at(40)],
      );
      mine = await earned(tx, member);
      assert.equal(mine.get("streak-3"), at(42));
      assert.equal(mine.get("hours-10"), at(42));
      assert.equal(mine.has("streak-7"), false);
    });
  },
);

test(
  "the backfill derives the new families as their triggers would",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const me = await makeProfile(tx);
      const owner = await makeProfile(tx);
      await tx.query("reset role");
      const quiet = [
        "user_games",
        "list_collaborators",
        "mission_days",
        "diary_entries",
      ];
      for (const table of quiet)
        await tx.query(
          `alter table public.${table} disable trigger badges_after_insert`,
        );
      await tx.query(
        `insert into public.user_games (profile_id, igdb_id, game_slug, status, quick_rating)
         select $1, 8000 + i, 'g-' || i, 'BACKLOG', 50 from generate_series(1, 10) i`,
        [me],
      );
      await collaborate(tx, await list(tx, owner), me, at(3));
      await tx.query(
        "insert into public.mission_days (profile_id, day, done, complete) values ($1, '2026-11-30', 3, true)",
        [me],
      );
      await tx.query(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes, created_at)
         select $1, 7001, 'g-1', date '2026-01-01', 30, make_timestamptz(2026, m, 10, 12, 0, 0, 'UTC')
           from generate_series(1, 6) m`,
        [me],
      );
      for (const table of quiet)
        await tx.query(
          `alter table public.${table} enable trigger badges_after_insert`,
        );
      let mine = await earned(tx, me);
      for (const slug of [
        "rated-10",
        "collabs-1",
        "perfect-days-1",
        "active-months-6",
      ])
        assert.equal(mine.has(slug), false, slug);

      // The migration's last step, over everybody.
      await tx.query(
        `do $$ declare f text; begin
           foreach f in array array['active_months', 'collabs', 'perfect_days', 'ratings'] loop
             perform private.award_badges(f, null);
           end loop;
         end $$`,
      );
      mine = await earned(tx, me);
      assert.equal(mine.get("collabs-1"), at(3));
      assert.equal(mine.get("active-months-6"), "2026-06-10T12:00:00.000Z");
      assert.ok(mine.has("rated-10") && mine.has("perfect-days-1"));

      // Run again, nothing repeats.
      const before = await tx.query(
        "select count(*) from public.profile_badges",
      );
      await tx.query("select private.award_badges('ratings', null)");
      assert.deepEqual(
        await tx.query("select count(*) from public.profile_badges"),
        before,
      );
    });
  },
);
