import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * What a deleted comment or post takes with it, and what it leaves.
 *
 * Two defects in the cleanup 0116 added. `content_likes` refuses a mutation
 * from a suspended account or from a session missing its second factor (every
 * API key of a two-factor account), and the cleanup triggers deleted likes
 * under the caller's identity, so deleting a comment failed exactly when
 * somebody had liked it. And deleting a review, session or list deleted every
 * comment under it, the ones an open report was about included, leaving the
 * report with nothing to show the moderator.
 *
 * Since 0118 a removed comment keeps its likes on the tombstone, likes deleted
 * by a trigger are not held to the caller's second factor, and a comment an
 * open report is about stays (with the comments it answers) until the last
 * such report closes.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

async function count(tx: Tx, sql: string, values: unknown[]) {
  const [row] = await tx.query<{ n: string }>(sql, values);
  return Number(row.n);
}

async function review(tx: Tx, owner: string) {
  const [row] = await tx.query<{ id: string }>(
    `insert into public.reviews (profile_id, igdb_id, game_slug, content)
     values ($1, 6801, 'cleanup-game', 'a review') returning id`,
    [owner],
  );
  return row.id;
}

async function comment(
  tx: Tx,
  type: string,
  post: string,
  author: string,
  body: string,
  parent: string | null = null,
) {
  const [row] = await tx.query<{ id: string }>(
    `insert into public.content_comments (content_type, content_id, author_id, body, parent_id)
     values ($1, $2, $3, $4, $5) returning id`,
    [type, post, author, body, parent],
  );
  return row.id;
}

async function like(tx: Tx, liker: string, type: string, id: string) {
  await tx.become("authenticated", liker);
  await tx.query(`select public.toggle_content_like($1, $2)`, [type, id]);
  await asSuperuser(tx);
}

async function twoFactor(tx: Tx, profile: string) {
  await asSuperuser(tx);
  await tx.query(
    `update uloggd_auth."user" set two_factor_enabled = true where id = $1`,
    [profile],
  );
}

test(
  "deleting a liked comment asks for what deleting an unliked one asks for",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "cleanowner" });
      const author = await makeProfile(tx, { username: "cleanauthor" });
      const fan = await makeProfile(tx, { username: "cleanfan" });
      const post = await review(tx, owner);
      const liked = await comment(tx, "review", post, author, "liked words");
      const plain = await comment(tx, "review", post, author, "plain words");
      const onOwnersPost = await comment(tx, "review", post, fan, "fan words");
      await like(tx, fan, "content_comment", liked);
      await like(tx, author, "content_comment", onOwnersPost);
      await twoFactor(tx, author);
      await twoFactor(tx, owner);

      // An API key of a two-factor account never carries the second factor.
      await tx.become("authenticated", author);
      assert.equal(
        await tx.attempt(`select public.delete_content_comment($1)`, [plain]),
        null,
      );
      assert.equal(
        await tx.attempt(`select public.delete_content_comment($1)`, [liked]),
        null,
        "a liked comment needed a second factor an unliked one did not",
      );
      // The post's owner clearing their own thread, the same way.
      await tx.become("authenticated", owner);
      assert.equal(
        await tx.attempt(`select public.delete_content_comment($1)`, [
          onOwnersPost,
        ]),
        null,
      );

      await asSuperuser(tx);
      assert.equal(
        await count(
          tx,
          `select count(*) as n from public.content_likes
            where content_type = 'content_comment' and content_id = any($1::uuid[])`,
          [[liked, onOwnersPost]],
        ),
        2,
        "the tombstones lost their likes",
      );
      assert.equal(
        await count(
          tx,
          `select count(*) as n from public.notifications where target_id = any($1::uuid[])`,
          [[liked, plain, onOwnersPost]],
        ),
        0,
        "the inbox still quotes a deleted comment",
      );

      // A suspended author, the same.
      const suspended = await makeProfile(tx, { username: "cleansuspended" });
      const theirs = await comment(tx, "review", post, suspended, "mine");
      await like(tx, fan, "content_comment", theirs);
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test suspension')`,
        [suspended],
      );
      await tx.become("authenticated", suspended);
      assert.equal(
        await tx.attempt(`select public.delete_content_comment($1)`, [theirs]),
        null,
      );
    });
  },
);

