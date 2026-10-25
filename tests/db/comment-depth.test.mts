import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * How deep a thread goes (db/migrations/0140_comments_depth_and_gif.sql).
 *
 * A reply under a post stopped at the third level until 0140; the wall went
 * to six. Both now go to six, and the write functions refuse the seventh
 * with 22023, which the routes answer as 400 and the thread reads as "no
 * more replies here" (COMMENT_LEVELS in src/features/comments/comments.ts).
 * The limit has to stay below the 64 levels forget_post_comments walks up
 * to keep a reported reply's ancestors when its post is deleted: a deeper
 * reply would lose its thread, and with `parent_id` cascading, itself.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

async function people(tx: Tx) {
  return {
    owner: await makeProfile(tx, { username: "depthowner" }),
    ana: await makeProfile(tx, { username: "depthana" }),
    bia: await makeProfile(tx, { username: "depthbia" }),
    stranger: await makeProfile(tx, { username: "depthstranger" }),
    moderator: await makeProfile(tx, {
      role: "MODERATOR",
      username: "depthmoderator",
    }),
  };
}

async function review(tx: Tx, owner: string) {
  const [row] = await tx.query<{ id: string }>(
    `insert into public.reviews (profile_id, igdb_id, game_slug, content, visibility)
     values ($1, 6621, 'depth-game', 'a review', 'PUBLIC') returning id`,
    [owner],
  );
  return row.id;
}

/** A reply on the post, as `who`, the way the API route names it. */
async function onPost(
  tx: Tx,
  who: string,
  post: string,
  body: string,
  parent: string | null,
) {
  await tx.become("authenticated", who);
  const [row] = await tx.query<{ id: string }>(
    `select id from public.create_content_comment(
       target_type => 'review', target_id => $1, comment_body => $2,
       parent_comment => $3, spoilers => false)`,
    [post, body, parent],
  );
  return row.id;
}

async function onWall(
  tx: Tx,
  who: string,
  wall: string,
  body: string,
  parent: string | null,
) {
  await tx.become("authenticated", who);
  const [row] = await tx.query<{ id: string }>(
    `select id from public.create_profile_comment(
       target_profile => $1, comment_body => $2, parent_comment => $3,
       spoilers => false)`,
    [wall, body, parent],
  );
  return row.id;
}

/** The SQLSTATE and message of a statement expected to be refused. */
async function refusal(tx: Tx, sql: string, values: unknown[]) {
  await tx.query("savepoint refusal");
  try {
    await tx.query(sql, values);
    await tx.query("release savepoint refusal");
    return null;
  } catch (error) {
    await tx.query("rollback to savepoint refusal");
    const { code, message } = error as { code?: string; message?: string };
    return { code, message };
  }
}

test(
  "a thread under a post goes six levels deep, and the seventh is refused",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, ana, bia, stranger } = await people(tx);
      const post = await review(tx, owner);

      // Two people answering each other, one level at a time.
      const levels: string[] = [];
      for (let level = 1; level <= 6; level += 1)
        levels.push(
          await onPost(
            tx,
            level % 2 ? ana : bia,
            post,
            `level ${level}`,
            levels.at(-1) ?? null,
          ),
        );
      // The limit is about the parent's level, not the thread's: another
      // answer to the fifth level is a sixth level too.
      const sibling = await onPost(tx, owner, post, "level 6 again", levels[4]);

      await tx.become("authenticated", ana);
      assert.deepEqual(
        await refusal(
          tx,
          `select public.create_content_comment('review', $1, 'level 7', $2)`,
          [post, levels[5]],
        ),
        { code: "22023", message: "reply depth limit" },
      );

      // Every level counts, a removed one included: the fourth level's
      // author takes it back, and the sixth still has five above it.
      await tx.become("authenticated", bia);
      await tx.query(`select public.delete_content_comment($1)`, [levels[3]]);
      await tx.become("authenticated", owner);
      assert.equal(
        (
          await refusal(
            tx,
            `select public.create_content_comment('review', $1, 'level 7', $2)`,
            [post, sibling],
          )
        )?.code,
        "22023",
      );

      // The refusals that come before the depth still do.
      await tx.become("anon");
      assert.equal(
        (
          await refusal(
            tx,
            `select public.create_content_comment('review', $1, 'hi', $2)`,
            [post, levels[2]],
          )
        )?.code,
        "42501",
      );
      await asSuperuser(tx);
      await tx.query(
        `insert into public.blocks (blocker_id, blocked_id) values ($1, $2)`,
        [ana, stranger],
      );
      await tx.become("authenticated", stranger);
      assert.deepEqual(
        await refusal(
          tx,
          `select public.create_content_comment('review', $1, 'hi', $2)`,
          [post, levels[4]],
        ),
        { code: "42501", message: "interaction unavailable" },
      );

      // A visitor reads the whole thread, every level of it.
      await tx.become("anon");
      const thread = await tx.query<{ id: string; parent_id: string | null }>(
        `select id, parent_id from public.get_content_comments('review', $1)`,
        [post],
      );
      assert.deepEqual(
        new Set(thread.map((row) => row.id)),
        new Set([...levels, sibling]),
      );
      const parent = new Map(thread.map((row) => [row.id, row.parent_id]));
      let depth = 0;
      for (let at: string | null = levels[5]; at; at = parent.get(at) ?? null)
        depth += 1;
      assert.equal(depth, 6);
    });
  },
);

