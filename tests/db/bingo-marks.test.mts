import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Every reader marks their own bingo card (0142).
 *
 * A signed-in reader's marks are rows of `list_bingo_marks`, private to
 * them: nobody else, the card's owner included, reads them. They are written
 * through `set_bingo_marks`, which runs as the caller, so the card is found
 * through its own read policy and the marks through theirs; a card the
 * reader cannot read (private, followers only, blocked either way, a
 * suspended author) cannot be marked, by the function or directly. A mark is
 * on a game, so it follows the game across cells and goes with it.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

// A card of `count` games, made by its owner through the functions; the
// games sit in cells 0, 1, 2... in the order of `items`.
async function makeCard(
  tx: Tx,
  owner: string,
  { visibility = "PUBLIC", count = 4, first = 7700 } = {},
) {
  await tx.become("authenticated", owner);
  const [card] = await tx.query<{ id: string }>(
    `select id from public.create_game_list(
       list_name => 'Card', list_visibility => $1::public."Visibility", list_kind => 'BINGO')`,
    [visibility],
  );
  const items: string[] = [];
  for (let index = 0; index < count; index++) {
    const [item] = await tx.query<{ id: string }>(
      `select id from public.add_game_to_list(target_list => $1, game_id => $2, game_slug => 'g')`,
      [card.id, first + index],
    );
    items.push(item.id);
  }
  return { id: card.id, items };
}

const SET =
  "select public.set_bingo_marks(target_list => $1, item_ids => $2::uuid[]) as marked";

async function mark(tx: Tx, card: string, ids: string[] | null) {
  const [row] = await tx.query<{ marked: string[] }>(SET, [card, ids]);
  return row.marked;
}

const attempt = (tx: Tx, card: string, ids: string[] | null) =>
  tx.attempt(SET, [card, ids]);

async function seen(tx: Tx) {
  const rows = await tx.query<{ item_id: string }>(
    "select item_id from public.list_bingo_marks order by created_at, item_id",
  );
  return rows.map((row) => row.item_id);
}

const insertMark = (tx: Tx, profile: string, item: string) =>
  tx.attempt(
    "insert into public.list_bingo_marks (profile_id, item_id) values ($1, $2)",
    [profile, item],
  );

test(
  "a reader marks their own card, and nobody else sees the marks",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "bingoowner" });
      const reader = await makeProfile(tx, { username: "bingoreader" });
      const other = await makeProfile(tx, { username: "bingoother" });
      const card = await makeCard(tx, owner);
      const [i0, i1, i2, i3] = card.items;

      await tx.become("authenticated", reader);
      assert.deepEqual(
        await mark(tx, card.id, [i2, i0]),
        [i0, i2],
        "in cell order",
      );
      assert.deepEqual((await seen(tx)).sort(), [i0, i2].sort());

      await tx.become("authenticated", other);
      assert.deepEqual(await seen(tx), [], "another reader sees the marks");
      assert.deepEqual(
        await mark(tx, card.id, [i1]),
        [i1],
        "and has a card of their own",
      );
      await tx.become("authenticated", owner);
      assert.deepEqual(await seen(tx), [], "the card's owner sees the marks");
      assert.deepEqual(
        await mark(tx, card.id, [i3]),
        [i3],
        "and marks the card too",
      );

      await tx.become("authenticated", reader);
      assert.deepEqual(
        await mark(tx, card.id, [i2, i3]),
        [i2, i3],
        "replaced, not added",
      );
      assert.deepEqual(
        await mark(tx, card.id, [i1, i1]),
        [i1],
        "a repeat is one mark",
      );
      assert.deepEqual(await mark(tx, card.id, []), [], "emptied");
      await mark(tx, card.id, [i0]);
      assert.deepEqual(await mark(tx, card.id, null), [], "null empties too");
      assert.deepEqual(await seen(tx), []);
      await tx.become("authenticated", other);
      assert.deepEqual(
        await seen(tx),
        [i1],
        "one reader's changes leave the others' alone",
      );
    });
  },
);

