import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * A suspended account's content is gone for everybody but itself and staff.
 *
 * The suspension used to be a rule of the profile page: the page was replaced
 * by a notice, the sitemap and the aggregate numbers left the account out,
 * and its reviews, sessions, lists, screenshots, comments and runs went on
 * showing everywhere else, from game pages to the home feed. The rule now
 * lives in the read policies and in the definer readers that bypass them, so
 * it holds on every surface at once.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

async function seed(tx: Tx) {
  const author = await makeProfile(tx, { username: "suspendedauthor" });
  const bystander = await makeProfile(tx, { username: "suspendbystander" });
  const reader = await makeProfile(tx, { username: "suspendreader" });
  const moderator = await makeProfile(tx, {
    role: "MODERATOR",
    username: "suspendmoderator",
  });
  const ids: Record<string, string> = {};
  const one = async (key: string, sql: string, values: unknown[]) => {
    const [row] = await tx.query<{ id: string }>(sql, values);
    ids[key] = row.id;
  };
  await one(
    "review",
    `insert into public.reviews (profile_id, igdb_id, game_slug, content)
     values ($1, 5501, 'suspend-game', 'mine') returning id`,
    [author],
  );
  await one(
    "run",
    `insert into public.journeys (profile_id, igdb_id, game_slug, title)
     values ($1, 5501, 'suspend-game', 'A run') returning id`,
    [author],
  );
  await one(
    "entry",
    `insert into public.diary_entries (profile_id, igdb_id, game_slug, journey_id)
     values ($1, 5501, 'suspend-game', $2) returning id`,
    [author, ids.run],
  );
  await one(
    "list",
    `insert into public.game_lists (profile_id, name) values ($1, 'A list') returning id`,
    [author],
  );
  await tx.query(
    `insert into public.game_list_items (list_id, igdb_id, game_slug) values ($1, 5501, 'suspend-game')`,
    [ids.list],
  );
  // A tier list's board and a bingo card's cells read their list through
  // its policy (0142).
  await one(
    "board",
    `insert into public.game_lists (profile_id, name, kind) values ($1, 'A board', 'TIERLIST') returning id`,
    [author],
  );
  await one(
    "tier",
    `insert into public.tierlist_tiers (list_id, label, color, position)
     values ($1, 'S', '#e35d6a', 0) returning id`,
    [ids.board],
  );
  await one(
    "tierItem",
    `insert into public.tierlist_items (list_id, tier_id, igdb_id, game_slug, position)
     values ($1, $2, 5501, 'suspend-game', 0) returning id`,
    [ids.board, ids.tier],
  );
  await one(
    "card",
    `insert into public.game_lists (profile_id, name, kind) values ($1, 'A card', 'BINGO') returning id`,
    [author],
  );
  await one(
    "cardCell",
    `insert into public.game_list_items (list_id, igdb_id, game_slug, cell)
     values ($1, 5501, 'suspend-game', 0) returning id`,
    [ids.card],
  );
  await one(
    "screenshot",
    `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url)
     values ($1, 5501, 'suspend-game', 1920, 1080, 'https://cdn.imgchest.com/files/suspend.webp')
     returning id`,
    [author],
  );
  // On somebody else's wall and under somebody else's review.
  await one(
    "wallComment",
    `insert into public.profile_comments (profile_id, author_id, body)
     values ($1, $2, 'hello wall') returning id`,
    [bystander, author],
  );
  await one(
    "bystanderReview",
    `insert into public.reviews (profile_id, igdb_id, game_slug, content)
     values ($1, 5501, 'suspend-game', 'theirs') returning id`,
    [bystander],
  );
  await one(
    "threadComment",
    `insert into public.content_comments (content_type, content_id, author_id, body)
     values ('review', $1, $2, 'my reply') returning id`,
    [ids.bystanderReview, author],
  );
  return { author, bystander, reader, moderator, ids };
}

const SURFACES: [key: string, table: string][] = [
  ["review", "reviews"],
  ["entry", "diary_entries"],
  ["run", "journeys"],
  ["list", "game_lists"],
  ["board", "game_lists"],
  ["tier", "tierlist_tiers"],
  ["tierItem", "tierlist_items"],
  ["card", "game_lists"],
  ["cardCell", "game_list_items"],
  ["screenshot", "screenshots"],
  ["wallComment", "profile_comments"],
  ["threadComment", "content_comments"],
];

async function visible(tx: Tx, ids: Record<string, string>) {
  const seen: string[] = [];
  for (const [key, table] of SURFACES) {
    const rows = await tx.query(`select 1 from public.${table} where id = $1`, [
      ids[key],
    ]);
    if (rows.length) seen.push(key);
  }
  const items = await tx.query(
    `select 1 from public.game_list_items where list_id = $1`,
    [ids.list],
  );
  if (items.length) seen.push("listItems");
  const thread = await tx.query<{ id: string }>(
    `select id from public.get_content_comments('review', $1)`,
    [ids.bystanderReview],
  );
  if (thread.some((row) => row.id === ids.threadComment)) seen.push("thread");
  const [count] = await tx.query<{ comment_count: string }>(
    `select comment_count from public.get_content_comment_counts('review', array[$1]::uuid[])`,
    [ids.bystanderReview],
  );
  if (Number(count.comment_count) > 0) seen.push("threadCount");
  return seen;
}

