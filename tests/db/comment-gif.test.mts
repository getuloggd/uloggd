import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { isCommentGif } from "../../src/features/comments/comment-gif";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * One GIF per comment (db/migrations/0140_comments_depth_and_gif.sql).
 *
 * A comment on a post or on a wall may carry one GIF from KLIPY, stored as
 * the addresses KLIPY returned in `gif jsonb`. What has to hold, for every
 * writer and not only the routes: the GIF is KLIPY's, in the one shape the
 * routes check (isCommentGif) and the database repeats
 * (private.comment_gif_valid); a removed comment keeps none of it, however
 * it was removed; a GIF may stand alone, but a comment with neither words
 * nor a GIF may not; an edit keeps, replaces or removes it as asked, and
 * the build before 0140, which knows nothing of GIFs, still writes and
 * edits comments without losing one. The console's account view carries it
 * since db/migrations/0141_moderation_account_gif.sql.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const GIF = {
  provider: "klipy",
  slug: "happy-cat_01",
  title: "Happy cat",
  width: 220,
  height: 124,
  mp4: "https://static.klipy.com/ii/4e7bea9f7a3371424e6c16ebc93252fe/a9/1b/happy.mp4",
  webp: "https://static1.klipy.com/ii/4e7bea9f7a3371424e6c16ebc93252fe/a9/1b/happy.webp",
  poster:
    "https://static2.klipy.com/ii/4e7bea9f7a3371424e6c16ebc93252fe/a9/1b/happy.jpg",
};
const OTHER = {
  ...GIF,
  slug: "dancing-dog",
  title: "Dancing dog",
  width: 498,
  height: 280,
};
const json = (value: unknown) => JSON.stringify(value);
const withoutPoster = Object.fromEntries(
  Object.entries(GIF).filter(([key]) => key !== "poster"),
);

/** GIFs both checks must refuse, one rule each. */
const REFUSED: Record<string, unknown> = {
  "a foreign host": { ...GIF, mp4: "https://media.tenor.com/x/happy.mp4" },
  "plain http": { ...GIF, webp: "http://static.klipy.com/x/happy.webp" },
  "an extra key": { ...GIF, id: 42 },
  "a missing key": withoutPoster,
  "an oversize side": { ...GIF, width: 4097 },
  "a 201-character title": { ...GIF, title: "a".repeat(201) },
};

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

async function people(tx: Tx) {
  return {
    author: await makeProfile(tx, { username: "gifauthor" }),
    owner: await makeProfile(tx, { username: "gifowner" }),
    stranger: await makeProfile(tx, { username: "gifstranger" }),
    moderator: await makeProfile(tx, {
      role: "MODERATOR",
      username: "gifmoderator",
    }),
  };
}

async function review(tx: Tx, owner: string) {
  const [row] = await tx.query<{ id: string }>(
    `insert into public.reviews (profile_id, igdb_id, game_slug, content, visibility)
     values ($1, 6631, 'gif-game', 'a review', 'PUBLIC') returning id`,
    [owner],
  );
  return row.id;
}

type Stored = { body: string; gif: unknown; deleted_at: string | null };

/** A comment's stored words, GIF and removal, read past every policy. */
async function stored(
  tx: Tx,
  table: "content_comments" | "profile_comments",
  id: string,
) {
  await asSuperuser(tx);
  const [row] = await tx.query<Stored>(
    `select body, gif, deleted_at from public.${table} where id = $1`,
    [id],
  );
  return row;
}

/** The new build's calls, by name, as the API routes make them. */
async function postComment(
  tx: Tx,
  post: string,
  body: string | null,
  gif: unknown,
  parent: string | null = null,
) {
  const [row] = await tx.query<{ id: string; body: string; gif: unknown }>(
    `select id, body, gif from public.create_content_comment(
       target_type => 'review', target_id => $1, comment_body => $2,
       parent_comment => $3, spoilers => false, gif => $4::jsonb)`,
    [post, body, parent, gif === null ? null : json(gif)],
  );
  return row;
}

