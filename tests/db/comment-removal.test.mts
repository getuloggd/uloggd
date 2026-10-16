import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Who removed a comment.
 *
 * A removed comment stays in its thread as an empty tombstone so its replies
 * keep their place, and nothing said whether its author took it back or a
 * moderator took it down. `removed_by_staff` says so: set by the staff
 * removals only, never by the author's delete or the owner of the post or
 * wall clearing their own space, and written by nobody else.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

async function people(tx: Tx) {
  return {
    author: await makeProfile(tx, { username: "removalauthor" }),
    owner: await makeProfile(tx, { username: "removalowner" }),
    moderator: await makeProfile(tx, {
      role: "MODERATOR",
      username: "removalmoderator",
    }),
  };
}

test(
  "a comment on a post says whether staff removed it",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner, moderator } = await people(tx);
      const [review] = await tx.query<{ id: string }>(
        `insert into public.reviews (profile_id, igdb_id, game_slug, content, visibility)
         values ($1, 6601, 'removal-game', 'a review', 'PUBLIC') returning id`,
        [owner],
      );
      const comment = async (body: string) => {
        const [row] = await tx.query<{ id: string }>(
          `insert into public.content_comments (content_type, content_id, author_id, body)
           values ('review', $1, $2, $3) returning id`,
          [review.id, author, body],
        );
        return row.id;
      };
      const takenBack = await comment("I take it back");
      const cleared = await comment("the owner clears this");
      const removed = await comment("buy followers");
      const live = await comment("still here");

      await tx.become("authenticated", author);
      await tx.query(`select public.delete_content_comment($1)`, [takenBack]);
      await tx.become("authenticated", owner);
      await tx.query(`select public.delete_content_comment($1)`, [cleared]);
      await tx.become("authenticated", moderator);
      const [first] = await tx.query<{ moderate_content_comment: boolean }>(
        `select public.moderate_content_comment($1, 'Spam')`,
        [removed],
      );
      assert.equal(first.moderate_content_comment, true);
      // Removing what the author already deleted changes nothing, flag included.
      const [late] = await tx.query<{ moderate_content_comment: boolean }>(
        `select public.moderate_content_comment($1, 'Too late')`,
        [takenBack],
      );
      assert.equal(late.moderate_content_comment, false);

      // Readers get it where they read the thread.
      await tx.become("anon");
      const thread = await tx.query<{
        id: string;
        body: string;
        removed_by_staff: boolean;
      }>(
        `select id, body, removed_by_staff from public.get_content_comments('review', $1)`,
        [review.id],
      );
      const flag = new Map(thread.map((row) => [row.id, row.removed_by_staff]));
      assert.equal(
        flag.get(takenBack),
        false,
        "the author's delete read as staff",
      );
      assert.equal(
        flag.get(cleared),
        false,
        "the owner's delete read as staff",
      );
      assert.equal(flag.get(removed), true);
      assert.equal(flag.get(live), false);
      assert.equal(thread.find((row) => row.id === removed)?.body, "");

      // Nobody but those functions writes it.
      await tx.become("authenticated", author);
      assert.equal(
        await tx.attempt(
          `update public.content_comments set removed_by_staff = false where id = $1`,
          [removed],
        ),
        "42501",
      );
      // And only something removed can have been removed by staff.
      await asSuperuser(tx);
      assert.equal(
        await tx.attempt(
          `update public.content_comments set removed_by_staff = true where id = $1`,
          [live],
        ),
        "23514",
      );
    });
  },
);

test(
  "a comment on a profile says whether staff removed it",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner, moderator } = await people(tx);
      const comment = async (body: string) => {
        const [row] = await tx.query<{ id: string }>(
          `insert into public.profile_comments (profile_id, author_id, body)
           values ($1, $2, $3) returning id`,
          [owner, author, body],
        );
        return row.id;
      };
      const takenBack = await comment("I take it back");
      const cleared = await comment("the wall owner clears this");
      const removed = await comment("buy followers");

      await tx.become("authenticated", author);
      await tx.query(`select public.delete_profile_comment($1)`, [takenBack]);
      await tx.become("authenticated", owner);
      await tx.query(`select public.delete_profile_comment($1)`, [cleared]);
      await tx.become("authenticated", moderator);
      await tx.query(`select public.moderate_profile_comment($1, 'Spam')`, [
        removed,
      ]);

      // The comments route reads the table directly, as anyone may.
      await tx.become("anon");
      const wall = await tx.query<{ id: string; removed_by_staff: boolean }>(
        `select id, removed_by_staff from public.profile_comments where profile_id = $1`,
        [owner],
      );
      const flag = new Map(wall.map((row) => [row.id, row.removed_by_staff]));
      assert.equal(flag.get(takenBack), false);
      assert.equal(flag.get(cleared), false);
      assert.equal(flag.get(removed), true);

      // No policy ever let this update through, and since 0134 the table
      // no longer grants it either.
      await tx.become("authenticated", author);
      assert.equal(
        await tx.attempt(
          `update public.profile_comments set removed_by_staff = false where id = $1`,
          [removed],
        ),
        "42501",
      );
      await asSuperuser(tx);
      const [still] = await tx.query<{ removed_by_staff: boolean }>(
        `select removed_by_staff from public.profile_comments where id = $1`,
        [removed],
      );
      assert.equal(still.removed_by_staff, true, "the author cleared the flag");
    });
  },
);
