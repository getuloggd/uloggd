import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * A comment's spoiler marks (db/migrations/0134_comment_author_spoilers.sql).
 *
 * Until 0134 only staff could mark a comment as a spoiler. Its author now can
 * too, on posting and on editing, and the two marks are kept apart:
 * `author_spoilers` is the author's to set and clear, `staff_spoilers` is
 * staff's, and `contains_spoilers`, the one flag every reader reads, is
 * either. The property worth holding is that an author's edit can never lift
 * a cover staff put on, and staff unmarking never lifts the author's own.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

type Marks = {
  contains_spoilers: boolean;
  author_spoilers: boolean;
  staff_spoilers: boolean;
};

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

async function marks(
  tx: Tx,
  table: "content_comments" | "profile_comments",
  id: string,
) {
  const [row] = await tx.query<Marks>(
    `select contains_spoilers, author_spoilers, staff_spoilers
       from public.${table} where id = $1`,
    [id],
  );
  return row;
}

const NONE: Marks = {
  contains_spoilers: false,
  author_spoilers: false,
  staff_spoilers: false,
};
const AUTHOR: Marks = {
  contains_spoilers: true,
  author_spoilers: true,
  staff_spoilers: false,
};
const STAFF: Marks = {
  contains_spoilers: true,
  author_spoilers: false,
  staff_spoilers: true,
};
const BOTH: Marks = {
  contains_spoilers: true,
  author_spoilers: true,
  staff_spoilers: true,
};

async function people(tx: Tx) {
  return {
    author: await makeProfile(tx, { username: "spoilerauthor" }),
    owner: await makeProfile(tx, { username: "spoilerowner" }),
    stranger: await makeProfile(tx, { username: "spoilerstranger" }),
    moderator: await makeProfile(tx, {
      role: "MODERATOR",
      username: "spoilermoderator",
    }),
  };
}

async function review(tx: Tx, owner: string) {
  const [row] = await tx.query<{ id: string }>(
    `insert into public.reviews (profile_id, igdb_id, game_slug, content, visibility)
     values ($1, 6611, 'spoiler-game', 'a review', 'PUBLIC') returning id`,
    [owner],
  );
  return row.id;
}

test(
  "an author marks their own comment when posting and when editing, on both tables",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);

      // The new build's call, with the author's choice.
      const [marked] = await tx.query<{ id: string } & Marks>(
        `select id, contains_spoilers, author_spoilers, staff_spoilers
           from public.create_content_comment(
             target_type => 'review', target_id => $1,
             comment_body => 'the ending', parent_comment => null,
             spoilers => true)`,
        [post],
      );
      // What the function returns is the row as stored, flag included.
      assert.equal(marked.contains_spoilers, true);
      assert.deepEqual(await marks(tx, "content_comments", marked.id), AUTHOR);

      // The previous build's calls, named and positional, still resolve and
      // post an unmarked comment.
      const [named] = await tx.query<{ id: string }>(
        `select id from public.create_content_comment(
           target_type => 'review', target_id => $1,
           comment_body => 'nice', parent_comment => null)`,
        [post],
      );
      assert.deepEqual(await marks(tx, "content_comments", named.id), NONE);
      const [positional] = await tx.query<{ id: string }>(
        `select id from public.create_content_comment('review', $1, 'also nice', null)`,
        [post],
      );
      assert.deepEqual(
        await marks(tx, "content_comments", positional.id),
        NONE,
      );

      // Editing sets and clears it; an edit that does not say keeps it.
      await tx.query(
        `select public.update_content_comment(
           target_comment => $1, comment_body => 'nice, and the twist', spoilers => true)`,
        [named.id],
      );
      assert.deepEqual(await marks(tx, "content_comments", named.id), AUTHOR);
      await tx.query(
        `select public.update_content_comment(
           target_comment => $1, comment_body => 'nice, and the twist!')`,
        [named.id],
      );
      assert.deepEqual(
        await marks(tx, "content_comments", named.id),
        AUTHOR,
        "an edit from the previous build cleared the author's mark",
      );
      await tx.query(
        `select public.update_content_comment($1, 'nice', false)`,
        [named.id],
      );
      assert.deepEqual(await marks(tx, "content_comments", named.id), NONE);

      // The same on a profile's wall.
      const [onWall] = await tx.query<{ id: string }>(
        `select id from public.create_profile_comment(
           target_profile => $1, comment_body => 'you beat the last boss?',
           parent_comment => null, spoilers => true)`,
        [owner],
      );
      assert.deepEqual(await marks(tx, "profile_comments", onWall.id), AUTHOR);
      await tx.query(
        `select public.update_profile_comment(
           target_comment => $1, comment_body => 'you beat it?')`,
        [onWall.id],
      );
      assert.deepEqual(await marks(tx, "profile_comments", onWall.id), AUTHOR);
      await tx.query(
        `select public.update_profile_comment(
           target_comment => $1, comment_body => 'you beat it?', spoilers => false)`,
        [onWall.id],
      );
      assert.deepEqual(await marks(tx, "profile_comments", onWall.id), NONE);
      const [plain] = await tx.query<{ id: string }>(
        `select id from public.create_profile_comment($1, 'hello', null)`,
        [owner],
      );
      assert.deepEqual(await marks(tx, "profile_comments", plain.id), NONE);
    });
  },
);