async function wallComment(
  tx: Tx,
  wall: string,
  body: string | null,
  gif: unknown,
  parent: string | null = null,
) {
  const [row] = await tx.query<{ id: string; body: string; gif: unknown }>(
    `select id, body, gif from public.create_profile_comment(
       target_profile => $1, comment_body => $2, parent_comment => $3,
       spoilers => false, gif => $4::jsonb)`,
    [wall, body, parent, gif === null ? null : json(gif)],
  );
  return row;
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
  "the database accepts exactly the GIFs the routes accept",
  { skip },
  async () => {
    // Raw JSON, so the number forms JavaScript would rewrite reach both.
    const base = json(GIF);
    const at = (path: string) => `https://static.klipy.com/${path}`;
    const url = (path: string) => json({ ...GIF, mp4: at(path) });
    const emoji = "\u{1F600}";
    const cases: Record<string, string> = {
      valid: base,
      "an empty title": json({ ...GIF, title: "" }),
      "a title of 200 characters beyond U+FFFF": json({
        ...GIF,
        title: emoji.repeat(200),
      }),
      "a title of 201 such characters": json({
        ...GIF,
        title: emoji.repeat(201),
      }),
      "a slug of 100": json({ ...GIF, slug: "a".repeat(100) }),
      "a slug of 101": json({ ...GIF, slug: "a".repeat(101) }),
      "an empty slug": json({ ...GIF, slug: "" }),
      "a dot in the slug": json({ ...GIF, slug: "a.b" }),
      "an accent in the slug": json({ ...GIF, slug: "caf\u00e9" }),
      "a numeric slug": json({ ...GIF, slug: 42 }),
      "another provider": json({ ...GIF, provider: "tenor" }),
      "the provider in capitals": json({ ...GIF, provider: "KLIPY" }),
      "a side of 1": json({ ...GIF, width: 1 }),
      "a side of 4096": json({ ...GIF, height: 4096 }),
      "a side of 0": json({ ...GIF, width: 0 }),
      "a negative side": json({ ...GIF, width: -3 }),
      "a fractional side": json({ ...GIF, height: 1.5 }),
      "a side written 220.0": base.replace('"width":220', '"width":220.0'),
      "a side written 2.2e2": base.replace('"width":220', '"width":2.2e2'),
      "a side as a string": json({ ...GIF, width: "220" }),
      "a side as a boolean": json({ ...GIF, width: true }),
      "a null side": json({ ...GIF, height: null }),
      "a null title": json({ ...GIF, title: null }),
      static3: json({ ...GIF, mp4: "https://static3.klipy.com/x.mp4" }),
      "a lookalike host": json({
        ...GIF,
        mp4: "https://static.klipy.com.evil.example/x.mp4",
      }),
      "capitals in the host": json({
        ...GIF,
        mp4: "https://STATIC.klipy.com/x.mp4",
      }),
      "no path": json({ ...GIF, mp4: "https://static.klipy.com/" }),
      "a space": url("a b.mp4"),
      "a no-break space": url("a\u00a0b.mp4"),
      "a thin space": url("a\u2009b.mp4"),
      "a byte order mark": url("a\ufeffb.mp4"),
      "a line separator": url("a\u2028b.mp4"),
      // Not whitespace to JavaScript since Unicode 6.3.
      "a Mongolian vowel separator": url("a\u180eb.mp4"),
      "a double quote": url('a"b.mp4'),
      "a single quote": url("a'b.mp4"),
      "an angle bracket": url("a<b.mp4"),
      "a backslash": url("a\\b.mp4"),
      "an accent in the path": url("caf\u00e9.mp4"),
      "a path of 500": url("a".repeat(500)),
      "a path of 501": url("a".repeat(501)),
      // JavaScript counts a character beyond U+FFFF as two.
      "a path of 250 emoji": url(emoji.repeat(250)),
      "a path of 251 emoji": url(emoji.repeat(251)),
      "498 and an emoji": url(`${"a".repeat(498)}${emoji}`),
      "499 and an emoji": url(`${"a".repeat(499)}${emoji}`),
      "a numeric url": json({ ...GIF, poster: 1 }),
      "an extra key": json({ ...GIF, id: 42 }),
      "a missing key": json(withoutPoster),
      "an empty object": "{}",
      "an array": json([GIF]),
      "a string": json("happy-cat"),
      "a number": "1",
      "JSON null": "null",
    };
    await withRollback(async (tx) => {
      const verdicts: Record<string, boolean> = {};
      for (const [name, raw] of Object.entries(cases)) {
        const [row] = await tx.query<{ valid: boolean }>(
          "select private.comment_gif_valid($1::jsonb) as valid",
          [raw],
        );
        assert.equal(
          row.valid,
          isCommentGif(JSON.parse(raw)),
          `the database and the routes disagree about ${name}`,
        );
        verdicts[name] = row.valid;
      }
      // Agreement alone could be agreement to refuse everything.
      for (const name of [
        "valid",
        "an empty title",
        "a title of 200 characters beyond U+FFFF",
        "a side written 220.0",
        "a path of 500",
        "a path of 250 emoji",
        "498 and an emoji",
        "a Mongolian vowel separator",
      ])
        assert.equal(verdicts[name], true, name);
      for (const name of [
        "a path of 501",
        "a path of 251 emoji",
        "499 and an emoji",
        "a no-break space",
        "a lookalike host",
      ])
        assert.equal(verdicts[name], false, name);
    });
  },
);

