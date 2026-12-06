import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Badges (migration 0147): what a profile earns from what its owner does.
 *
 * Every rule is exercised the way the site writes its rows, so the
 * statement-level triggers award it; the crossing time is checked where the
 * rows still say it; a badge survives the rows behind it being deleted; the
 * backfill (the same function run over everybody) derives what the triggers
 * would have written; and the table is read under the profile's own rules
 * and written by nobody.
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

/** n reviews by the owner in one statement, the i-th at minute from + i. */
async function reviews(tx: Tx, owner: string, n: number, from = 0) {
  await tx.query("reset role");
  return (
    await tx.query<{ id: string }>(
      `insert into public.reviews (profile_id, igdb_id, game_slug, created_at)
       select $1, 9000 + i, 'game-' || i, $3::timestamptz + make_interval(mins => i)
         from generate_series(1, $2) i
       returning id`,
      [owner, n, at(from)],
    )
  ).map((row) => row.id);
}

/** Likes on one review from n new accounts, the k-th at minute from + k. */
async function likes(tx: Tx, review: string, n: number, from = 0) {
  const likers: string[] = [];
  for (let i = 1; i <= n; i++) likers.push(await makeProfile(tx));
  await tx.query("reset role");
  await tx.query(
    `insert into public.content_likes (profile_id, content_type, content_id, created_at)
     select liker, 'review', $1, $3::timestamptz + make_interval(mins => ord::int)
       from unnest($2::uuid[]) with ordinality as l(liker, ord)`,
    [review, likers, at(from)],
  );
  return likers;
}

const awardEverything = `do $$ declare f text; begin
  for f in select distinct family from public.badges loop
    perform private.award_badges(f, null);
  end loop;
end $$`;

test(
  "likes received on reviews, on one review, and given",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      const [first, second] = await reviews(tx, owner, 2);
      await likes(tx, first, 6);
      let mine = await earned(tx, owner);
      assert.equal(mine.has("likes-received-10"), false);

      // Four more on another review: ten across the reviews, none with ten.
      await likes(tx, second, 4, 10);
      mine = await earned(tx, owner);
      // The tenth like overall is the second review's fourth.
      assert.equal(mine.get("likes-received-10"), at(14));
      assert.equal(mine.has("review-liked-10"), false);

      await likes(tx, second, 6, 20);
      mine = await earned(tx, owner);
      assert.equal(mine.get("review-liked-10"), at(26));

      // A like on one's own review counts for nothing.
      const solo = await makeProfile(tx);
      const [own] = await reviews(tx, solo, 1);
      await tx.query(
        "insert into public.content_likes (profile_id, content_type, content_id) values ($1, 'review', $2)",
        [solo, own],
      );
      const [{ n }] = await tx.query<{ n: string }>(
        "select count(*) as n from public.profile_badges where profile_id = $1 and slug like '%like%'",
        [solo],
      );
      assert.equal(n, "0");

      // Fifty likes given to other people's reviews and lists.
      const fan = await makeProfile(tx);
      const author = await makeProfile(tx);
      const many = await reviews(tx, author, 45, 100);
      const lists = await tx.query<{ id: string }>(
        `insert into public.game_lists (profile_id, name)
       select $1, 'L' || i from generate_series(1, 5) i returning id`,
        [author],
      );
      await tx.query(
        `insert into public.content_likes (profile_id, content_type, content_id, created_at)
       select $1, 'review', id, $3::timestamptz + make_interval(mins => ord::int)
         from unnest($2::uuid[]) with ordinality as r(id, ord)`,
        [fan, many, at(0)],
      );
      assert.equal((await earned(tx, fan)).has("likes-given-50"), false);
      await tx.query(
        `insert into public.content_likes (profile_id, content_type, content_id, created_at)
       select $1, 'list', id, $3::timestamptz + make_interval(mins => 100 + ord::int)
         from unnest($2::uuid[]) with ordinality as l(id, ord)`,
        [fan, lists.map((row) => row.id), at(0)],
      );
      assert.equal((await earned(tx, fan)).get("likes-given-50"), at(105));
    });
  },
);