test(
  "nobody marks a comment that is not theirs, and nobody writes the marks directly",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner, stranger, moderator } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);
      const [comment] = await tx.query<{ id: string }>(
        `select id from public.create_content_comment('review', $1, 'mine', null)`,
        [post],
      );
      const [onWall] = await tx.query<{ id: string }>(
        `select id from public.create_profile_comment($1, 'mine too', null)`,
        [owner],
      );

      // A stranger, the owner of the post or wall, and a moderator through
      // the author's functions: refused as before.
      for (const who of [stranger, owner, moderator]) {
        await tx.become("authenticated", who);
        assert.equal(
          await tx.attempt(
            `select public.update_content_comment($1, 'mine', true)`,
            [comment.id],
          ),
          "42501",
        );
        assert.equal(
          await tx.attempt(
            `select public.update_profile_comment($1, 'mine too', true)`,
            [onWall.id],
          ),
          "P0002",
        );
      }

      // Without an account there is nothing to call.
      await tx.become("anon");
      for (const call of [
        `select public.create_content_comment('review', $1, 'x', null, true)`,
        `select public.update_content_comment($1, 'x', true)`,
      ])
        assert.equal(
          await tx.attempt(call, [call.includes("create") ? post : comment.id]),
          "42501",
        );
      for (const write of [
        `update public.profile_comments set author_spoilers = true where id = $1`,
        `delete from public.profile_comments where id = $1`,
      ])
        assert.equal(await tx.attempt(write, [onWall.id]), "42501");

      // The author holds no write privilege on either table: staff's mark,
      // and their own outside the functions, are out of reach.
      await tx.become("authenticated", author);
      assert.equal(
        await tx.attempt(
          `update public.content_comments set author_spoilers = true, staff_spoilers = true where id = $1`,
          [comment.id],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt(
          `update public.profile_comments set staff_spoilers = true where id = $1`,
          [onWall.id],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt(
          `insert into public.profile_comments (profile_id, author_id, body, staff_spoilers)
           values ($1, $2, 'forged', true)`,
          [owner, author],
        ),
        "42501",
      );

      await asSuperuser(tx);
      assert.deepEqual(await marks(tx, "content_comments", comment.id), NONE);
      assert.deepEqual(await marks(tx, "profile_comments", onWall.id), NONE);

      // A suspended author cannot change the mark on the wall either.
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, reason, moderated_by)
         values ($1, 'spam', $2)`,
        [author, moderator],
      );
      await tx.become("authenticated", author);
      assert.equal(
        await tx.attempt(
          `select public.update_profile_comment($1, 'mine too', true)`,
          [onWall.id],
        ),
        "42501",
      );
      await asSuperuser(tx);
      assert.deepEqual(await marks(tx, "profile_comments", onWall.id), NONE);
    });
  },
);

test(
  "an author's edit never clears staff's mark, and staff mark and unmark only theirs",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner, stranger, moderator } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);
      const [plain] = await tx.query<{ id: string }>(
        `select id from public.create_content_comment('review', $1, 'it was him all along', null)`,
        [post],
      );
      const [own] = await tx.query<{ id: string }>(
        `select id from public.create_content_comment('review', $1, 'the twist', null, true)`,
        [post],
      );
      const [onWall] = await tx.query<{ id: string }>(
        `select id from public.create_profile_comment($1, 'the twist, on your wall', null)`,
        [owner],
      );

      // Only staff call moderate_spoiler.
      await tx.become("authenticated", stranger);
      assert.equal(
        await tx.attempt(
          `select public.moderate_spoiler('CONTENT_COMMENT', $1)`,
          [plain.id],
        ),
        "42501",
      );

      await tx.become("authenticated", moderator);
      const mark = async (kind: string, id: string, spoilers: boolean) =>
        (
          await tx.query<{ changed: boolean }>(
            `select public.moderate_spoiler(post_kind => $1, target_post => $2,
               spoilers => $3, reason => 'ending') as changed`,
            [kind, id, spoilers],
          )
        )[0].changed;
      assert.equal(await mark("CONTENT_COMMENT", plain.id, true), true);
      assert.equal(
        await mark("CONTENT_COMMENT", plain.id, true),
        false,
        "marking twice changed something",
      );
      assert.deepEqual(await marks(tx, "content_comments", plain.id), STAFF);

      // The author unticks the box: staff's cover stays.
      await tx.become("authenticated", author);
      await tx.query(
        `select public.update_content_comment($1, 'it was him all along', false)`,
        [plain.id],
      );
      assert.deepEqual(await marks(tx, "content_comments", plain.id), STAFF);
      await tx.query(
        `select public.update_content_comment($1, 'it was him all along', true)`,
        [plain.id],
      );
      assert.deepEqual(await marks(tx, "content_comments", plain.id), BOTH);

      // Staff unmarking leaves the author's own mark, and says it changed
      // staff's.
      await tx.become("authenticated", moderator);
      assert.equal(await mark("CONTENT_COMMENT", plain.id, false), true);
      assert.deepEqual(await marks(tx, "content_comments", plain.id), AUTHOR);
      assert.equal(await mark("CONTENT_COMMENT", plain.id, false), false);

      // Marking what its author already marked is a change: staff's mark
      // now holds whatever the author does next.
      assert.equal(await mark("CONTENT_COMMENT", own.id, true), true);
      await tx.become("authenticated", author);
      await tx.query(
        `select public.update_content_comment($1, 'the twist', false)`,
        [own.id],
      );
      assert.deepEqual(await marks(tx, "content_comments", own.id), STAFF);

      // The same on the wall.
      await tx.become("authenticated", moderator);
      assert.equal(await mark("PROFILE_COMMENT", onWall.id, true), true);
      await tx.become("authenticated", author);
      await tx.query(
        `select public.update_profile_comment($1, 'the twist, on your wall', false)`,
        [onWall.id],
      );
      assert.deepEqual(await marks(tx, "profile_comments", onWall.id), STAFF);
      await tx.become("authenticated", moderator);
      assert.equal(await mark("PROFILE_COMMENT", onWall.id, false), true);
      assert.deepEqual(await marks(tx, "profile_comments", onWall.id), NONE);

      // The audit trail names staff's changes only.
      await asSuperuser(tx);
      const lines = await tx.query<{ action: string }>(
        `select action from public.moderation_actions
          where moderator_id = $1 order by created_at, action`,
        [moderator],
      );
      assert.deepEqual(lines.map((line) => line.action).sort(), [
        "SPOILER_MARKED",
        "SPOILER_MARKED",
        "SPOILER_MARKED",
        "SPOILER_UNMARKED",
        "SPOILER_UNMARKED",
      ]);
    });
  },
);

test(
  "readers see one flag, set by either mark, where they read the thread",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner, moderator } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);
      const ids: Record<string, string> = {};
      for (const [name, spoilers] of [
        ["plain", false],
        ["byAuthor", true],
        ["byStaff", false],
      ] as const) {
        const [row] = await tx.query<{ id: string }>(
          `select id from public.create_content_comment('review', $1, $2, null, $3)`,
          [post, `comment ${name}`, spoilers],
        );
        ids[name] = row.id;
      }
      const [wallByAuthor] = await tx.query<{ id: string }>(
        `select id from public.create_profile_comment($1, 'on the wall', null, true)`,
        [owner],
      );
      await tx.become("authenticated", moderator);
      await tx.query(`select public.moderate_spoiler('CONTENT_COMMENT', $1)`, [
        ids.byStaff,
      ]);

      await tx.become("anon");
      const thread = await tx.query<{ id: string } & Marks>(
        `select id, contains_spoilers, author_spoilers, staff_spoilers
           from public.get_content_comments('review', $1)`,
        [post],
      );
      const byId = new Map(thread.map((row) => [row.id, row]));
      const read = (id: string) => {
        const row = byId.get(id);
        assert.ok(row, "anon does not see the comment");
        return {
          contains_spoilers: row.contains_spoilers,
          author_spoilers: row.author_spoilers,
          staff_spoilers: row.staff_spoilers,
        };
      };
      assert.deepEqual(read(ids.plain), NONE);
      assert.deepEqual(read(ids.byAuthor), AUTHOR);
      assert.deepEqual(read(ids.byStaff), STAFF);
      assert.deepEqual(
        await tx.query<Marks>(
          `select contains_spoilers, author_spoilers, staff_spoilers
             from public.profile_comments where id = $1`,
          [wallByAuthor.id],
        ),
        [AUTHOR],
      );
    });
  },
);

test(
  "a write that names only the combined flag moves staff's mark, as it meant before",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      // A restore of a dump taken before 0134, or a fixture written for it,
      // knows only `contains_spoilers`, which then meant staff's mark.
      const { author, owner } = await people(tx);
      const post = await review(tx, owner);
      const [legacy] = await tx.query<{ id: string }>(
        `insert into public.content_comments
           (content_type, content_id, author_id, body, contains_spoilers)
         values ('review', $1, $2, 'restored', true) returning id`,
        [post, author],
      );
      assert.deepEqual(await marks(tx, "content_comments", legacy.id), STAFF);
      const [mixed] = await tx.query<{ id: string }>(
        `insert into public.profile_comments
           (profile_id, author_id, body, author_spoilers, staff_spoilers)
         values ($1, $2, 'both', true, true) returning id`,
        [owner, author],
      );
      assert.deepEqual(await marks(tx, "profile_comments", mixed.id), BOTH);
      // Clearing the combined flag clears staff's mark; the author's stays.
      await tx.query(
        `update public.profile_comments set contains_spoilers = false where id = $1`,
        [mixed.id],
      );
      assert.deepEqual(await marks(tx, "profile_comments", mixed.id), AUTHOR);
      // A flag that disagrees with the marks it is written with loses.
      await tx.query(
        `update public.content_comments
            set contains_spoilers = true, staff_spoilers = false
          where id = $1`,
        [legacy.id],
      );
      assert.deepEqual(await marks(tx, "content_comments", legacy.id), NONE);
    });
  },
);

type Notice = { kind: string; target_title: string | null };

/** What `recipient` reads in their inbox about one comment. */
async function notices(tx: Tx, recipient: string, comment: string) {
  await tx.become("authenticated", recipient);
  return tx.query<Notice>(
    `select kind, target_title from public.notifications
      where target_id = $1 order by kind`,
    [comment],
  );
}

test(
  "a reply's notification never quotes what its author covered",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      // The inbox shows the title in bold and a push puts it on the lock
      // screen, with no cover asking first.
      const { author, owner, stranger } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);
      const reply = async (body: string, spoilers: boolean) =>
        (
          await tx.query<{ id: string }>(
            `select id from public.create_content_comment('review', $1, $2, null, $3)`,
            [post, body, spoilers],
          )
        )[0].id;
      const marked = await reply("his father was the villain all along", true);
      const inline = await reply(
        "great ending, ||his father was the villain|| and the credits",
        false,
      );
      const two = await reply("a ||b|| c ||d|| e", false);
      const lines = await reply("one ||two\nthree|| four", false);
      // Cut first, the span would end open and its start would show.
      const long = await reply(`${"a".repeat(76)}||the end||`, false);
      const plain = await reply("just a nice review", false);
      // Pipes inside code open no spoiler on the page (0139): the thread
      // covers "the boss dies" here, which 0134's pattern quoted. Code with
      // no pipes, or pipes with no code, is quoted as before.
      const codeAndSpoiler = await reply(
        "use `||` for a spoiler: ||the boss dies||",
        false,
      );
      const codeOnly = await reply("run `npm test` first", false);

      // A reply to a reply notifies the comment's author the same way.
      await tx.become("authenticated", stranger);
      const [answer] = await tx.query<{ id: string }>(
        `select id from public.create_content_comment(
           target_type => 'review', target_id => $1,
           comment_body => 'no, it was his brother', parent_comment => $2,
           spoilers => true)`,
        [post, plain],
      );

      // A wall's owner, and a wall reply's parent author.
      await tx.become("authenticated", author);
      const [wall] = await tx.query<{ id: string }>(
        `select id from public.create_profile_comment(
           target_profile => $1, comment_body => 'you saw who the villain was?',
           parent_comment => null, spoilers => true)`,
        [owner],
      );
      const [wallInline] = await tx.query<{ id: string }>(
        `select id from public.create_profile_comment($1, 'the ||last boss|| was easy', null)`,
        [owner],
      );
      // A wall reads code the same way: 0134's pattern quoted "the boss
      // falls" here, which the wall covers.
      const [wallCode] = await tx.query<{ id: string }>(
        `select id from public.create_profile_comment($1, $2, null)`,
        [owner, "on a wall `||` works too: ||the boss falls||"],
      );
      await tx.become("authenticated", stranger);
      const [wallAnswer] = await tx.query<{ id: string }>(
        `select id from public.create_profile_comment($1, 'it was ||his brother||', $2, true)`,
        [owner, wallInline.id],
      );

      const title = async (recipient: string, comment: string) => {
        const rows = await notices(tx, recipient, comment);
        assert.equal(rows.length, 1, "one notification about the comment");
        return rows[0].target_title;
      };
      assert.equal(await title(owner, marked), null);
      assert.equal(
        await title(owner, inline),
        "great ending, … and the credits",
      );
      assert.equal(await title(owner, two), "a … c … e");
      assert.equal(await title(owner, lines), "one … four");
      assert.equal(await title(owner, long), `${"a".repeat(76)}…`);
      assert.equal(await title(owner, plain), "just a nice review");
      assert.equal(await title(owner, codeAndSpoiler), null);
      assert.equal(await title(owner, codeOnly), "run `npm test` first");
      assert.equal(await title(author, answer.id), null);
      assert.equal(await title(owner, wall.id), null);
      assert.equal(await title(owner, wallInline.id), "the … was easy");
      assert.equal(await title(owner, wallCode.id), null);
      assert.equal(await title(author, wallAnswer.id), null);

      // The push reads the same title from the notification it delivers.
      await asSuperuser(tx);
      const [quoted] = await tx.query<{ n: string }>(
        `select count(*)::text as n from public.notifications
          where target_id = any($1::uuid[])
            and (target_title like '%villain%' or target_title like '%brother%'
              or target_title like '%boss%' or target_title like '%the end%')`,
        [
          [
            marked,
            inline,
            long,
            codeAndSpoiler,
            answer.id,
            wall.id,
            wallInline.id,
            wallCode.id,
            wallAnswer.id,
          ],
        ],
      );
      assert.equal(quoted.n, "0");
    });
  },
);

const TITLE_CODE = new URL(
  "../../db/migrations/0139_comment_title_code.sql",
  import.meta.url,
);

test(
  "0139 takes code-dependent spoilers out of the titles already written",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      // Replies 0134 titled, before 0139 withheld a title from a body with a
      // backtick and two pipes. The file is replayed whole, as the runner
      // applies it, inside this test's rolled-back transaction.
      const { author, owner } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);
      const reply = async (body: string) =>
        (
          await tx.query<{ id: string }>(
            `select id from public.create_content_comment('review', $1, $2, null)`,
            [post, body],
          )
        )[0].id;
      const onWall = async (body: string) =>
        (
          await tx.query<{ id: string }>(
            `select id from public.create_profile_comment($1, $2, null)`,
            [owner, body],
          )
        )[0].id;
      const codeBody = "use `||` for a spoiler: ||the boss dies||";
      const codeReply = await reply(codeBody);
      const codeWall = await onWall("on a wall `||` too: ||the boss falls||");
      const plain = await reply("just a nice review");
      const codeOnly = await reply("run `npm test` first");
      const pipesOnly = await onWall("the ||last boss|| was easy");

      // The owner liked the reply with code: that notification goes to its
      // author and keeps the words.
      await asSuperuser(tx);
      await tx.query(
        `insert into public.content_likes (profile_id, content_type, content_id)
         values ($1, 'content_comment', $2)`,
        [owner, codeReply],
      );
      // What 0134's pattern wrote: the pipes in the code taken for a span's
      // start and the spoiler's opening for its end.
      const titled = async (comment: string, title: string) =>
        tx.query(
          `update public.notifications set target_title = $2
            where target_id = $1 and recipient_id = $3`,
          [comment, title, owner],
        );
      await titled(codeReply, "use `…the boss dies||");
      await titled(codeWall, "on a wall `…the boss falls||");
      const liked = [{ kind: "post_comment_like", target_title: codeBody }];
      assert.deepEqual(await notices(tx, author, codeReply), liked);

      await asSuperuser(tx);
      await tx.query(await readFile(TITLE_CODE, "utf8"));

      assert.deepEqual(await notices(tx, owner, codeReply), [
        { kind: "post_comment", target_title: null },
      ]);
      assert.deepEqual(await notices(tx, owner, codeWall), [
        { kind: "profile_comment", target_title: null },
      ]);
      assert.deepEqual(await notices(tx, owner, plain), [
        { kind: "post_comment", target_title: "just a nice review" },
      ]);
      assert.deepEqual(await notices(tx, owner, codeOnly), [
        { kind: "post_comment", target_title: "run `npm test` first" },
      ]);
      assert.deepEqual(await notices(tx, owner, pipesOnly), [
        { kind: "profile_comment", target_title: "the … was easy" },
      ]);
      assert.deepEqual(await notices(tx, author, codeReply), liked);
    });
  },
);