test(
  "the cleanup after a deletion does not depend on the caller's second factor",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const author = await makeProfile(tx, { username: "cleanhard" });
      const owner = await makeProfile(tx, { username: "cleanhardowner" });
      const fan = await makeProfile(tx, { username: "cleanhardfan" });
      const post = await review(tx, owner);
      const likedComment = await comment(tx, "review", post, author, "words");
      await like(tx, fan, "content_comment", likedComment);
      const [shot] = await tx.query<{ id: string }>(
        `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url)
         values ($1, 6801, 'cleanup-game', 1920, 1080, 'https://cdn.imgchest.com/files/cleanup.webp')
         returning id`,
        [author],
      );
      await like(tx, fan, "screenshot", shot.id);
      const underShot = await comment(tx, "screenshot", shot.id, fan, "nice");
      await like(tx, author, "content_comment", underShot);
      await twoFactor(tx, author);

      // Clearing comments and screenshots deletes rows that ask for no second
      // factor; the likes on them go with them whoever liked them.
      await tx.become("authenticated", author);
      assert.equal(
        await tx.attempt(`select public.erase_account_data('comments')`),
        null,
        "a liked comment could not be cleared without the second factor",
      );
      assert.equal(
        await tx.attempt(`select public.erase_account_data('screenshots')`),
        null,
        "a liked screenshot could not be cleared without the second factor",
      );
      await asSuperuser(tx);
      assert.equal(
        await count(
          tx,
          `select count(*) as n from public.content_likes where content_id = any($1::uuid[])`,
          [[likedComment, shot.id, underShot]],
        ),
        0,
      );

      // A post asks for the second factor itself, liked or not, so deleting
      // one answers the same either way.
      const likedPost = await review(tx, author);
      const plainPost = await review(tx, author);
      await like(tx, fan, "review", likedPost);
      const reply = await comment(tx, "review", likedPost, fan, "reply");
      await like(tx, fan, "content_comment", reply);
      await tx.become("authenticated", author);
      assert.equal(
        await tx.attempt(`select public.delete_review($1)`, [plainPost]),
        "42501",
      );
      assert.equal(
        await tx.attempt(`select public.delete_review($1)`, [likedPost]),
        "42501",
      );
      // With it, the post goes with its likes, its comments and theirs.
      await tx.query(`select set_config('uloggd.mfa_verified', 'true', true)`);
      assert.equal(
        await tx.attempt(`select public.delete_review($1)`, [likedPost]),
        null,
      );
      await asSuperuser(tx);
      assert.equal(
        await count(
          tx,
          `select count(*) as n from public.content_likes where content_id = any($1::uuid[])`,
          [[likedPost, reply]],
        ),
        0,
      );

      // Nobody's own like became easier to remove: unliking still asks for
      // the second factor, and a like cannot be deleted directly at all.
      const kept = await review(tx, owner);
      await tx.query(
        `insert into public.content_likes (profile_id, content_type, content_id)
         values ($1, 'review', $2)`,
        [author, kept],
      );
      await tx.become("authenticated", author);
      assert.equal(
        await tx.attempt(`select public.toggle_content_like('review', $1)`, [
          kept,
        ]),
        "42501",
      );
      await tx.query(
        `delete from public.content_likes where content_type = 'review' and content_id = $1`,
        [kept],
      );
      await tx.become("authenticated", fan);
      await tx.query(
        `delete from public.content_likes where content_type = 'review' and content_id = $1`,
        [kept],
      );
      await asSuperuser(tx);
      assert.equal(
        await count(
          tx,
          `select count(*) as n from public.content_likes where content_id = $1`,
          [kept],
        ),
        1,
        "a like was deleted outside toggle_content_like",
      );
    });
  },
);

test(
  "a comment an open report is about outlives the post it was on",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "keptowner" });
      const writer = await makeProfile(tx, { username: "keptwriter" });
      const replier = await makeProfile(tx, { username: "keptreplier" });
      const reporter = await makeProfile(tx, { username: "keptreporter" });
      const witness = await makeProfile(tx, { username: "keptwitness" });
      const moderator = await makeProfile(tx, {
        role: "MODERATOR",
        username: "keptmoderator",
      });
      const post = await review(tx, owner);
      const parent = await comment(tx, "review", post, writer, "context");
      const reported = await comment(
        tx,
        "review",
        post,
        replier,
        "abusive reply",
        parent,
      );
      const below = await comment(
        tx,
        "review",
        post,
        writer,
        "answer to the abuse",
        reported,
      );
      const unrelated = await comment(tx, "review", post, writer, "unrelated");
      await like(tx, writer, "content_comment", reported);
      const file = async (who: string, about: string, author: string) => {
        const [row] = await tx.query<{ id: string }>(
          `insert into public.reports (reporter_id, target_profile_id, content_type, content_id, reason)
           values ($1, $2, 'CONTENT_COMMENT', $3, 'HARASSMENT') returning id`,
          [who, author, about],
        );
        return row.id;
      };
      const first = await file(reporter, reported, replier);
      const second = await file(witness, reported, replier);
      const left = async () =>
        (
          await tx.query<{ id: string }>(
            `select id from public.content_comments
              where id = any($1::uuid[]) order by created_at`,
            [[parent, reported, below, unrelated]],
          )
        ).map((row) => row.id);

      await tx.become("authenticated", owner);
      await tx.query(`select public.delete_review($1)`, [post]);
      await asSuperuser(tx);
      assert.deepEqual(
        new Set(await left()),
        new Set([parent, reported]),
        "deleting the post took the reported comment, or kept what nobody reported",
      );
      assert.equal(
        await count(
          tx,
          `select count(*) as n from public.content_likes where content_id = $1`,
          [reported],
        ),
        1,
        "the reported comment lost its likes",
      );

      // Readers cannot reach it; the console still shows what was said.
      await tx.become("anon");
      assert.deepEqual(
        await tx.query(`select id from public.content_comments where id = $1`, [
          reported,
        ]),
        [],
      );
      await tx.become("authenticated", moderator);
      const [card] = await tx.query<{
        target: { exists: boolean; excerpt: string };
      }>(
        `select target from public.moderation_reports(report_ids => array[$1]::uuid[])`,
        [first],
      );
      assert.equal(card.target.exists, true);
      assert.equal(card.target.excerpt, "abusive reply");

      // One report closed, one still open: it stays.
      await tx.query(
        `select public.moderate_report($1, 'DISMISSED', null, 'OPEN')`,
        [first],
      );
      await asSuperuser(tx);
      assert.deepEqual(new Set(await left()), new Set([parent, reported]));

      // The last one closed: the comment and the thread kept for it go.
      await tx.become("authenticated", moderator);
      await tx.query(
        `select public.moderate_content_comment($1, 'Harassment', $2)`,
        [reported, second],
      );
      await asSuperuser(tx);
      assert.deepEqual(await left(), []);
      assert.equal(
        await count(
          tx,
          `select count(*) as n from public.content_likes where content_id = $1`,
          [reported],
        ),
        0,
      );
      const [closed] = await tx.query<{ status: string }>(
        `select status::text from public.reports where id = $1`,
        [second],
      );
      assert.equal(closed.status, "RESOLVED");
    });
  },
);