test(
  "a badge is never taken back when the rows behind it go",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      const [review] = await reviews(tx, owner, 1);
      await likes(tx, review, 10);
      assert.equal((await earned(tx, owner)).has("likes-received-10"), true);
      await tx.query("delete from public.content_likes where content_id = $1", [
        review,
      ]);
      await tx.query("delete from public.reviews where id = $1", [review]);
      assert.equal((await earned(tx, owner)).has("likes-received-10"), true);
    });
  },
);

test("followers and mutual follows", { skip }, async () => {
  await withRollback(async (tx) => {
    const star = await makeProfile(tx);
    const fans: string[] = [];
    for (let i = 0; i < 3; i++) fans.push(await makeProfile(tx));
    await tx.query("reset role");
    await tx.query(
      `insert into public.follows (follower_id, following_id, created_at)
       select fan, $1, $3::timestamptz + make_interval(mins => ord::int)
         from unnest($2::uuid[]) with ordinality as f(fan, ord)`,
      [star, fans, at(0)],
    );
    let mine = await earned(tx, star);
    assert.equal(mine.get("followers-3"), at(3));
    assert.equal(mine.has("followers-25"), false);
    assert.equal(mine.has("mutuals-3"), false);

    // Following them back, one statement each: mutual from the later half.
    for (const [index, fan] of fans.entries())
      await tx.query(
        "insert into public.follows (follower_id, following_id, created_at) values ($1, $2, $3)",
        [star, fan, at(10 + index)],
      );
    mine = await earned(tx, star);
    assert.equal(mine.get("mutuals-3"), at(12));
  });
});