test("only a card's own games can be marked on it", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "bingoshape" });
    const reader = await makeProfile(tx, { username: "bingoshapereader" });
    const card = await makeCard(tx, owner);
    const second = await makeCard(tx, owner, { count: 1, first: 7800 });
    const [shelf] = await tx.query<{ id: string }>(
      `select id from public.create_game_list(list_name => 'Shelf')`,
    );
    const [shelved] = await tx.query<{ id: string }>(
      `select id from public.add_game_to_list(target_list => $1, game_id => 7900, game_slug => 'g')`,
      [shelf.id],
    );
    const [board] = await tx.query<{ id: string }>(
      `select id from public.create_game_list(list_name => 'Board', list_kind => 'TIERLIST')`,
    );

    await tx.become("authenticated", reader);
    await mark(tx, card.id, [card.items[0]]);
    for (const [what, ids] of [
      ["another card's game", [second.items[0]]],
      ["a collection's game", [shelved.id]],
      ["no game at all", ["00000000-0000-4000-8000-000000000999"]],
      ["a null among them", [card.items[1], null]],
    ] as const)
      assert.equal(
        await attempt(tx, card.id, [...ids] as string[]),
        "22023",
        what,
      );
    assert.deepEqual(
      await seen(tx),
      [card.items[0]],
      "a refused call changed the marks",
    );

    assert.equal(await attempt(tx, shelf.id, []), "22023", "a collection");
    assert.equal(await attempt(tx, board.id, []), "22023", "a tier list");
    assert.equal(
      await attempt(tx, "00000000-0000-4000-8000-000000000999", []),
      "P0002",
    );

    // The table holds the same rules for a direct write.
    assert.equal(
      await insertMark(tx, reader, shelved.id),
      "42501",
      "a collection's game",
    );
    assert.equal(
      await insertMark(tx, owner, card.items[1]),
      "42501",
      "for someone else",
    );
    assert.equal(
      await tx.attempt(
        "update public.list_bingo_marks set item_id = $1 where profile_id = $2",
        [card.items[1], reader],
      ),
      "42501",
      "a mark has nothing to change",
    );
    assert.equal(
      await insertMark(tx, reader, card.items[1]),
      null,
      "its own mark, directly",
    );
  });
});

test("a card the reader cannot read cannot be marked", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "bingohidden" });
    const reader = await makeProfile(tx, { username: "bingohiddenreader" });
    const follower = await makeProfile(tx, { username: "bingofollower" });
    const friend = await makeProfile(tx, { username: "bingofriend" });
    await tx.query(
      "insert into public.follows (follower_id, following_id) values ($1, $2)",
      [follower, owner],
    );
    const priv = await makeCard(tx, owner, { visibility: "PRIVATE" });
    await tx.query("select public.add_list_collaborator($1, 'bingofriend')", [
      priv.id,
    ]);
    // Adding is inviting (0157): the friend accepts.
    await tx.become("authenticated", friend);
    await tx.query("select public.accept_list_invitation($1)", [priv.id]);
    await tx.become("authenticated", owner);
    const followers = await makeCard(tx, owner, {
      visibility: "FOLLOWERS",
      first: 7710,
    });
    const open = await makeCard(tx, owner, { first: 7720 });

    await tx.become("authenticated", reader);
    assert.equal(
      await attempt(tx, priv.id, [priv.items[0]]),
      "P0002",
      "a private card",
    );
    assert.equal(await insertMark(tx, reader, priv.items[0]), "42501");
    assert.equal(
      await attempt(tx, followers.id, [followers.items[0]]),
      "P0002",
      "not a follower",
    );
    assert.equal(await insertMark(tx, reader, followers.items[0]), "42501");

    await tx.become("authenticated", follower);
    assert.deepEqual(await mark(tx, followers.id, [followers.items[0]]), [
      followers.items[0],
    ]);
    await tx.become("authenticated", friend);
    assert.deepEqual(
      await mark(tx, priv.id, [priv.items[0]]),
      [priv.items[0]],
      "a collaborator reads it",
    );
    await tx.become("authenticated", owner);
    assert.deepEqual(
      await mark(tx, priv.id, [priv.items[1]]),
      [priv.items[1]],
      "its owner too",
    );

    await tx.become("anon");
    assert.equal(
      await attempt(tx, open.id, [open.items[0]]),
      "42501",
      "a visitor",
    );
    assert.equal(
      await tx.attempt("select 1 from public.list_bingo_marks"),
      "42501",
      "a visitor reads the table",
    );

    // A block either way hides the card.
    await tx.become("authenticated", reader);
    assert.deepEqual(await mark(tx, open.id, [open.items[0]]), [open.items[0]]);
    for (const [blocker, blocked] of [
      [owner, reader],
      [reader, owner],
    ]) {
      await asSuperuser(tx);
      await tx.query(
        "insert into public.blocks (blocker_id, blocked_id) values ($1, $2)",
        [blocker, blocked],
      );
      await tx.become("authenticated", reader);
      assert.equal(await attempt(tx, open.id, [open.items[1]]), "P0002");
      assert.equal(await insertMark(tx, reader, open.items[1]), "42501");
      await asSuperuser(tx);
      await tx.query(
        "delete from public.blocks where blocker_id = $1 and blocked_id = $2",
        [blocker, blocked],
      );
    }

    // So does a suspended author.
    const moderator = await makeProfile(tx, {
      role: "MODERATOR",
      username: "bingomoderator",
    });
    await tx.query(
      `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
         values ($1, now() + interval '7 days', 'test suspension', $2)`,
      [owner, moderator],
    );
    await tx.become("authenticated", reader);
    assert.equal(
      await attempt(tx, open.id, [open.items[1]]),
      "P0002",
      "a suspended author's card",
    );
    assert.equal(await insertMark(tx, reader, open.items[1]), "42501");
  });
});