test(
  "a comment carries one GIF on a post and on a wall, and only KLIPY's",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);
      const onPost = await postComment(tx, post, "look at this", GIF);
      assert.deepEqual(onPost.gif, GIF);
      assert.equal(onPost.body, "look at this");
      const reply = await postComment(tx, post, "and this", OTHER, onPost.id);
      assert.deepEqual(reply.gif, OTHER);
      const onWall = await wallComment(tx, owner, "hello", GIF);
      assert.deepEqual(onWall.gif, GIF);

      // The functions answer a GIF that breaks a rule with a readable 22023.
      for (const [name, gif] of Object.entries(REFUSED)) {
        const refused = { code: "22023", message: "invalid gif" };
        assert.deepEqual(
          await refusal(
            tx,
            `select public.create_content_comment(
               target_type => 'review', target_id => $1,
               comment_body => 'x', gif => $2::jsonb)`,
            [post, json(gif)],
          ),
          refused,
          `a post's comment with ${name}`,
        );
        assert.deepEqual(
          await refusal(
            tx,
            `select public.create_profile_comment(
               target_profile => $1, comment_body => 'x', gif => $2::jsonb)`,
            [owner, json(gif)],
          ),
          refused,
          `a wall's comment with ${name}`,
        );
        assert.deepEqual(
          await refusal(
            tx,
            `select public.update_content_comment(
               target_comment => $1, comment_body => 'x', gif => $2::jsonb)`,
            [onPost.id, json(gif)],
          ),
          refused,
          `an edit on a post with ${name}`,
        );
        assert.deepEqual(
          await refusal(
            tx,
            `select public.update_profile_comment(
               target_comment => $1, comment_body => 'x', gif => $2::jsonb)`,
            [onWall.id, json(gif)],
          ),
          refused,
          `an edit on a wall with ${name}`,
        );
      }
      assert.deepEqual(
        (await stored(tx, "content_comments", onPost.id)).gif,
        GIF,
      );
      assert.deepEqual(
        (await stored(tx, "profile_comments", onWall.id)).gif,
        GIF,
      );

      // Any other writer meets the tables' own check.
      for (const gif of Object.values(REFUSED)) {
        assert.equal(
          await tx.attempt(
            `update public.content_comments set gif = $2::jsonb where id = $1`,
            [onPost.id, json(gif)],
          ),
          "23514",
        );
        assert.equal(
          await tx.attempt(
            `insert into public.profile_comments (profile_id, author_id, body, gif)
             values ($1, $2, 'forged', $3::jsonb)`,
            [owner, author, json(gif)],
          ),
          "23514",
        );
      }
      // JSON null is not a GIF to a writer that skips the functions either.
      assert.equal(
        await tx.attempt(
          `update public.profile_comments set gif = 'null'::jsonb where id = $1`,
          [onWall.id],
        ),
        "23514",
      );

      // And nobody writes the column outside the functions.
      for (const who of [author, owner]) {
        await tx.become("authenticated", who);
        assert.equal(
          await tx.attempt(
            `update public.content_comments set gif = $2::jsonb where id = $1`,
            [onPost.id, json(OTHER)],
          ),
          "42501",
        );
        assert.equal(
          await tx.attempt(
            `update public.profile_comments set gif = $2::jsonb where id = $1`,
            [onWall.id, json(OTHER)],
          ),
          "42501",
        );
      }
      await tx.become("anon");
      assert.equal(
        await tx.attempt(
          `select public.create_content_comment(
             target_type => 'review', target_id => $1, comment_body => '',
             gif => $2::jsonb)`,
          [post, json(GIF)],
        ),
        "42501",
      );
    });
  },
);

