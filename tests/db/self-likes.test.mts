import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Liking your own posts, and since 2026-10-26 your own comments too (the
 * owner: "curtir tudo que for seu é permitido sem restrição").
 *
 * Every branch of `toggle_content_like` used to carry `profile_id <>
 * auth.uid()` and answer "content not found", which is a refusal nobody asked
 * for stated in a misleading way. A like here is a bookmark as much as an
 * endorsement, and the counts are public and small, so someone padding their
 * own is visible to anyone looking.
 *
 * What must not change is the rest: nobody is notified of their own like, and
 * removing the owner clause must not have opened anything else. Those are the
 * two things this pins, because they are what a careless version of this change
 * would break.
 *
 * The comment rule that refused an author their own like lived only in the
 * interface: the database never had one. The tests after the first two pin
 * what the interface now relies on for comments and for every other kind: the
 * like is accepted and read back as the author's, it notifies nobody, it mints
 * nothing, and it still spends the shared like allowance.
 */
test(
  "an author can like and unlike their own post, and is not notified",
  { skip: hasDatabase ? false : "DIRECT_URL is not set" },
  async () => {
    await withRollback(async (tx) => {
      const [review] = await tx.query<{ id: string; profile_id: string }>(
        `select id, profile_id from public.reviews limit 1`,
      );
      assert.ok(review, "no review to test with");

      await tx.query(
        `delete from public.content_likes
          where profile_id = $1 and content_type = 'review' and content_id = $2`,
        [review.profile_id, review.id],
      );
      await tx.query(
        `delete from public.notifications
          where recipient_id = $1 and actor_id = $1 and kind = 'review_like'`,
        [review.profile_id],
      );

      await tx.become("authenticated", review.profile_id);
      const [liked] = await tx.query<{ liked: boolean; like_count: string }>(
        `select * from public.toggle_content_like('review', $1)`,
        [review.id],
      );
      assert.equal(
        liked.liked,
        true,
        "the author could not like their own post",
      );

      const [unliked] = await tx.query<{ liked: boolean }>(
        `select * from public.toggle_content_like('review', $1)`,
        [review.id],
      );
      assert.equal(unliked.liked, false, "the author could not undo it");
      await tx.query("reset role");

      const notifications = await tx.query(
        `select id from public.notifications
          where recipient_id = $1 and actor_id = $1 and kind = 'review_like'`,
        [review.profile_id],
      );
      assert.equal(
        notifications.length,
        0,
        "the author was notified about their own like",
      );
    });
  },
);

