import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Threads under somebody else's post, and what their notifications keep.
 *
 * Two holes, both in places where three people meet. A block was checked
 * against the post's owner only, so two people who had blocked each other
 * still read and answered each other under a third party's review. And a
 * comment notification stores the first 80 characters of the comment, so a
 * reply removed for abuse went on being quoted in the recipient's inbox; a
 * deleted review, session or list left its likes and notifications behind.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

async function review(tx: Tx, owner: string, game = 6601) {
  const [row] = await tx.query<{ id: string }>(
    `insert into public.reviews (profile_id, igdb_id, game_slug, content)
     values ($1, $2, 'thread-game', 'a review') returning id`,
    [owner, game],
  );
  return row.id;
}

test(
  "a block hides a commenter in a third party's thread, both ways",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "threadowner" });
      const blocker = await makeProfile(tx, { username: "threadblocker" });
      const blocked = await makeProfile(tx, { username: "threadblocked" });
      const bystander = await makeProfile(tx, { username: "threadbystander" });
      const post = await review(tx, owner);
      const [fromBlocked] = await tx.query<{ id: string }>(
        `insert into public.content_comments (content_type, content_id, author_id, body)
       values ('review', $1, $2, 'from the blocked one') returning id`,
        [post, blocked],
      );
      const [fromBlocker] = await tx.query<{ id: string }>(
        `insert into public.content_comments (content_type, content_id, author_id, body)
       values ('review', $1, $2, 'from the blocker') returning id`,
        [post, blocker],
      );
      await tx.query(
        `insert into public.blocks (blocker_id, blocked_id) values ($1, $2)`,
        [blocker, blocked],
      );
      const thread = async () =>
        (
          await tx.query<{ id: string }>(
            `select id from public.get_content_comments('review', $1)`,
            [post],
          )
        ).map((row) => row.id);

      await tx.become("authenticated", blocker);
      assert.deepEqual(
        await thread(),
        [fromBlocker.id],
        "the blocker still reads the blocked account",
      );
      assert.deepEqual(
        await tx.query(`select 1 from public.content_comments where id = $1`, [
          fromBlocked.id,
        ]),
        [],
        "the comment is hidden by get_content_comments but not by the table's policy",
      );
      assert.equal(
        await tx.attempt(
          `select public.create_content_comment('review', $1, 'answer', $2)`,
          [post, fromBlocked.id],
        ),
        "42501",
        "the blocker can still reply to the blocked account",
      );

      await tx.become("authenticated", blocked);
      assert.deepEqual(
        await thread(),
        [fromBlocked.id],
        "the blocked account still reads the blocker",
      );
      assert.equal(
        await tx.attempt(
          `select public.create_content_comment('review', $1, 'answer', $2)`,
          [post, fromBlocker.id],
        ),
        "42501",
      );

      // Everybody else reads both and may answer either.
      await tx.become("authenticated", bystander);
      assert.deepEqual(
        new Set(await thread()),
        new Set([fromBlocked.id, fromBlocker.id]),
      );
      assert.equal(
        await tx.attempt(
          `select public.create_content_comment('review', $1, 'answer', $2)`,
          [post, fromBlocked.id],
        ),
        null,
      );
    });
  },
);

test("replying on a profile across a block is refused", { skip }, async () => {
  await withRollback(async (tx) => {
    const wall = await makeProfile(tx, { username: "threadwall" });
    const blocker = await makeProfile(tx, { username: "wallblocker" });
    const blocked = await makeProfile(tx, { username: "wallblocked" });
    const [comment] = await tx.query<{ id: string }>(
      `insert into public.profile_comments (profile_id, author_id, body)
       values ($1, $2, 'on the wall') returning id`,
      [wall, blocked],
    );
    await tx.query(
      `insert into public.blocks (blocker_id, blocked_id) values ($1, $2)`,
      [blocker, blocked],
    );
    await tx.become("authenticated", blocker);
    assert.equal(
      await tx.attempt(
        `select public.create_profile_comment($1, 'answer', $2)`,
        [wall, comment.id],
      ),
      "42501",
    );
  });
});