test(
  "a GIF alone is a comment, and words alone still are; neither is not",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);

      const alone = await postComment(tx, post, "", GIF);
      assert.equal(alone.body, "");
      assert.deepEqual(alone.gif, GIF);
      // Blank words count as none, and words beside a GIF are cleaned as
      // ever.
      const blank = await postComment(tx, post, " \n\t\r\n ", GIF);
      assert.equal(blank.body, "");
      const spaced = await postComment(tx, post, "  hi there \n", GIF);
      assert.equal(spaced.body, "hi there");
      const onWall = await wallComment(tx, owner, null, GIF);
      assert.equal(onWall.body, "");
      assert.deepEqual(onWall.gif, GIF);

      const invalid = { code: "22023", message: "invalid comment" };
      for (const [body, gif] of [
        ["", null],
        ["   ", null],
        [null, null],
        ["", "null"],
      ] as const) {
        assert.deepEqual(
          await refusal(
            tx,
            `select public.create_content_comment(
               target_type => 'review', target_id => $1, comment_body => $2,
               gif => $3::jsonb)`,
            [post, body, gif],
          ),
          invalid,
        );
        assert.deepEqual(
          await refusal(
            tx,
            `select public.create_profile_comment(
               target_profile => $1, comment_body => $2, gif => $3::jsonb)`,
            [owner, body, gif],
          ),
          invalid,
        );
      }

      // The body check says the same to any other writer: empty words need
      // a GIF, and blank words are not empty ones.
      await asSuperuser(tx);
      const insert = (body: string, gif: unknown) =>
        tx.attempt(
          `insert into public.content_comments (content_type, content_id, author_id, body, gif)
           values ('review', $1, $2, $3, $4::jsonb)`,
          [post, author, body, gif === null ? null : json(gif)],
        );
      assert.equal(await insert("", null), "23514");
      assert.equal(await insert("  ", GIF), "23514");
      assert.equal(await insert("", GIF), null);

      // A reply that is a GIF alone has nothing to quote: its notification
      // has no title, so its sentence stands alone. Words beside a GIF are
      // quoted as before.
      const titles = async (recipient: string, comment: string) => {
        await tx.become("authenticated", recipient);
        return (
          await tx.query<{ target_title: string | null }>(
            `select target_title from public.notifications
              where target_id = $1 and recipient_id = $2`,
            [comment, recipient],
          )
        ).map((row) => row.target_title);
      };
      assert.deepEqual(await titles(owner, alone.id), [null]);
      assert.deepEqual(await titles(owner, spaced.id), ["hi there"]);
      assert.deepEqual(await titles(owner, onWall.id), [null]);

      // So has a like's, which goes to the author: no title rather than ''.
      await tx.become("authenticated", owner);
      for (const [kind, id] of [
        ["content_comment", alone.id],
        ["content_comment", spaced.id],
        ["profile_comment", onWall.id],
      ])
        await tx.query(`select public.toggle_content_like($1, $2)`, [kind, id]);
      assert.deepEqual(await titles(author, alone.id), [null]);
      assert.deepEqual(await titles(author, spaced.id), ["hi there"]);
      assert.deepEqual(await titles(author, onWall.id), [null]);
    });
  },
);

test(
  "an edit keeps, replaces or removes the GIF as asked, and never leaves a comment empty",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner, stranger, moderator } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);

      for (const kind of ["post", "wall"] as const) {
        const table = kind === "post" ? "content_comments" : "profile_comments";
        const fn =
          kind === "post"
            ? "public.update_content_comment"
            : "public.update_profile_comment";
        const create = (body: string, gif: unknown) =>
          kind === "post"
            ? postComment(tx, post, body, gif)
            : wallComment(tx, owner, body, gif);
        const edit = async (id: string, args: string, values: unknown[]) => {
          await tx.become("authenticated", author);
          await tx.query(
            `select ${fn}(target_comment => $1, comment_body => $2${args})`,
            [id, ...values],
          );
          return stored(tx, table, id);
        };

        await tx.become("authenticated", author);
        const worded = await create("words and a GIF", GIF);
        // Not saying keeps it, as the build before 0140 never says.
        assert.deepEqual(await edit(worded.id, "", ["new words"]), {
          body: "new words",
          gif: GIF,
          deleted_at: null,
        });
        // A GIF replaces it.
        assert.deepEqual(
          (
            await edit(worded.id, ", gif => $3::jsonb", [
              "new words",
              json(OTHER),
            ])
          ).gif,
          OTHER,
        );
        // Taking it off leaves the words.
        assert.deepEqual(
          await edit(worded.id, ", keep_gif => false", ["only words"]),
          { body: "only words", gif: null, deleted_at: null },
        );
        // And one can be added to words alone, or the words dropped for it.
        assert.deepEqual(
          await edit(worded.id, ", gif => $3::jsonb", ["", json(GIF)]),
          { body: "", gif: GIF, deleted_at: null },
        );

        // A GIF alone keeps it on an edit that sends no words.
        assert.deepEqual(await edit(worded.id, "", [""]), {
          body: "",
          gif: GIF,
          deleted_at: null,
        });
        // Taking it off a comment with no words would leave nothing.
        await tx.become("authenticated", author);
        for (const args of [
          ", keep_gif => false",
          ", gif => 'null'::jsonb, keep_gif => false",
        ])
          assert.deepEqual(
            await refusal(
              tx,
              `select ${fn}(target_comment => $1, comment_body => '  '${args})`,
              [worded.id],
            ),
            { code: "22023", message: "invalid comment" },
          );
        assert.deepEqual((await stored(tx, table, worded.id)).gif, GIF);
        // Unless words take its place.
        assert.deepEqual(
          await edit(worded.id, ", keep_gif => false", ["words again"]),
          { body: "words again", gif: null, deleted_at: null },
        );

        // Nobody else edits it, GIF or not, and the answer is the one
        // each function gave before.
        const notYours = kind === "post" ? "42501" : "P0002";
        for (const who of [owner, stranger, moderator]) {
          await tx.become("authenticated", who);
          assert.equal(
            await tx.attempt(
              `select ${fn}(target_comment => $1, comment_body => 'mine now', gif => $2::jsonb)`,
              [worded.id, json(OTHER)],
            ),
            notYours,
          );
          assert.equal(
            await tx.attempt(
              `select ${fn}(target_comment => $1, comment_body => 'mine now', keep_gif => false)`,
              [worded.id],
            ),
            notYours,
          );
        }
        assert.deepEqual(await stored(tx, table, worded.id), {
          body: "words again",
          gif: null,
          deleted_at: null,
        });
      }
    });
  },
);