test(
  "an author can like their own private entry, and nobody else can",
  { skip: hasDatabase ? false : "DIRECT_URL is not set" },
  async () => {
    // The diary branch checks visibility inline rather than through the shared
    // function, so the author case had to be stated explicitly. Getting that
    // wrong in either direction is the risk: locking authors out of their own
    // private entries, or letting strangers reach them.
    await withRollback(async (tx) => {
      // Seeded rather than found: a version of this that borrowed a live
      // entry broke the day the last one was cleared, and mutating someone's
      // real row to PRIVATE inside the transaction was borrowed trouble even
      // while it worked.
      const authorId = await makeProfile(tx, { username: "selflikeauthor" });
      const [entry] = await tx.query<{ id: string; profile_id: string }>(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, visibility)
         values ($1, 701, 'sl-game', current_date, 'PRIVATE')
         returning id, profile_id`,
        [authorId],
      );
      // A second seeded account, not `subjects()`: that helper returns the
      // newest USER profile, which inside this transaction is the author just
      // created above.
      const other = {
        id: await makeProfile(tx, { username: "selflikeother" }),
      };

      await tx.become("authenticated", entry.profile_id);
      assert.equal(
        await tx.attempt(
          `select * from public.toggle_content_like('diary', $1)`,
          [entry.id],
        ),
        null,
        "the author cannot like their own private entry",
      );
      await tx.query("reset role");

      await tx.become("authenticated", other.id);
      assert.ok(
        await tx.attempt(
          `select * from public.toggle_content_like('diary', $1)`,
          [entry.id],
        ),
        "a stranger can like someone else's private entry",
      );
    });
  },
);

/**
 * The test's own role with no Uloggd identity: it seeds the rows and reads
 * what the triggers wrote (notifications, mineral grants, rate events), which
 * no Uloggd role can read in full. Clearing the identity keeps the seeding
 * out of the rate limits, which only count a signed-in caller.
 */
async function asTest(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

async function seeded(tx: Tx, sql: string, values: unknown[]) {
  const [row] = await tx.query<{ id: string }>(sql, values);
  return row.id;
}

/** `toggle_content_like` as the caller, read as [liked, like_count]. */
async function toggle(tx: Tx, kind: string, id: string) {
  const [row] = await tx.query<{ liked: boolean; like_count: string }>(
    `select * from public.toggle_content_like(target_type => $1, target_id => $2)`,
    [kind, id],
  );
  return [row.liked, Number(row.like_count)];
}

/**
 * Every notification an account received or caused. A self-like that wrote
 * one would show here whatever kind or target the trigger gave it.
 */
async function notificationsOf(tx: Tx, profile: string) {
  await asTest(tx);
  const [row] = await tx.query<{ n: string }>(
    `select count(*)::text as n from public.notifications
      where recipient_id = $1 or actor_id = $1`,
    [profile],
  );
  return Number(row.n);
}

/** One like notification from `actor` to `recipient` about `target`. */
async function likeNotices(
  tx: Tx,
  kind: string,
  recipient: string,
  actor: string,
  target: string,
) {
  await asTest(tx);
  const [row] = await tx.query<{ n: string }>(
    `select count(*)::text as n from public.notifications
      where kind = $1 and recipient_id = $2 and actor_id = $3 and target_id = $4`,
    [kind, recipient, actor, target],
  );
  return Number(row.n);
}

test(
  "an author likes their own comment, under their own post and under someone else's, and is not notified",
  { skip: hasDatabase ? false : "DIRECT_URL is not set" },
  async () => {
    await withRollback(async (tx) => {
      const author = await makeProfile(tx, { username: "slcommentauthor" });
      const other = await makeProfile(tx, { username: "slcommentother" });
      await asTest(tx);
      const ownReview = await seeded(
        tx,
        `insert into public.reviews (profile_id, igdb_id, game_slug, content, visibility)
         values ($1, 7811, 'sl-comment-game', 'Mine.', 'PUBLIC') returning id`,
        [author],
      );
      const theirList = await seeded(
        tx,
        `insert into public.game_lists (profile_id, name, visibility)
         values ($1, 'Theirs', 'PUBLIC') returning id`,
        [other],
      );

      for (const thread of [
        { type: "review", id: ownReview, where: "under their own post" },
        { type: "list", id: theirList, where: "under someone else's post" },
      ]) {
        await asTest(tx);
        const comment = await seeded(
          tx,
          `insert into public.content_comments (content_type, content_id, author_id, body)
           values ($1, $2, $3, 'My own words.') returning id`,
          [thread.type, thread.id, author],
        );
        const before = await notificationsOf(tx, author);

        await tx.become("authenticated", author);
        assert.deepEqual(
          await toggle(tx, "content_comment", comment),
          [true, 1],
          `the author could not like their own comment ${thread.where}`,
        );
        // The thread the page reads says the like is the author's own, so
        // the heart draws pressed for them after a reload.
        const read = (
          await tx.query<{
            id: string;
            like_count: string;
            liked_by_viewer: boolean;
          }>(
            `select id, like_count, liked_by_viewer
               from public.get_content_comments(target_type => $1, target_id => $2)`,
            [thread.type, thread.id],
          )
        ).find((row) => row.id === comment);
        assert.deepEqual(
          [read?.liked_by_viewer, Number(read?.like_count)],
          [true, 1],
          `the thread ${thread.where} does not read the author's own like`,
        );
        // Counted while the like stands: an unlike deletes the notification
        // a like wrote, so a count taken after it would miss one.
        assert.equal(
          await notificationsOf(tx, author),
          before,
          `the author's own like ${thread.where} wrote a notification`,
        );

        await tx.become("authenticated", author);
        assert.deepEqual(
          await toggle(tx, "content_comment", comment),
          [false, 0],
          `the author could not take back their own like ${thread.where}`,
        );

        // The control: the same trigger does notify the author when another
        // account likes the comment, so the silence above is the self check
        // and not a trigger that never fires.
        await tx.become("authenticated", other);
        assert.deepEqual(await toggle(tx, "content_comment", comment), [
          true,
          1,
        ]);
        assert.equal(
          await likeNotices(tx, "post_comment_like", author, other, comment),
          1,
          `another account's like on the comment ${thread.where} did not notify its author`,
        );
      }
    });
  },
);