test(
  "games played, journeys finished, days in a row and hours",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const player = await makeProfile(tx);
      await tx.query("reset role");
      await tx.query(
        `insert into public.user_games (profile_id, igdb_id, game_slug, status)
       select $1, 7000 + i, 'g-' || i, 'PLAYING' from generate_series(1, 10) i`,
        [player],
      );
      assert.equal((await earned(tx, player)).has("played-10"), false);
      // Marked played (the COMPLETED status, "Jogados") in one statement.
      await tx.query(
        "update public.user_games set status = 'COMPLETED' where profile_id = $1",
        [player],
      );
      let mine = await earned(tx, player);
      assert.equal(mine.has("played-10"), true);
      assert.equal(mine.has("played-50"), false);

      await tx.query(
        `insert into public.journeys (profile_id, igdb_id, game_slug, title, status)
       select $1, 7000 + i, 'g-' || i, 'Run ' || i, 'PLAYING' from generate_series(1, 25) i`,
        [player],
      );
      assert.equal((await earned(tx, player)).has("journeys-25"), false);
      await tx.query(
        "update public.journeys set status = 'COMPLETED' where profile_id = $1",
        [player],
      );
      assert.equal((await earned(tx, player)).has("journeys-25"), true);

      // Six days, a gap, then seven in a row: the seventh day of the second
      // run crosses, when its first session was logged.
      await tx.query(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes, created_at)
       select $1, 7001, 'g-1', date '2026-03-01' + d, 60, $2::timestamptz + make_interval(mins => d)
         from generate_series(0, 5) d`,
        [player, at(0)],
      );
      assert.equal((await earned(tx, player)).has("streak-7"), false);
      await tx.query(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes, created_at)
       select $1, 7001, 'g-1', date '2026-03-10' + d, 60, $2::timestamptz + make_interval(mins => 100 + d)
         from generate_series(0, 6) d`,
        [player, at(0)],
      );
      mine = await earned(tx, player);
      assert.equal(mine.get("streak-7"), at(106));
      // Thirteen hours so far.
      assert.equal(mine.has("hours-100"), false);

      // A session still running is not one yet; stopping it is an update.
      const [open] = await tx.query<{ id: string }>(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes, open_since, created_at)
       values ($1, 7001, 'g-1', date '2026-04-01', 6000, now(), $2) returning id`,
        [player, at(200)],
      );
      assert.equal((await earned(tx, player)).has("hours-100"), false);
      await tx.query(
        "update public.diary_entries set open_since = null where id = $1",
        [open.id],
      );
      assert.equal((await earned(tx, player)).get("hours-100"), at(200));
    });
  },
);

test(
  "reviews, lists, tier lists, bingo cards and awards",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const writer = await makeProfile(tx);
      await reviews(tx, writer, 25);
      assert.equal((await earned(tx, writer)).get("reviews-25"), at(25));

      await tx.query("reset role");
      await tx.query(
        `insert into public.game_lists (profile_id, name, created_at)
       select $1, 'List ' || i, $2::timestamptz + make_interval(mins => i) from generate_series(1, 4) i`,
        [writer, at(0)],
      );
      // A draft is not a list yet.
      const [draft] = await tx.query<{ id: string }>(
        `insert into public.game_lists (profile_id, name, draft, visibility, created_at)
       values ($1, 'Draft', true, 'PRIVATE', $2) returning id`,
        [writer, at(30)],
      );
      assert.equal((await earned(tx, writer)).has("lists-5"), false);
      await tx.query(
        "update public.game_lists set draft = false where id = $1",
        [draft.id],
      );
      assert.equal((await earned(tx, writer)).get("lists-5"), at(30));

      await tx.query(
        `insert into public.game_lists (profile_id, name, kind)
       select $1, 'Tiers ' || i, 'TIERLIST' from generate_series(1, 3) i`,
        [writer],
      );
      await tx.query(
        "insert into public.game_lists (profile_id, name, kind) values ($1, 'Bingo', 'BINGO')",
        [writer],
      );
      const lists = await earned(tx, writer);
      assert.equal(lists.has("tierlists-3"), true);
      assert.equal(lists.has("bingo-1"), true);

      const [edition] = await tx.query<{ id: string }>(
        `insert into public.game_awards (profile_id, name, year, mode, categories, status)
       values ($1, 'GOTY', 2026, 'PERSONAL', $2, 'DRAFT') returning id`,
        [
          writer,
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
        ],
      );
      assert.equal((await earned(tx, writer)).has("awards-1"), false);
      await tx.query(
        "update public.game_awards set status = 'PUBLISHED' where id = $1",
        [edition.id],
      );
      assert.equal((await earned(tx, writer)).has("awards-1"), true);
    });
  },
);

test(
  "shots, clips, comments, minerals sent and a published layout",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const member = await makeProfile(tx);
      const other = await makeProfile(tx);
      await tx.query("reset role");
      await tx.query(
        `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url, created_at)
       select $1, 101, 'a-game', 1920, 1080,
              'https://cdn.imgchest.com/files/test-' || gen_random_uuid() || '.webp',
              $2::timestamptz + make_interval(mins => i)
         from generate_series(1, 25) i`,
        [member, at(0)],
      );
      assert.equal((await earned(tx, member)).get("shots-25"), at(25));
      await tx.query(
        `insert into public.screenshots
         (profile_id, igdb_id, game_slug, width, height, media_kind, image_url,
          thumbnail_url, thumbnail_width, thumbnail_height, video_url,
          video_container, video_codec, audio_codec, duration_ms, video_bytes, frame_rate)
       select $1::uuid, 7403, 'seed-game', 1280, 720, 'video',
              'clips/' || $1::uuid || '/' || gen_random_uuid() || '.avif',
              'clips/' || $1::uuid || '/' || gen_random_uuid() || '.webp', 640, 360,
              'clips/' || $1::uuid || '/' || gen_random_uuid() || '.webm',
              'webm', 'vp9', null, 5000, 1000, 30
         from generate_series(1, 5)`,
        [member],
      );
      assert.equal((await earned(tx, member)).has("clips-5"), true);

      // Fifty comments, on a wall and under a post, one of them deleted.
      await tx.query(
        `insert into public.profile_comments (profile_id, author_id, body, created_at)
       select $2, $1, 'Oi ' || i, $3::timestamptz + make_interval(mins => i) from generate_series(1, 30) i`,
        [member, other, at(0)],
      );
      const [review] = await reviews(tx, other, 1);
      await tx.query(
        `insert into public.content_comments (content_type, content_id, author_id, body, created_at, deleted_at)
       select 'review', $2, $1, case when i = 1 then '' else 'Boa ' || i end,
              $3::timestamptz + make_interval(mins => 100 + i),
              case when i = 1 then now() end
         from generate_series(1, 20) i`,
        [member, review, at(0)],
      );
      assert.equal((await earned(tx, member)).has("comments-50"), false);
      await tx.query(
        `insert into public.content_comments (content_type, content_id, author_id, body, created_at)
       values ('review', $2, $1, 'Mais uma', $3)`,
        [member, review, at(300)],
      );
      assert.equal((await earned(tx, member)).get("comments-50"), at(300));

      await tx.query(
        `insert into public.mineral_transfers (sender_id, recipient_id, created_at)
       select $1, $2, $3::timestamptz + make_interval(mins => i) from generate_series(1, 5) i`,
        [member, other, at(0)],
      );
      assert.equal((await earned(tx, member)).get("minerals-5"), at(5));
      assert.equal((await earned(tx, other)).has("minerals-5"), false);

      // A draft alone is not a published layout.
      await tx.query(
        'insert into public.profile_layouts (profile_id, draft) values ($1, \'{"schema":2,"sections":[]}\'::jsonb)',
        [member],
      );
      assert.equal((await earned(tx, member)).has("studio-1"), false);
      await tx.query(
        "update public.profile_layouts set published = draft, published_at = now() where profile_id = $1",
        [member],
      );
      assert.equal((await earned(tx, member)).has("studio-1"), true);
    });
  },
);

test(
  "membership anniversaries and the early-member badge",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      // Joining now, before 2027: early member from the start.
      const fresh = await makeProfile(tx);
      const [joined] = await tx.query<{ created_at: Date }>(
        "select created_at from public.profiles where id = $1",
        [fresh],
      );
      const mine = await earned(tx, fresh);
      assert.equal(mine.get("early-member"), joined.created_at.toISOString());
      assert.equal(mine.has("member-1"), false);

      // Two years and some days ago: the anniversaries are written when the
      // badges are read, each on its own date.
      const veteran = await makeProfile(tx);
      await tx.query(
        "update public.profiles set created_at = $2 where id = $1",
        [veteran, "2024-11-01T10:00:00.000Z"],
      );
      await tx.become("anon");
      await tx.query("select public.claim_time_badges($1)", [veteran]);
      const old = await earned(tx, veteran);
      assert.equal(old.get("member-1"), "2025-11-01T10:00:00.000Z");
      assert.equal(old.get("member-2"), "2026-11-01T10:00:00.000Z");
      assert.equal(old.has("member-3"), false);

      // Joining once 2027 began in Brazil is too late.
      const late = await makeProfile(tx);
      await tx.query(
        "delete from public.profile_badges where profile_id = $1",
        [late],
      );
      await tx.query(
        "update public.profiles set created_at = '2027-01-01T03:00:00Z' where id = $1",
        [late],
      );
      await tx.query("select public.claim_time_badges($1)", [late]);
      assert.equal((await earned(tx, late)).has("early-member"), false);
    });
  },
);

test(
  "the backfill derives what the triggers would have written",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      for (const table of ["reviews", "content_likes"])
        await tx.query(
          `alter table public.${table} disable trigger badges_after_insert`,
        );
      const [review] = await reviews(tx, owner, 25);
      await likes(tx, review, 10);
      for (const table of ["reviews", "content_likes"])
        await tx.query(
          `alter table public.${table} enable trigger badges_after_insert`,
        );
      let mine = await earned(tx, owner);
      assert.equal(mine.has("reviews-25"), false);
      assert.equal(mine.has("likes-received-10"), false);

      // The migration's last step, over everybody.
      await tx.query(awardEverything);
      mine = await earned(tx, owner);
      assert.equal(mine.get("reviews-25"), at(25));
      assert.equal(mine.get("likes-received-10"), at(10));
      assert.equal(mine.get("review-liked-10"), at(10));

      // Run again, nothing changes and nothing repeats.
      const before = await tx.query(
        "select count(*) from public.profile_badges",
      );
      await tx.query(awardEverything);
      assert.deepEqual(
        await tx.query("select count(*) from public.profile_badges"),
        before,
      );
    });
  },
);

test(
  "badges are read under the profile's rules and written by nobody",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      const stranger = await makeProfile(tx);
      const follower = await makeProfile(tx);
      const [moderator] = await tx.query<{ id: string }>(
        `select id from public.profiles where role in ('MODERATOR', 'ADMIN')
        and not exists (select 1 from public.profile_moderation_state s where s.profile_id = profiles.id)
        limit 1`,
      );
      await tx.query(
        "insert into public.follows (follower_id, following_id) values ($1, $2)",
        [follower, owner],
      );
      await tx.query(
        `insert into public.user_games (profile_id, igdb_id, game_slug, status)
       select $1, 7000 + i, 'g-' || i, 'COMPLETED' from generate_series(1, 10) i`,
        [owner],
      );
      const all = ["early-member", "played-1", "played-10"];
      assert.deepEqual(await slugsSeenBy(tx, owner, null), all);
      assert.deepEqual(await slugsSeenBy(tx, owner, stranger), all);

      // Nobody writes a badge through a request, not even its owner.
      await tx.become("authenticated", owner);
      for (const sql of [
        "insert into public.profile_badges (profile_id, slug, earned_at) values ($1, 'followers-100', now())",
        "update public.profile_badges set earned_at = now() where profile_id = $1",
        "delete from public.profile_badges where profile_id = $1",
      ])
        assert.equal(await tx.attempt(sql, [owner]), "42501", sql);
      await tx.query("reset role");

      // A closed library takes the played games badges off for whoever
      // cannot see it.
      await tx.query(
        "update public.profiles set library_visibility = 'FOLLOWERS' where id = $1",
        [owner],
      );
      assert.deepEqual(await slugsSeenBy(tx, owner, stranger), [
        "early-member",
      ]);
      assert.deepEqual(await slugsSeenBy(tx, owner, null), ["early-member"]);
      assert.deepEqual(await slugsSeenBy(tx, owner, follower), all);
      assert.deepEqual(await slugsSeenBy(tx, owner, owner), all);
      await tx.query(
        "update public.profiles set library_visibility = 'PUBLIC' where id = $1",
        [owner],
      );

      // A profile for followers only.
      await tx.query(
        "update public.profiles set profile_visibility = 'FOLLOWERS' where id = $1",
        [owner],
      );
      assert.deepEqual(await slugsSeenBy(tx, owner, null), []);
      assert.deepEqual(await slugsSeenBy(tx, owner, stranger), []);
      assert.deepEqual(await slugsSeenBy(tx, owner, follower), all);
      await tx.query(
        "update public.profiles set profile_visibility = 'EVERYONE' where id = $1",
        [owner],
      );

      // Blocked, either way.
      await tx.query(
        "insert into public.blocks (blocker_id, blocked_id) values ($1, $2)",
        [owner, stranger],
      );
      assert.deepEqual(await slugsSeenBy(tx, owner, stranger), []);

      // Suspended: only the owner and the moderators still see them.
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, banned_until, reason) values ($1, null, 'test suspension')",
        [owner],
      );
      assert.deepEqual(await slugsSeenBy(tx, owner, follower), []);
      assert.deepEqual(await slugsSeenBy(tx, owner, owner), all);
      assert.ok(moderator, "the test database has a moderator");
      assert.deepEqual(await slugsSeenBy(tx, owner, moderator.id), all);
    });
  },
);

test(
  "moderation hides a badge; its owner still sees it and it is not earned twice",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      const stranger = await makeProfile(tx);
      const [moderator] = await tx.query<{ id: string }>(
        `select id from public.profiles where role in ('MODERATOR', 'ADMIN')
        and not exists (select 1 from public.profile_moderation_state s where s.profile_id = profiles.id)
        limit 1`,
      );
      assert.ok(moderator, "the test database has a moderator");
      const hide = "select public.set_profile_badge_hidden($1, $2, $3)";

      await tx.become("authenticated", stranger);
      assert.equal(
        await tx.attempt(hide, [owner, "early-member", true]),
        "42501",
      );
      await tx.become("anon");
      assert.equal(
        await tx.attempt(hide, [owner, "early-member", true]),
        "42501",
      );
      await tx.become("authenticated", moderator.id);
      assert.equal(
        await tx.attempt(hide, [owner, "followers-100", true]),
        "22023",
      );

      await tx.become("anon");
      const [before] = await tx.query<{ holders: number }>(
        "select holders from public.badge_holders() where slug = 'early-member'",
      );
      await tx.become("authenticated", moderator.id);
      await tx.query(hide, [owner, "early-member", true]);

      assert.deepEqual(await slugsSeenBy(tx, owner, stranger), []);
      assert.deepEqual(await slugsSeenBy(tx, owner, null), []);
      assert.deepEqual(await slugsSeenBy(tx, owner, owner), ["early-member"]);
      assert.deepEqual(await slugsSeenBy(tx, owner, moderator.id), [
        "early-member",
      ]);

      // Hidden is not missing: evaluating again writes nothing new.
      await tx.query("select private.award_time_badges(array[$1::uuid])", [
        owner,
      ]);
      const [row] = await tx.query<{ n: string; hidden: boolean }>(
        `select count(*) as n, bool_and(hidden_at is not null) as hidden
         from public.profile_badges where profile_id = $1`,
        [owner],
      );
      assert.deepEqual(row, { n: "1", hidden: true });

      // The holders' count leaves it out, and counts it again once shown.
      await tx.become("anon");
      const [hidden] = await tx.query<{ holders: number }>(
        "select holders from public.badge_holders() where slug = 'early-member'",
      );
      assert.equal(hidden.holders, before.holders - 1);
      await tx.become("authenticated", moderator.id);
      await tx.query(hide, [owner, "early-member", false]);
      assert.deepEqual(await slugsSeenBy(tx, owner, stranger), [
        "early-member",
      ]);
    });
  },
);

test(
  "progress is the caller's own, in each family's unit",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      const [review] = await reviews(tx, owner, 3);
      await likes(tx, review, 7);
      await tx.query(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, minutes)
       select $1, 7001, 'g-1', date '2026-03-01' + d, 90 from generate_series(0, 2) d`,
        [owner],
      );

      await tx.become("authenticated", owner);
      const rows = await tx.query<{
        slug: string;
        current: string;
        target: number;
      }>("select slug, current, target from public.badge_progress()");
      const progress = new Map(rows.map((row) => [row.slug, row]));
      const catalogue = await tx.query("select slug from public.badges");
      assert.equal(progress.size, catalogue.length);
      assert.deepEqual(
        { ...progress.get("likes-received-10") },
        { slug: "likes-received-10", current: "7", target: 10 },
      );
      assert.equal(progress.get("review-liked-10")?.current, "7");
      assert.equal(progress.get("reviews-25")?.current, "3");
      assert.equal(progress.get("streak-7")?.current, "3");
      assert.deepEqual(
        [progress.get("hours-100")?.current, progress.get("hours-100")?.target],
        ["270", 6000],
      );
      assert.equal(progress.get("member-1")?.current, "0");
      assert.equal(progress.get("member-1")?.target, 365);
      assert.equal(progress.get("early-member")?.current, "1");

      await tx.become("anon");
      assert.equal(
        await tx.attempt("select * from public.badge_progress()"),
        "42501",
      );
    });
  },
);

test(
  "the owner's own read awards what a trigger could not see",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      // Two transactions crossing a threshold at once each count what they
      // see; a disabled trigger stands in for the one that missed.
      await tx.query(
        "alter table public.reviews disable trigger badges_after_insert",
      );
      await reviews(tx, owner, 25);
      await tx.query(
        "alter table public.reviews enable trigger badges_after_insert",
      );
      assert.equal((await earned(tx, owner)).has("reviews-25"), false);

      const stranger = await makeProfile(tx);
      await tx.become("authenticated", stranger);
      assert.deepEqual(await tx.query("select public.claim_my_badges() as n"), [
        { n: 0 },
      ]);
      assert.equal((await earned(tx, owner)).has("reviews-25"), false);

      await tx.become("anon");
      assert.equal(
        await tx.attempt("select public.claim_my_badges()"),
        "42501",
      );

      // reviews-1, reviews-5 and reviews-25 (migration 0162's ladder).
      await tx.become("authenticated", owner);
      assert.deepEqual(await tx.query("select public.claim_my_badges() as n"), [
        { n: 3 },
      ]);
      assert.equal((await earned(tx, owner)).get("reviews-25"), at(25));
    });
  },
);