test(
  "a removed comment keeps no GIF, whoever removed it",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner, moderator } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);
      const onPost = {
        byAuthor: (await postComment(tx, post, "", GIF)).id,
        byOwner: (await postComment(tx, post, "with words", GIF)).id,
        byStaff: (await postComment(tx, post, "", GIF)).id,
        raw: (await postComment(tx, post, "raw", GIF)).id,
      };
      const onWall = {
        byAuthor: (await wallComment(tx, owner, "", GIF)).id,
        byOwner: (await wallComment(tx, owner, "with words", GIF)).id,
        byStaff: (await wallComment(tx, owner, "", GIF)).id,
      };

      // The calls the routes and the console make, before 0140 and after.
      await tx.become("authenticated", author);
      await tx.query(
        `select public.delete_content_comment(target_comment => $1)`,
        [onPost.byAuthor],
      );
      await tx.query(
        `select public.delete_profile_comment(target_comment => $1)`,
        [onWall.byAuthor],
      );
      await tx.become("authenticated", owner);
      await tx.query(`select public.delete_content_comment($1)`, [
        onPost.byOwner,
      ]);
      await tx.query(`select public.delete_profile_comment($1)`, [
        onWall.byOwner,
      ]);
      await tx.become("authenticated", moderator);
      await tx.query(`select public.moderate_content_comment($1, 'Spam')`, [
        onPost.byStaff,
      ]);
      await tx.query(`select public.moderate_profile_comment($1, 'Spam')`, [
        onWall.byStaff,
      ]);

      for (const id of [onPost.byAuthor, onPost.byOwner, onPost.byStaff]) {
        const row = await stored(tx, "content_comments", id);
        assert.equal(row.gif, null);
        assert.equal(row.body, "");
        assert.notEqual(row.deleted_at, null);
      }
      for (const id of Object.values(onWall)) {
        const row = await stored(tx, "profile_comments", id);
        assert.equal(row.gif, null);
        assert.equal(row.body, "");
        assert.notEqual(row.deleted_at, null);
      }

      // A writer that knows nothing of GIFs empties it too, and a GIF
      // written onto a removed comment does not stay.
      await asSuperuser(tx);
      await tx.query(
        `update public.content_comments set body = '', deleted_at = now() where id = $1`,
        [onPost.raw],
      );
      assert.equal(
        (await stored(tx, "content_comments", onPost.raw)).gif,
        null,
      );
      await tx.query(
        `update public.content_comments set gif = $2::jsonb where id = $1`,
        [onPost.raw, json(GIF)],
      );
      assert.equal(
        (await stored(tx, "content_comments", onPost.raw)).gif,
        null,
      );
      // Nor can a removed comment be written with one.
      assert.equal(
        await tx.attempt(
          `insert into public.profile_comments (profile_id, author_id, body, deleted_at, gif)
           values ($1, $2, '', now(), $3::jsonb)`,
          [owner, author, json(GIF)],
        ),
        "23514",
      );
    });
  },
);

test(
  "deleting an account takes its comments' GIFs with them",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner, stranger } = await people(tx);
      const theirs = await review(tx, owner);
      const own = await review(tx, author);
      await tx.become("authenticated", author);
      const onTheirPost = (await postComment(tx, theirs, "", GIF)).id;
      const onTheirWall = (await wallComment(tx, owner, "", GIF)).id;
      await tx.become("authenticated", stranger);
      const onOwnPost = (await postComment(tx, own, "", OTHER)).id;
      const onOwnWall = (await wallComment(tx, author, "", OTHER)).id;
      const reported = (await postComment(tx, own, "reported", OTHER)).id;
      await tx.become("authenticated", owner);
      await tx.query(
        `insert into public.reports
           (reporter_id, target_profile_id, content_type, content_id, reason)
         values ($1, $2, 'CONTENT_COMMENT', $3, 'HARASSMENT')`,
        [owner, stranger, reported],
      );

      // As the deletion route does: the backend role, as that account.
      await tx.query("reset role");
      await tx.query("set local role uloggd_backend");
      await tx.query(
        `select set_config('uloggd.profile_id', $1, true),
                set_config('uloggd.mfa_verified', 'true', true)`,
        [author],
      );
      await tx.query(`delete from uloggd_auth."user" where id = $1`, [author]);

      await asSuperuser(tx);
      const left = await tx.query<{ id: string; gif: unknown }>(
        `select id, gif from public.content_comments where id = any($1::uuid[])
         union all
         select id, gif from public.profile_comments where id = any($1::uuid[])`,
        [[onTheirPost, onTheirWall, onOwnPost, onOwnWall, reported]],
      );
      // Its own comments, and every comment on its posts and its wall, go.
      // A comment an open report is about stays for the console, as its
      // words do, until the report closes (comment-cleanup.test.mts).
      assert.deepEqual(left, [{ id: reported, gif: OTHER }]);
    });
  },
);