test(
  "a deleted or removed comment takes its notifications with it",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "notifyowner" });
      const writer = await makeProfile(tx, { username: "notifywriter" });
      const liker = await makeProfile(tx, { username: "notifyliker" });
      const moderator = await makeProfile(tx, {
        role: "MODERATOR",
        username: "notifymod",
      });
      const post = await review(tx, owner);
      const notified = (target: string) =>
        tx.query<{ kind: string; target_title: string }>(
          `select kind, target_title from public.notifications where target_id = $1 order by kind`,
          [target],
        );

      // The author deletes their own comment.
      await tx.become("authenticated", writer);
      const [own] = await tx.query<{ id: string }>(
        `select id from public.create_content_comment('review', $1, 'you are an idiot', null)`,
        [post],
      );
      await tx.become("authenticated", liker);
      await tx.query(
        `select public.toggle_content_like('content_comment', $1)`,
        [own.id],
      );
      await asSuperuser(tx);
      assert.deepEqual(
        (await notified(own.id)).map((row) => row.kind),
        ["post_comment", "post_comment_like"],
        "the seed did not notify, so this proves nothing",
      );
      await tx.become("authenticated", writer);
      await tx.query(`select public.delete_content_comment($1)`, [own.id]);
      await asSuperuser(tx);
      assert.deepEqual(
        await notified(own.id),
        [],
        "the inbox still quotes a deleted comment",
      );

      // A moderator removes another one: the quote goes, the notice stays.
      await tx.become("authenticated", writer);
      const [abusive] = await tx.query<{ id: string }>(
        `select id from public.create_content_comment('review', $1, 'abusive words', null)`,
        [post],
      );
      await tx.become("authenticated", moderator);
      await tx.query(
        `select public.moderate_content_comment($1, 'Abuse', null)`,
        [abusive.id],
      );
      await asSuperuser(tx);
      assert.deepEqual(
        (await notified(abusive.id)).map((row) => [row.kind, row.target_title]),
        [["moderation_comment_removed", "Abuse"]],
      );

      // Profile comments follow the same rule.
      await tx.become("authenticated", writer);
      const [wall] = await tx.query<{ id: string }>(
        `select id from public.create_profile_comment($1, 'mean words', null)`,
        [owner],
      );
      await asSuperuser(tx);
      assert.equal((await notified(wall.id)).length, 1);
      await tx.become("authenticated", writer);
      await tx.query(`select public.delete_profile_comment($1)`, [wall.id]);
      await asSuperuser(tx);
      assert.deepEqual(await notified(wall.id), []);
    });
  },
);

test(
  "a deleted review, session or list leaves nothing behind",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "postowner" });
      const fan = await makeProfile(tx, { username: "postfan" });
      const moderator = await makeProfile(tx, {
        role: "MODERATOR",
        username: "postmod",
      });
      const reviewId = await review(tx, owner);
      const [entry] = await tx.query<{ id: string }>(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug)
       values ($1, 6601, 'thread-game') returning id`,
        [owner],
      );
      const [list] = await tx.query<{ id: string }>(
        `insert into public.game_lists (profile_id, name) values ($1, 'Doomed') returning id`,
        [owner],
      );
      const posts: [type: string, id: string][] = [
        ["review", reviewId],
        ["diary", entry.id],
        ["list", list.id],
      ];
      const comments: string[] = [];
      await tx.become("authenticated", fan);
      for (const [type, id] of posts) {
        await tx.query(`select public.toggle_content_like($1, $2)`, [type, id]);
        const [comment] = await tx.query<{ id: string }>(
          `select id from public.create_content_comment($1, $2, 'nice', null)`,
          [type, id],
        );
        comments.push(comment.id);
      }
      await asSuperuser(tx);
      const left = async () => ({
        notifications: Number(
          (
            await tx.query<{ n: string }>(
              `select count(*) as n from public.notifications where target_id = any($1::uuid[])`,
              [[...posts.map(([, id]) => id), ...comments]],
            )
          )[0].n,
        ),
        likes: Number(
          (
            await tx.query<{ n: string }>(
              `select count(*) as n from public.content_likes where content_id = any($1::uuid[])`,
              [posts.map(([, id]) => id)],
            )
          )[0].n,
        ),
        comments: Number(
          (
            await tx.query<{ n: string }>(
              `select count(*) as n from public.content_comments where id = any($1::uuid[])`,
              [comments],
            )
          )[0].n,
        ),
      });
      assert.deepEqual(await left(), {
        notifications: 6,
        likes: 3,
        comments: 3,
      });

      await tx.become("authenticated", owner);
      await tx.query(`select public.delete_review($1)`, [reviewId]);
      await tx.query(`select public.delete_diary_entry($1)`, [entry.id]);
      await tx.become("authenticated", moderator);
      await tx.query(`select public.moderate_post('LIST', $1, 'Spam', null)`, [
        list.id,
      ]);
      await asSuperuser(tx);
      // The moderator's notice to the owner points at the removed list and stays.
      assert.deepEqual(await left(), {
        notifications: 1,
        likes: 0,
        comments: 0,
      });
      const [notice] = await tx.query<{ kind: string }>(
        `select kind from public.notifications where target_id = $1`,
        [list.id],
      );
      assert.equal(notice.kind, "moderation_list_removed");
    });
  },
);