test(
  "marking a comment later takes its words out of the notifications about it",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner, moderator } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);
      const [edited] = await tx.query<{ id: string }>(
        `select id from public.create_content_comment('review', $1, 'the twist is the narrator', null)`,
        [post],
      );
      const [flagged] = await tx.query<{ id: string }>(
        `select id from public.create_content_comment('review', $1, 'the narrator did it', null)`,
        [post],
      );
      const [wall] = await tx.query<{ id: string }>(
        `select id from public.create_profile_comment($1, 'the narrator, on your wall', null)`,
        [owner],
      );
      // The owner liked the first one: that notification goes to its author,
      // who wrote the words, and keeps them.
      await asSuperuser(tx);
      await tx.query(
        `insert into public.content_likes (profile_id, content_type, content_id)
         values ($1, 'content_comment', $2)`,
        [owner, edited.id],
      );
      assert.deepEqual(await notices(tx, owner, edited.id), [
        { kind: "post_comment", target_title: "the twist is the narrator" },
      ]);

      // The author's edit marks it.
      await tx.become("authenticated", author);
      await tx.query(
        `select public.update_content_comment($1, 'the twist is the narrator', true)`,
        [edited.id],
      );
      assert.deepEqual(await notices(tx, owner, edited.id), [
        { kind: "post_comment", target_title: null },
      ]);
      assert.deepEqual(await notices(tx, author, edited.id), [
        {
          kind: "post_comment_like",
          target_title: "the twist is the narrator",
        },
      ]);

      // Staff mark the others.
      await tx.become("authenticated", moderator);
      await tx.query(`select public.moderate_spoiler('CONTENT_COMMENT', $1)`, [
        flagged.id,
      ]);
      await tx.query(`select public.moderate_spoiler('PROFILE_COMMENT', $1)`, [
        wall.id,
      ]);
      assert.deepEqual(await notices(tx, owner, flagged.id), [
        { kind: "post_comment", target_title: null },
      ]);
      assert.deepEqual(await notices(tx, owner, wall.id), [
        { kind: "profile_comment", target_title: null },
      ]);
    });
  },
);