type Target = {
  gif: unknown;
  parent?: { id: string; gif: unknown } | null;
};

test(
  "readers get the GIF where they read the thread, and a tombstone never has one",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner, stranger, moderator } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);
      const live = (await postComment(tx, post, "", GIF)).id;
      const gone = (await postComment(tx, post, "soon gone", OTHER)).id;
      const reply = (await postComment(tx, post, "a reply", null, live)).id;
      const wallLive = (await wallComment(tx, owner, "", GIF)).id;
      const wallGone = (await wallComment(tx, owner, "soon gone", OTHER)).id;
      const wallReply = (
        await wallComment(tx, owner, "a reply", null, wallLive)
      ).id;
      await tx.query(`select public.delete_content_comment($1)`, [gone]);
      await tx.query(`select public.delete_profile_comment($1)`, [wallGone]);

      for (const reader of [null, stranger]) {
        if (reader) await tx.become("authenticated", reader);
        else await tx.become("anon");

        // The post's thread, through its reader.
        const thread = await tx.query<{
          id: string;
          body: string;
          gif: unknown;
        }>(
          `select id, body, gif from public.get_content_comments(
             target_type => 'review', target_id => $1)`,
          [post],
        );
        const byId = new Map(thread.map((row) => [row.id, row]));
        assert.deepEqual(byId.get(live)?.gif, GIF);
        assert.equal(byId.get(gone)?.gif, null);
        assert.equal(byId.get(gone)?.body, "");
        assert.equal(byId.get(reply)?.gif, null);

        // The wall's threads, serialised whole as the profile route does.
        const wall = await tx.query<{ row: Record<string, unknown> }>(
          `select to_jsonb(threads) as row
             from public.get_profile_comment_threads(
               target_profile => $1, root_limit => 30) threads`,
          [owner],
        );
        const rows = new Map(wall.map(({ row }) => [row.id as string, row]));
        assert.deepEqual(rows.get(wallLive)?.gif, GIF);
        assert.ok(rows.get(wallGone) && "gif" in rows.get(wallGone)!);
        assert.equal(rows.get(wallGone)?.gif, null);
        assert.equal(rows.get(wallReply)?.gif, null);

        // And the tables, which the list routes read directly.
        const [onPost] = await tx.query<{ gif: unknown }>(
          `select gif from public.content_comments where id = $1`,
          [live],
        );
        assert.deepEqual(onPost.gif, GIF);
        const [onWall] = await tx.query<{ gif: unknown }>(
          `select gif from public.profile_comments where id = $1`,
          [wallLive],
        );
        assert.deepEqual(onWall.gif, GIF);
      }

      // The author's export carries it.
      await tx.become("authenticated", author);
      const [{ data }] = await tx.query<{
        data: {
          comments: { id: string; gif: unknown }[];
          profile_comments: { id: string; gif: unknown }[];
        };
      }>(`select public.export_account_data() as data`);
      assert.deepEqual(data.comments.find((row) => row.id === live)?.gif, GIF);
      assert.deepEqual(
        data.profile_comments.find((row) => row.id === wallLive)?.gif,
        GIF,
      );

      // Somebody reports the GIF and a reply to one.
      await tx.become("authenticated", stranger);
      for (const [kind, id] of [
        ["CONTENT_COMMENT", live],
        ["CONTENT_COMMENT", reply],
        ["PROFILE_COMMENT", wallLive],
        ["PROFILE_COMMENT", wallReply],
      ])
        await tx.query(
          `insert into public.reports
             (reporter_id, target_profile_id, content_type, content_id, reason)
           values ($1, $2, $3, $4, 'HARASSMENT')`,
          [stranger, author, kind, id],
        );

      // The console's queue and case read the GIF that was reported, and
      // the GIF a reported reply answers.
      await tx.become("authenticated", moderator);
      const seen = async (key: string) => {
        const [listed] = await tx.query<{ target: Target }>(
          `select target from public.moderation_cases(case_keys => array[$1::text])`,
          [key],
        );
        const [{ detail }] = await tx.query<{
          detail: { case: { target: Target } };
        }>(`select public.moderation_case($1) as detail`, [key]);
        assert.ok(listed, `${key} is not in the queue`);
        return { listed: listed.target, detail: detail.case.target };
      };
      for (const [kind, id, parent] of [
        ["CONTENT_COMMENT", live, reply],
        ["PROFILE_COMMENT", wallLive, wallReply],
      ]) {
        const reported = await seen(`${kind}:${id}`);
        assert.deepEqual(reported.listed.gif, GIF);
        assert.deepEqual(reported.detail.gif, GIF);
        const answered = await seen(`${kind}:${parent}`);
        assert.equal(answered.detail.gif, null);
        assert.equal(answered.detail.parent?.id, id);
        assert.deepEqual(answered.detail.parent?.gif, GIF);
      }

      // Nobody but staff reads the console's view.
      await tx.become("authenticated", author);
      const [{ detail }] = await tx.query<{ detail: unknown }>(
        `select public.moderation_case($1) as detail`,
        [`CONTENT_COMMENT:${live}`],
      );
      assert.equal(detail, null);
    });
  },
);