test(
  "a kept comment goes with its reporter's account, and every kind of post keeps one",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "keptkindowner" });
      const writer = await makeProfile(tx, { username: "keptkindwriter" });
      const reporter = await makeProfile(tx, { username: "keptkindreporter" });
      const moderator = await makeProfile(tx, {
        role: "MODERATOR",
        username: "keptkindmod",
      });
      const [entry] = await tx.query<{ id: string }>(
        `insert into public.diary_entries (profile_id, igdb_id, game_slug)
         values ($1, 6801, 'cleanup-game') returning id`,
        [owner],
      );
      const [list] = await tx.query<{ id: string }>(
        `insert into public.game_lists (profile_id, name) values ($1, 'Kept') returning id`,
        [owner],
      );
      const [shot] = await tx.query<{ id: string }>(
        `insert into public.screenshots (profile_id, igdb_id, game_slug, width, height, image_url)
         values ($1, 6801, 'cleanup-game', 1920, 1080, 'https://cdn.imgchest.com/files/kept.webp')
         returning id`,
        [owner],
      );
      const kept: string[] = [];
      const dropped: string[] = [];
      for (const [type, id] of [
        ["diary", entry.id],
        ["list", list.id],
        ["screenshot", shot.id],
      ]) {
        const reported = await comment(tx, type, id, writer, `bad on ${type}`);
        kept.push(reported);
        dropped.push(await comment(tx, type, id, writer, `fine on ${type}`));
        await tx.query(
          `insert into public.reports (reporter_id, target_profile_id, content_type, content_id, reason)
           values ($1, $2, 'CONTENT_COMMENT', $3, 'SPAM')`,
          [reporter, writer, reported],
        );
      }
      const remaining = async (ids: string[]) =>
        count(
          tx,
          `select count(*) as n from public.content_comments where id = any($1::uuid[])`,
          [ids],
        );

      await tx.become("authenticated", owner);
      await tx.query(`select public.delete_diary_entry($1)`, [entry.id]);
      await tx.become("authenticated", moderator);
      await tx.query(`select public.moderate_post('LIST', $1, 'Spam', null)`, [
        list.id,
      ]);
      await asSuperuser(tx);
      await tx.query(`delete from public.screenshots where id = $1`, [shot.id]);
      assert.equal(await remaining(kept), 3, "a reported comment was deleted");
      assert.equal(await remaining(dropped), 0);

      // The reporter leaves: their reports go, and nothing keeps the comments.
      await tx.query(`delete from uloggd_auth."user" where id = $1`, [
        reporter,
      ]);
      assert.equal(await remaining(kept), 0);

      // Comments left on posts deleted before any of this, as the migration
      // found them: the reported one stays, the rest go.
      const ghost = "00000000-0000-4000-8000-0000000000aa";
      const orphanReported = await comment(tx, "review", ghost, writer, "x");
      const orphanPlain = await comment(tx, "review", ghost, writer, "y");
      const witness = await makeProfile(tx, { username: "keptkindwitness" });
      await tx.query(
        `insert into public.reports (reporter_id, target_profile_id, content_type, content_id, reason)
         values ($1, $2, 'CONTENT_COMMENT', $3, 'SPAM')`,
        [witness, writer, orphanReported],
      );
      const [{ forget_post_comments: removed }] = await tx.query<{
        forget_post_comments: number;
      }>(`select private.forget_post_comments('review', $1)`, [ghost]);
      assert.equal(removed, 1);
      assert.equal(await remaining([orphanReported]), 1);
      assert.equal(await remaining([orphanPlain]), 0);
    });
  },
);