test(
  "a suspended reader, or one owing a second factor, changes nothing",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "bingosource" });
      const reader = await makeProfile(tx, { username: "bingosuspended" });
      const guarded = await makeProfile(tx, { username: "bingoguarded" });
      const card = await makeCard(tx, owner);
      await tx.become("authenticated", reader);
      await mark(tx, card.id, [card.items[0]]);

      await asSuperuser(tx);
      const moderator = await makeProfile(tx, {
        role: "MODERATOR",
        username: "bingosuspender",
      });
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
         values ($1, now() + interval '7 days', 'test suspension', $2)`,
        [reader, moderator],
      );
      await tx.query(
        `update uloggd_auth."user" set two_factor_enabled = true where id = $1`,
        [guarded],
      );

      await tx.become("authenticated", reader);
      assert.equal(
        await attempt(tx, card.id, [card.items[0], card.items[1]]),
        "42501",
        "adding",
      );
      assert.equal(await attempt(tx, card.id, []), "42501", "removing");
      assert.deepEqual(
        await seen(tx),
        [card.items[0]],
        "the marks are as they were",
      );
      await tx.become("authenticated", guarded);
      assert.equal(
        await attempt(tx, card.id, [card.items[0]]),
        "42501",
        "without the second factor",
      );
    });
  },
);

test(
  "a mark follows its game across cells and goes with it",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "bingomover" });
      const reader = await makeProfile(tx, { username: "bingofollowing" });
      const card = await makeCard(tx, owner, { count: 3 });
      const [i0, i1, i2] = card.items;
      await tx.become("authenticated", reader);
      assert.deepEqual(await mark(tx, card.id, [i0, i1]), [i0, i1]);

      await tx.become("authenticated", owner);
      await tx.query("select public.place_bingo_cell($1, $2, 1)", [
        card.id,
        i0,
      ]);
      await tx.become("authenticated", reader);
      assert.deepEqual(
        await mark(tx, card.id, [i0, i1]),
        [i1, i0],
        "the same games, swapped",
      );

      // The owner takes a game off the card: the reader's mark on it goes, as
      // the owner, who passed the same checks on the game itself.
      await tx.become("authenticated", owner);
      await tx.query("select public.remove_game_from_list($1, 7700)", [
        card.id,
      ]);
      await tx.become("authenticated", reader);
      assert.deepEqual(await seen(tx), [i1]);

      await tx.become("authenticated", owner);
      assert.equal(
        await tx.attempt("select public.delete_game_list($1)", [card.id]),
        null,
      );
      await tx.become("authenticated", reader);
      assert.deepEqual(await seen(tx), [], "the card went with its marks");
      assert.ok(i2);
    });
  },
);

test(
  "marking is rate limited, and only what changes counts",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "bingolimit" });
      const reader = await makeProfile(tx, { username: "bingolimited" });
      const card = await makeCard(tx, owner);
      const [i0, i1, i2] = card.items;
      await asSuperuser(tx);
      await tx.query(
        `insert into private.rate_events (profile_id, action)
       select $1, 'bingo_mark' from generate_series(1, 118)`,
        [reader],
      );

      await tx.become("authenticated", reader);
      assert.deepEqual(
        await mark(tx, card.id, [i0, i1]),
        [i0, i1],
        "the 119th and 120th",
      );
      assert.deepEqual(
        await mark(tx, card.id, [i1, i0]),
        [i0, i1],
        "nothing new, nothing charged",
      );
      assert.deepEqual(await mark(tx, card.id, [i0]), [i0], "removing is free");

      await tx.query("savepoint limited");
      let refusal = "";
      try {
        await tx.query(SET, [card.id, [i0, i2]]);
      } catch (error) {
        const { code, hint } = error as { code?: string; hint?: string };
        refusal = `${code} ${hint}`;
      }
      await tx.query("rollback to savepoint limited");
      assert.match(
        refusal,
        /^53400 [1-9][0-9]*$/,
        "the 121st, with the retry in HINT",
      );
    });
  },
);