type Written = {
  kind: string;
  id: string;
  body: string;
  removed: boolean;
  gif?: unknown;
};

test(
  "the console's account view shows a comment's GIF, and only staff read it",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner, stranger, moderator } = await people(tx);
      const post = await review(tx, owner);
      const ownReview = await review(tx, author);
      await tx.become("authenticated", author);
      const ids = {
        gifAlone: (await postComment(tx, post, "", GIF)).id,
        gifAndWords: (await postComment(tx, post, "words and a GIF", OTHER)).id,
        words: (await postComment(tx, post, "only words", null)).id,
        wallGifAlone: (await wallComment(tx, owner, "", OTHER)).id,
        wallGifAndWords: (await wallComment(tx, owner, "on the wall", GIF)).id,
        removedByAuthor: (await postComment(tx, post, "soon gone", GIF)).id,
        removedByStaff: (await wallComment(tx, owner, "", OTHER)).id,
      };
      await tx.query(`select public.delete_content_comment($1)`, [
        ids.removedByAuthor,
      ]);
      await tx.become("authenticated", moderator);
      await tx.query(`select public.moderate_profile_comment($1, 'Spam')`, [
        ids.removedByStaff,
      ]);

      // As the console reads it (moderation-actions.ts): each row whole,
      // through to_jsonb.
      const read = async () =>
        new Map(
          (
            await tx.query<{ value: Written }>(
              `select to_jsonb(row) as value
                 from public.moderation_account_content(target_profile => $1) row`,
              [author],
            )
          ).map(({ value }) => [value.id, value]),
        );
      const rows = await read();
      assert.equal(rows.size, 8);
      const expected: [string, string, string, boolean, unknown][] = [
        [ids.gifAlone, "CONTENT_COMMENT", "", false, GIF],
        [ids.gifAndWords, "CONTENT_COMMENT", "words and a GIF", false, OTHER],
        [ids.words, "CONTENT_COMMENT", "only words", false, null],
        [ids.wallGifAlone, "PROFILE_COMMENT", "", false, OTHER],
        [ids.wallGifAndWords, "PROFILE_COMMENT", "on the wall", false, GIF],
        [ids.removedByAuthor, "CONTENT_COMMENT", "", true, null],
        [ids.removedByStaff, "PROFILE_COMMENT", "", true, null],
        [ownReview, "REVIEW", "a review", false, null],
      ];
      for (const [id, kind, body, removed, gif] of expected) {
        const row = rows.get(id);
        assert.ok(row, `${kind} ${body || "(no words)"} is missing`);
        assert.deepEqual(
          { kind: row.kind, body: row.body, removed: row.removed },
          { kind, body, removed },
        );
        // Every row names the key, null where there is no GIF.
        assert.ok("gif" in row, `${kind} has no gif key`);
        assert.deepEqual(row.gif, gif);
      }
      // The keys the build before 0141 reads are all still there; the GIF
      // is the one it never asks for.
      assert.deepEqual(Object.keys(rows.get(ids.gifAlone)!).sort(), [
        "body",
        "context",
        "created_at",
        "gif",
        "id",
        "kind",
        "removed",
      ]);
      // And the older tests' reads, by position and by column name.
      assert.equal(
        (
          await tx.query(
            `select kind, id, body, context, removed
               from public.moderation_account_content($1, 50)`,
            [author],
          )
        ).length,
        8,
      );

      // Anybody else, the author included, gets an empty answer; an
      // anonymous caller is refused outright, as before: the function was
      // created again and still grants nothing to PUBLIC.
      for (const who of [author, stranger]) {
        await tx.become("authenticated", who);
        assert.equal((await read()).size, 0);
      }
      await tx.become("anon");
      assert.equal(
        await tx.attempt(
          `select 1 from public.moderation_account_content($1)`,
          [author],
        ),
        "42501",
      );

      // The same privileges and definer settings as 0128's definition.
      await asSuperuser(tx);
      const [settings] = await tx.query<Record<string, unknown>>(
        `select p.prosecdef as definer, p.provolatile as volatility,
                p.proconfig as config,
                has_function_privilege('uloggd_anon', p.oid, 'execute') as anon,
                has_function_privilege('uloggd_authenticated', p.oid, 'execute')
                  as authenticated,
                has_function_privilege('uloggd_backend', p.oid, 'execute')
                  as backend,
                exists (select 1
                          from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
                         where acl.grantee = 0) as public
           from pg_proc p
          where p.oid = 'public.moderation_account_content(uuid, integer)'::regprocedure`,
      );
      assert.deepEqual(settings, {
        definer: true,
        volatility: "s",
        config: ['search_path=""'],
        anon: false,
        authenticated: true,
        backend: true,
        public: false,
      });
    });
  },
);