test("a wall's thread still stops at six levels", { skip }, async () => {
  await withRollback(async (tx) => {
    const { owner, ana, bia } = await people(tx);
    // Two authors, so neither reaches the wall's five comments a minute.
    const levels: string[] = [];
    for (let level = 1; level <= 6; level += 1)
      levels.push(
        await onWall(
          tx,
          level % 2 ? ana : bia,
          owner,
          `level ${level}`,
          levels.at(-1) ?? null,
        ),
      );
    await tx.become("authenticated", owner);
    assert.deepEqual(
      await refusal(
        tx,
        `select public.create_profile_comment($1, 'level 7', $2)`,
        [owner, levels[5]],
      ),
      { code: "22023", message: "thread depth limit" },
    );
    // The wall's owner may answer the fifth level, as anyone may.
    await onWall(tx, owner, owner, "level 6 again", levels[4]);
  });
});

test(
  "a reported reply at the deepest level keeps its whole thread when the post goes",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, ana, bia, stranger, moderator } = await people(tx);
      const post = await review(tx, owner);
      const levels: string[] = [];
      for (let level = 1; level <= 6; level += 1)
        levels.push(
          await onPost(
            tx,
            level % 2 ? ana : bia,
            post,
            `level ${level}`,
            levels.at(-1) ?? null,
          ),
        );
      // Another thread nobody reported, which goes with the post.
      const unrelated = await onPost(tx, stranger, post, "unrelated", null);
      await onPost(tx, ana, post, "answer", unrelated);

      // Somebody reports the sixth level, as the report route files it.
      await tx.become("authenticated", stranger);
      const [report] = await tx.query<{ id: string }>(
        `insert into public.reports
           (reporter_id, target_profile_id, content_type, content_id, reason)
         values ($1, $2, 'CONTENT_COMMENT', $3, 'HARASSMENT') returning id`,
        [stranger, bia, levels[5]],
      );

      await tx.become("authenticated", owner);
      await tx.query(`select public.delete_review($1)`, [post]);

      // The reported reply and all five levels above it stay, for the
      // console; nothing else under the post does.
      await asSuperuser(tx);
      const left = async () =>
        new Set(
          (
            await tx.query<{ id: string }>(
              `select id from public.content_comments
                where content_type = 'review' and content_id = $1`,
              [post],
            )
          ).map((row) => row.id),
        );
      assert.deepEqual(await left(), new Set(levels));

      // A reader cannot reach what stayed: its post is gone.
      await tx.become("anon");
      assert.deepEqual(
        await tx.query(
          `select id from public.content_comments where id = any($1::uuid[])`,
          [levels],
        ),
        [],
      );

      // The moderator still reads the reply and what it answers.
      await tx.become("authenticated", moderator);
      const [{ detail }] = await tx.query<{
        detail: {
          case: { target: { exists: boolean; parent: { id: string } } };
        };
      }>(`select public.moderation_case($1) as detail`, [
        `CONTENT_COMMENT:${levels[5]}`,
      ]);
      assert.equal(detail.case.target.exists, true);
      assert.equal(detail.case.target.parent.id, levels[4]);

      // Closing the report lets the whole thread go.
      await asSuperuser(tx);
      await tx.query(
        `update public.reports set status = 'DISMISSED' where id = $1`,
        [report.id],
      );
      assert.deepEqual(await left(), new Set());
    });
  },
);