test(
  "an author likes their own wall comment, on their own wall and on another's, and is not notified",
  { skip: hasDatabase ? false : "DIRECT_URL is not set" },
  async () => {
    await withRollback(async (tx) => {
      const author = await makeProfile(tx, { username: "slwallauthor" });
      const other = await makeProfile(tx, { username: "slwallother" });

      for (const wall of [
        { id: author, where: "on their own wall" },
        { id: other, where: "on another's wall" },
      ]) {
        await asTest(tx);
        const comment = await seeded(
          tx,
          `insert into public.profile_comments (profile_id, author_id, body)
           values ($1, $2, 'My own words.') returning id`,
          [wall.id, author],
        );
        const before = await notificationsOf(tx, author);

        await tx.become("authenticated", author);
        assert.deepEqual(
          await toggle(tx, "profile_comment", comment),
          [true, 1],
          `the author could not like their own comment ${wall.where}`,
        );
        // Read as the wall reads it (GET /api/v1/profiles/{username}/social):
        // the threads, then the likes of the comments in them.
        const [read] = await tx.query<{
          like_count: string;
          liked_by_viewer: boolean;
        }>(
          `select likes.like_count, likes.liked_by_viewer
             from public.get_profile_comment_threads(target_profile => $1, root_limit => 30) threads
             join public.get_content_likes(target_type => 'profile_comment', target_ids => array[$2]::uuid[]) likes
               on likes.content_id = threads.id`,
          [wall.id, comment],
        );
        assert.deepEqual(
          [read?.liked_by_viewer, Number(read?.like_count)],
          [true, 1],
          `the wall does not read the author's own like ${wall.where}`,
        );
        assert.equal(
          await notificationsOf(tx, author),
          before,
          `the author's own like ${wall.where} wrote a notification`,
        );

        await tx.become("authenticated", author);
        assert.deepEqual(
          await toggle(tx, "profile_comment", comment),
          [false, 0],
          `the author could not take back their own like ${wall.where}`,
        );

        await tx.become("authenticated", other);
        assert.deepEqual(await toggle(tx, "profile_comment", comment), [
          true,
          1,
        ]);
        assert.equal(
          await likeNotices(tx, "profile_comment_like", author, other, comment),
          1,
          `another account's like on the comment ${wall.where} did not notify its author`,
        );
      }
    });
  },
);