test(
  "the build before 0140 still posts, edits and reads comments as it did",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { author, owner } = await people(tx);
      const post = await review(tx, owner);
      await tx.become("authenticated", author);

      // c3c2e2e5's POST /api/v1/comments, word for word.
      const [onPost] = await tx.query<{ id: string; body: string }>(
        `select id, public_id, parent_id, author_id, body, created_at,
                contains_spoilers, author_spoilers, staff_spoilers
           from public.create_content_comment(
             target_type => $1, target_id => $2, comment_body => $3,
             parent_comment => $4, spoilers => $5::boolean)`,
        ["review", post, "from the old build", null, false],
      );
      assert.equal(onPost.body, "from the old build");
      const [onWall] = await tx.query<{ id: string }>(
        `select id, public_id, parent_id, author_id, body, created_at,
                contains_spoilers, author_spoilers, staff_spoilers
           from public.create_profile_comment(
             target_profile => $1, comment_body => $2,
             parent_comment => $3, spoilers => $4::boolean)`,
        [owner, "from the old build", null, false],
      );
      // And positionally, as the older tests and fixtures call them.
      await tx.query(
        `select public.create_content_comment('review', $1, 'positional', null)`,
        [post],
      );
      await tx.query(
        `select public.create_profile_comment($1, 'positional', null)`,
        [owner],
      );
      // An empty body is refused as it always was.
      assert.equal(
        await tx.attempt(
          `select public.create_content_comment('review', $1, '', null)`,
          [post],
        ),
        "22023",
      );

      // The new build gives them a GIF; the old build's PATCH keeps it.
      const withGif = (await postComment(tx, post, "", GIF)).id;
      const wallGif = (await wallComment(tx, owner, "words", GIF)).id;
      for (const [fn, id, table] of [
        ["update_content_comment", withGif, "content_comments"],
        ["update_profile_comment", wallGif, "profile_comments"],
      ] as const) {
        await tx.become("authenticated", author);
        await tx.query(
          `select id, public_id, parent_id, author_id, body, updated_at,
                  contains_spoilers, author_spoilers, staff_spoilers
             from public.${fn}(
               target_comment => $1, comment_body => $2, spoilers => $3::boolean)`,
          [id, "edited on the old build", null],
        );
        assert.deepEqual(await stored(tx, table, id), {
          body: "edited on the old build",
          gif: GIF,
          deleted_at: null,
        });
      }
      await tx.become("authenticated", author);
      await tx.query(
        `select public.update_content_comment($1, 'positional edit')`,
        [onPost.id],
      );
      await tx.query(
        `select public.update_profile_comment($1, 'positional edit')`,
        [onWall.id],
      );

      // c3c2e2e5's GET /api/v1/comments reads the columns it names.
      await tx.become("anon");
      const rows = await tx.query<{ id: string; body: string }>(
        `select id, public_id, parent_id, author_id,
           case when deleted_at is null then body else '' end as body,
           deleted_at, created_at,
           updated_at, like_count, liked_by_viewer,
           username, display_name, avatar_url, verified,
           contains_spoilers, removed_by_staff, author_spoilers, staff_spoilers
           from public.get_content_comments(target_type => $1, target_id => $2)`,
        ["review", post],
      );
      assert.equal(rows.length, 3);
      assert.equal(
        rows.find((row) => row.id === withGif)?.body,
        "edited on the old build",
      );
    });
  },
);