test(
  "a reported comment its author marked still lets staff put their own mark on",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner, stranger, moderator } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);
      const [onPost] = await tx.query<{ id: string }>(
        `select id from public.create_content_comment('review', $1, 'the ending', null, true)`,
        [post],
      );
      const [onWall] = await tx.query<{ id: string }>(
        `select id from public.create_profile_comment($1, 'the ending, here', null, true)`,
        [owner],
      );
      // Someone reports both as spoilers, as the report route files them.
      await tx.become("authenticated", stranger);
      for (const [kind, id] of [
        ["CONTENT_COMMENT", onPost.id],
        ["PROFILE_COMMENT", onWall.id],
      ])
        await tx.query(
          `insert into public.reports
             (reporter_id, target_profile_id, content_type, content_id, reason)
           values ($1, $2, $3, $4, 'SPOILER')`,
          [stranger, author, kind, id],
        );

      type Target = {
        contains_spoilers: boolean;
        staff_spoilers: boolean;
      };
      const seen = async (key: string) => {
        const [listed] = await tx.query<{ target: Target }>(
          `select target from public.moderation_cases(case_keys => array[$1::text])`,
          [key],
        );
        const [{ detail }] = await tx.query<{
          detail: { case: { target: Target } };
        }>(`select public.moderation_case($1) as detail`, [key]);
        assert.ok(listed, `${key} is not in the queue`);
        assert.deepEqual(
          {
            contains_spoilers: detail.case.target.contains_spoilers,
            staff_spoilers: detail.case.target.staff_spoilers,
          },
          {
            contains_spoilers: listed.target.contains_spoilers,
            staff_spoilers: listed.target.staff_spoilers,
          },
          "the queue and the case read the target alike",
        );
        return {
          contains_spoilers: listed.target.contains_spoilers,
          staff_spoilers: listed.target.staff_spoilers,
        };
      };

      await tx.become("authenticated", moderator);
      for (const [kind, id] of [
        ["CONTENT_COMMENT", onPost.id],
        ["PROFILE_COMMENT", onWall.id],
      ]) {
        const key = `${kind}:${id}`;
        // Covered by the author alone: staff's mark is still to give.
        assert.deepEqual(await seen(key), {
          contains_spoilers: true,
          staff_spoilers: false,
        });
        await tx.query(
          `select public.moderate_spoiler($1, $2, true, 'ending')`,
          [kind, id],
        );
        assert.deepEqual(await seen(key), {
          contains_spoilers: true,
          staff_spoilers: true,
        });
      }

      // The author unticks theirs; the comments stay covered.
      await tx.become("authenticated", author);
      await tx.query(
        `select public.update_content_comment($1, 'the ending', false)`,
        [onPost.id],
      );
      await tx.query(
        `select public.update_profile_comment($1, 'the ending, here', false)`,
        [onWall.id],
      );
      await asSuperuser(tx);
      assert.deepEqual(await marks(tx, "content_comments", onPost.id), STAFF);
      assert.deepEqual(await marks(tx, "profile_comments", onWall.id), STAFF);

      // Nobody but staff reads the console's view of a target: the case
      // answers nothing, and the queue has no rows.
      for (const who of [author, stranger]) {
        await tx.become("authenticated", who);
        const key = `CONTENT_COMMENT:${onPost.id}`;
        const [{ detail }] = await tx.query<{ detail: unknown }>(
          `select public.moderation_case($1) as detail`,
          [key],
        );
        assert.equal(detail, null);
        assert.deepEqual(
          await tx.query(
            `select target from public.moderation_cases(case_keys => array[$1::text])`,
            [key],
          ),
          [],
        );
      }
    });
  },
);