test(
  "every kind of one's own, at any visibility, can be liked, and a self-like mints nothing",
  { skip: hasDatabase ? false : "DIRECT_URL is not set" },
  async () => {
    await withRollback(async (tx) => {
      const me = await makeProfile(tx, { username: "slowneverything" });
      const stranger = await makeProfile(tx, { username: "slownstranger" });
      await asTest(tx);

      const review = await seeded(
        tx,
        `insert into public.reviews (profile_id, igdb_id, game_slug, content, visibility)
         values ($1, 7821, 'sl-own-game', 'Mine.', 'PRIVATE') returning id`,
        [me],
      );
      const list = await seeded(
        tx,
        `insert into public.game_lists (profile_id, name, visibility)
         values ($1, 'Mine', 'PRIVATE') returning id`,
        [me],
      );
      const screenshot = await seeded(
        tx,
        `insert into public.screenshots
           (profile_id, igdb_id, game_slug, width, height, image_url, visibility)
         values ($1, 7821, 'sl-own-game', 1920, 1080, $2, 'PRIVATE')
         returning id`,
        [me, `screenshots/${me}/${randomUUID()}.avif`],
      );
      const diary = await seeded(
        tx,
        `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, visibility)
         values ($1, 7821, 'sl-own-game', current_date, 'PRIVATE') returning id`,
        [me],
      );
      const draftAward = await seeded(
        tx,
        `insert into public.game_awards (profile_id, name, year, mode, categories, status)
         values ($1, 'Mine', 2026, 'PERSONAL', $2, 'DRAFT') returning id`,
        [
          me,
          JSON.stringify([
            {
              id: "00000000-0000-4000-8000-0000000000c1",
              name: "Game of the year",
              description: "",
              max_nominees: 5,
              nominees: [1],
              winner: 1,
            },
          ]),
        ],
      );
      const postComment = await seeded(
        tx,
        `insert into public.content_comments (content_type, content_id, author_id, body)
         values ('review', $2, $1, 'Under my private review.') returning id`,
        [me, review],
      );
      const wallComment = await seeded(
        tx,
        `insert into public.profile_comments (profile_id, author_id, body)
         values ($1, $1, 'On my own wall.') returning id`,
        [me],
      );
      const own: [kind: string, id: string][] = [
        ["review", review],
        ["list", list],
        ["screenshot", screenshot],
        ["diary", diary],
        ["award", draftAward],
        ["content_comment", postComment],
        ["profile_comment", wallComment],
      ];

      // What a like could move: a level's minerals, XP, and the like
      // allowance. Read after the seeding, whose own writes earn XP.
      async function standing() {
        await asTest(tx);
        const [row] = await tx.query<{
          minerals: string;
          xp: string;
          likes: string;
        }>(
          `select
             (select count(*) from public.mineral_grants where profile_id = $1)::text as minerals,
             (select xp from public.profile_level($1))::text as xp,
             (select count(*) from private.rate_events
               where profile_id = $1 and action = 'like')::text as likes`,
          [me],
        );
        return {
          minerals: Number(row.minerals),
          xp: Number(row.xp),
          likes: Number(row.likes),
        };
      }

      const before = await standing();
      const noticesBefore = await notificationsOf(tx, me);
      await tx.become("authenticated", me);
      for (const [kind, id] of own) {
        assert.deepEqual(
          await toggle(tx, kind, id),
          [true, 1],
          `the owner could not like their own ${kind}`,
        );
      }
      const after = await standing();
      assert.equal(
        after.minerals,
        before.minerals,
        "a self-like minted minerals",
      );
      assert.equal(after.xp, before.xp, "a self-like earned XP");
      assert.equal(
        after.likes - before.likes,
        own.length,
        "a self-like did not spend the like allowance",
      );
      assert.equal(
        await notificationsOf(tx, me),
        noticesBefore,
        "a self-like wrote a notification",
      );

      // The owner's right, not an opening: what is private or a draft stays
      // out of a stranger's reach, answered as not found.
      await tx.become("authenticated", stranger);
      for (const [kind, id] of own) {
        if (kind === "profile_comment") continue; // a wall is public
        assert.equal(
          await tx.attempt(
            `select * from public.toggle_content_like(target_type => $1, target_id => $2)`,
            [kind, id],
          ),
          "P0002",
          `a stranger reached someone's private ${kind}`,
        );
      }
      await tx.become("anon");
      assert.equal(
        await tx.attempt(
          `select * from public.toggle_content_like(target_type => 'profile_comment', target_id => $1)`,
          [wallComment],
        ),
        "42501",
        "a signed-out reader could like",
      );

      // A full allowance refuses a self-like as it refuses anyone's, with the
      // retry the API reads from the hint.
      await tx.become("authenticated", me);
      assert.deepEqual(await toggle(tx, "review", review), [false, 0]);
      await asTest(tx);
      await tx.query(
        `insert into private.rate_events (profile_id, action)
         select $1, 'like' from generate_series(1, 60 - $2::int)`,
        [me, after.likes],
      );
      await tx.become("authenticated", me);
      assert.equal(
        await tx.attempt(
          `select * from public.toggle_content_like(target_type => 'review', target_id => $1)`,
          [review],
        ),
        "53400",
        "a self-like went past a full like allowance",
      );
    });
  },
);