const EVERYTHING = [
  ...SURFACES.map(([key]) => key),
  "listItems",
  "thread",
  "threadCount",
];

test(
  "a suspended author's content disappears for everybody else",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, reader, moderator, ids } = await seed(tx);

      const markCard = () =>
        tx.attempt(`select public.set_bingo_marks($1, array[$2]::uuid[])`, [
          ids.card,
          ids.cardCell,
        ]);
      await tx.become("authenticated", reader);
      assert.deepEqual(
        await visible(tx, ids),
        EVERYTHING,
        "the seed is not visible to begin with",
      );
      assert.equal(await markCard(), null);

      await asSuperuser(tx);
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
       values ($1, now() + interval '7 days', 'test suspension', $2)`,
        [author, moderator],
      );

      await tx.become("authenticated", reader);
      assert.deepEqual(
        await visible(tx, ids),
        [],
        "a signed-in reader still sees it",
      );
      assert.equal(await markCard(), "P0002", "a reader marks the card");
      const overview = await tx.query(
        `select 1 from public.journey_overview(owner => $1)`,
        [author],
      );
      assert.equal(overview.length, 0, "journey_overview still lists the run");
      const [commentable] = await tx.query<{ v: boolean }>(
        `select public.content_comments_visible('review', $1) as v`,
        [ids.review],
      );
      assert.equal(commentable.v, false);

      await tx.become("anon");
      assert.deepEqual(await visible(tx, ids), [], "a visitor still sees it");

      // The account itself and staff keep seeing it.
      await tx.become("authenticated", author);
      assert.deepEqual(await visible(tx, ids), EVERYTHING);
      const own = await tx.query(
        `select 1 from public.journey_overview(owner => $1)`,
        [author],
      );
      assert.equal(own.length, 1);
      await tx.become("authenticated", moderator);
      assert.deepEqual(await visible(tx, ids), EVERYTHING);
    });
  },
);

test("an expired suspension shows the content again", { skip }, async () => {
  await withRollback(async (tx) => {
    const { author, reader, moderator, ids } = await seed(tx);
    await tx.query(
      `insert into public.profile_moderation_state
         (profile_id, banned_at, banned_until, reason, moderated_by)
       values ($1, now() - interval '8 days', now() - interval '1 day', 'served', $2)`,
      [author, moderator],
    );
    await tx.become("anon");
    assert.deepEqual(await visible(tx, ids), EVERYTHING);
    await tx.become("authenticated", reader);
    assert.deepEqual(await visible(tx, ids), EVERYTHING);
  });
});

test("nobody can reply to a suspended author's comment", { skip }, async () => {
  await withRollback(async (tx) => {
    const { author, reader, moderator, ids } = await seed(tx);
    await tx.query(
      `insert into public.profile_moderation_state (profile_id, reason, moderated_by)
       values ($1, 'permanent', $2)`,
      [author, moderator],
    );
    await tx.become("authenticated", reader);
    assert.equal(
      await tx.attempt(
        `select public.create_content_comment('review', $1, 'answer', $2)`,
        [ids.bystanderReview, ids.threadComment],
      ),
      "P0002",
    );
    // Nor comment on their posts, which are no longer there to read.
    assert.equal(
      await tx.attempt(
        `select public.create_content_comment('review', $1, 'hi', null)`,
        [ids.review],
      ),
      "42501",
    );
  });
});

// The people search lists profiles, which stay readable, and leaves out the
// accounts this set names with one anti-join per query. It answers what
// `author_hidden_from_viewer` answers: everybody's active suspensions but the
// caller's own, and none for staff.
test(
  "people search can leave suspended accounts out in one call",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, bystander, reader, moderator } = await seed(tx);
      const served = await makeProfile(tx, { username: "suspendserved" });
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
         values ($1, now() + interval '7 days', 'test suspension', $2)`,
        [author, moderator],
      );
      await tx.query(
        `insert into public.profile_moderation_state
           (profile_id, banned_at, banned_until, reason, moderated_by)
         values ($1, now() - interval '8 days', now() - interval '1 day', 'served', $2)`,
        [served, moderator],
      );
      const hidden = async () =>
        (
          await tx.query<{ id: string }>(
            `select id from public.hidden_suspended_profiles() as hidden(id)`,
          )
        ).map((row) => row.id);
      // The exclusion as the people search route writes it.
      const found = async () =>
        (
          await tx.query<{ id: string }>(
            `select id from public.profiles
              where username is not null and username ilike 'suspend%'
                and not exists (
                  select 1 from public.hidden_suspended_profiles() hidden(id)
                   where hidden.id = profiles.id
                )`,
          )
        ).map((row) => row.id);

      await tx.become("anon");
      assert.ok((await hidden()).includes(author));
      assert.ok(!(await hidden()).includes(served), "an expired ban hides");
      assert.ok(!(await found()).includes(author), "a visitor finds them");
      assert.ok((await found()).includes(bystander));
      assert.ok((await found()).includes(served));

      await tx.become("authenticated", reader);
      assert.ok(!(await found()).includes(author), "a reader finds them");

      await tx.become("authenticated", author);
      assert.ok(!(await hidden()).includes(author));
      assert.ok(
        (await found()).includes(author),
        "they cannot find themselves",
      );

      await tx.become("authenticated", moderator);
      assert.deepEqual(await hidden(), [], "staff are told to hide someone");
      assert.ok((await found()).includes(author));
    });
  },
);
