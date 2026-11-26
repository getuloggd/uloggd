import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Duplicating a list (0143).
 *
 * `duplicate_game_list` copies a list the caller can read into a private
 * draft of their own. It runs as the caller, so "can read" is the list read
 * policy itself, tested here as every account it distinguishes: the owner, a
 * collaborator, a follower and a stranger, a blocked account either way, the
 * reader of a suspended author, a visitor. Somebody else's draft is refused
 * even to a collaborator who can read it. Each kind is copied exactly, and
 * nothing social comes with it. `duplicated_from` credits the original, goes
 * null with it, and cannot be pointed at a list by hand.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const tierId = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

type ListRow = {
  id: string;
  profile_id: string;
  name: string;
  description: string | null;
  visibility: string;
  draft: boolean;
  ranked: boolean;
  kind: string;
  tier_shape: string;
  comments_scope: string;
  duplicated_from: string | null;
};

// A list written as the schema owner, so the seed does not depend on the
// function under test or on the owner's rate limits.
async function seedList(
  tx: Tx,
  owner: string,
  {
    name = "Original",
    kind = "COLLECTION",
    visibility = "PUBLIC",
    ranked = false,
    shape = "ROWS",
    draft = false,
  } = {},
) {
  await asSuperuser(tx);
  const [list] = await tx.query<{ id: string }>(
    `insert into public.game_lists
       (profile_id, name, description, kind, visibility, ranked, tier_shape, draft, comments_scope)
     values ($1, $2, 'The description', $3, $4::public."Visibility", $5, $6, $7, 'NOBODY')
     returning id`,
    [owner, name, kind, visibility, ranked, shape, draft],
  );
  return list.id;
}

const DUPLICATE =
  "select * from public.duplicate_game_list(source_list => $1, copy_name => $2)";

async function duplicate(tx: Tx, source: string, name: string | null = "Copy") {
  const [row] = await tx.query<ListRow>(DUPLICATE, [source, name]);
  return row;
}

const attempt = (tx: Tx, source: string, name: string | null = "Copy") =>
  tx.attempt(DUPLICATE, [source, name]);

test(
  "a collection is copied into the caller's private draft, games, notes and marks included",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "dupowner1" });
      const reader = await makeProfile(tx, { username: "dupreader1" });
      const source = await seedList(tx, owner, { ranked: true });
      await tx.query(
        `insert into public.game_list_items
           (list_id, igdb_id, game_slug, position, note, mark_mode, mark_color, added_by)
         values ($1, 501, 'first', 2, 'a note', 'COLOR', 'RED', $2),
                ($1, 502, 'second', 0, null, 'DIM', null, $2),
                ($1, 503, 'third', 1, 'another', null, null, $2)`,
        [source, owner],
      );

      for (const caller of [reader, owner]) {
        await tx.become("authenticated", caller);
        const copy = await duplicate(tx, source, "  Original (copy)  ");
        assert.equal(copy.profile_id, caller);
        assert.equal(copy.name, "Original (copy)");
        assert.equal(copy.description, "The description");
        assert.equal(copy.visibility, "PRIVATE");
        assert.equal(copy.draft, true);
        assert.equal(copy.kind, "COLLECTION");
        assert.equal(copy.ranked, true);
        assert.equal(copy.comments_scope, "EVERYONE", "the comment setting");
        assert.equal(copy.duplicated_from, source);
        assert.notEqual(copy.id, source);

        const items = await tx.query(
          `select igdb_id, game_slug, position, note, mark_mode, mark_color, cell, added_by
             from public.game_list_items where list_id = $1 order by position`,
          [copy.id],
        );
        assert.deepEqual(items, [
          {
            igdb_id: 502,
            game_slug: "second",
            position: 0,
            note: null,
            mark_mode: "DIM",
            mark_color: null,
            cell: null,
            added_by: caller,
          },
          {
            igdb_id: 503,
            game_slug: "third",
            position: 1,
            note: "another",
            mark_mode: null,
            mark_color: null,
            cell: null,
            added_by: caller,
          },
          {
            igdb_id: 501,
            game_slug: "first",
            position: 2,
            note: "a note",
            mark_mode: "COLOR",
            mark_color: "RED",
            cell: null,
            added_by: caller,
          },
        ]);
      }

      await asSuperuser(tx);
      const [{ n }] = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.game_list_items where list_id = $1",
        [source],
      );
      assert.equal(n, 3, "the original is untouched");
    });
  },
);

test(
  "the copy's name: trimmed, cut to 100, or the original's",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "dupowner2" });
      const source = await seedList(tx, owner, { name: "Best of 2026" });
      await tx.become("authenticated", owner);
      assert.equal((await duplicate(tx, source, "")).name, "Best of 2026");
      assert.equal((await duplicate(tx, source, "   ")).name, "Best of 2026");
      assert.equal((await duplicate(tx, source, null)).name, "Best of 2026");
      const long = `${"x".repeat(99)} (copy)`;
      assert.equal((await duplicate(tx, source, long)).name, "x".repeat(99));
      assert.equal(
        (await duplicate(tx, source, "y".repeat(140))).name,
        "y".repeat(100),
      );
    });
  },
);

test(
  "only a list the caller can read is copied, and every other answer is 'not found'",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "dupowner3" });
      const follower = await makeProfile(tx, { username: "dupfollower3" });
      const stranger = await makeProfile(tx, { username: "dupstranger3" });
      const blockedByOwner = await makeProfile(tx, { username: "dupblocked3" });
      const blocker = await makeProfile(tx, { username: "dupblocker3" });
      const collaborator = await makeProfile(tx, { username: "dupcollab3" });
      await asSuperuser(tx);
      await tx.query(
        `insert into public.follows (follower_id, following_id)
         values ($1, $4), ($2, $4), ($3, $4)`,
        [follower, blockedByOwner, blocker, owner],
      );
      await tx.query(
        "insert into public.blocks (blocker_id, blocked_id) values ($1, $2), ($3, $1)",
        [owner, blockedByOwner, blocker],
      );
      const open = await seedList(tx, owner, { name: "Open" });
      const followers = await seedList(tx, owner, {
        name: "Followers",
        visibility: "FOLLOWERS",
      });
      const hidden = await seedList(tx, owner, {
        name: "Private",
        visibility: "PRIVATE",
      });
      const draft = await seedList(tx, owner, {
        name: "Draft",
        visibility: "PRIVATE",
        draft: true,
      });
      await tx.query(
        `insert into public.list_collaborators (list_id, profile_id, added_by)
         values ($1, $3, $2), ($4, $3, $2)`,
        [hidden, owner, collaborator, draft],
      );

      await tx.become("authenticated", stranger);
      assert.equal((await duplicate(tx, open)).duplicated_from, open);
      assert.equal(await attempt(tx, followers), "P0002", "not a follower");
      assert.equal(await attempt(tx, hidden), "P0002", "a private list");
      assert.equal(await attempt(tx, draft), "P0002", "a draft");
      assert.equal(
        await attempt(tx, "00000000-0000-4000-8000-000000000000"),
        "P0002",
        "a missing list",
      );

      await tx.become("authenticated", follower);
      assert.equal((await duplicate(tx, followers)).duplicated_from, followers);
      assert.equal(await attempt(tx, hidden), "P0002");

      await tx.become("authenticated", blockedByOwner);
      assert.equal(await attempt(tx, open), "P0002", "blocked by the author");
      assert.equal(await attempt(tx, followers), "P0002");
      await tx.become("authenticated", blocker);
      assert.equal(await attempt(tx, open), "P0002", "blocking the author");
      assert.equal(await attempt(tx, followers), "P0002");

      // A collaborator reads both, and copies the private list they work
      // on, but somebody else's draft stays theirs until it is published.
      await tx.become("authenticated", collaborator);
      assert.equal((await duplicate(tx, hidden)).duplicated_from, hidden);
      assert.equal(
        await attempt(tx, draft),
        "P0002",
        "a draft read as a collaborator",
      );

      await tx.become("authenticated", owner);
      assert.equal(
        (await duplicate(tx, draft)).duplicated_from,
        draft,
        "one's own draft",
      );

      await tx.become("anon");
      assert.equal(await attempt(tx, open), "42501", "a visitor");

      await asSuperuser(tx);
      const moderator = await makeProfile(tx, {
        role: "MODERATOR",
        username: "dupmoderator3",
      });
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
         values ($1, now() + interval '7 days', 'test suspension', $2)`,
        [owner, moderator],
      );
      await tx.become("authenticated", stranger);
      assert.equal(
        await attempt(tx, open),
        "P0002",
        "a suspended author's list",
      );
      await tx.become("authenticated", follower);
      assert.equal(await attempt(tx, followers), "P0002");
    });
  },
);

test(
  "a follower and a collaborator copy every game and row they can read",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "dupowner11" });
      const follower = await makeProfile(tx, { username: "dupfollower11" });
      const collaborator = await makeProfile(tx, { username: "dupcollab11" });
      await asSuperuser(tx);
      await tx.query(
        "insert into public.follows (follower_id, following_id) values ($1, $2)",
        [follower, owner],
      );

      // One collection and one board read as a follower, one of each read
      // as a collaborator on a private list: each goes through a different
      // read policy on the games and rows, and none may lose a game.
      const lists: Record<string, string> = {};
      for (const [key, kind, visibility] of [
        ["followersCollection", "COLLECTION", "FOLLOWERS"],
        ["followersBoard", "TIERLIST", "FOLLOWERS"],
        ["privateCollection", "COLLECTION", "PRIVATE"],
        ["privateBoard", "TIERLIST", "PRIVATE"],
      ] as const) {
        const list = await seedList(tx, owner, { name: key, kind, visibility });
        lists[key] = list;
        if (kind === "COLLECTION") {
          await tx.query(
            `insert into public.game_list_items (list_id, igdb_id, game_slug, position, added_by)
             values ($1, 801, 'a', 0, $2), ($1, 802, 'b', 1, $2)`,
            [list, owner],
          );
        } else {
          const [tier] = await tx.query<{ id: string }>(
            `insert into public.tierlist_tiers (list_id, label, color, position)
             values ($1, 'S', '#e35d6a', 0) returning id`,
            [list],
          );
          await tx.query(
            `insert into public.tierlist_items (list_id, tier_id, igdb_id, game_slug, position, from_catalog)
             values ($1, $2, 811, 'a', 0, true), ($1, $2, 812, 'b', 1, true)`,
            [list, tier.id],
          );
        }
      }
      await tx.query(
        `insert into public.list_collaborators (list_id, profile_id, added_by)
         values ($1, $3, $4), ($2, $3, $4)`,
        [lists.privateCollection, lists.privateBoard, collaborator, owner],
      );

      const counts = async (copy: string) => {
        const [row] = await tx.query<{
          items: number;
          tiers: number;
          placed: number;
        }>(
          `select
             (select count(*)::int from public.game_list_items where list_id = $1) as items,
             (select count(*)::int from public.tierlist_tiers where list_id = $1) as tiers,
             (select count(*)::int from public.tierlist_items where list_id = $1) as placed`,
          [copy],
        );
        return row;
      };

      for (const [caller, collection, board] of [
        [follower, lists.followersCollection, lists.followersBoard],
        [collaborator, lists.privateCollection, lists.privateBoard],
      ]) {
        await tx.become("authenticated", caller);
        const copiedCollection = await duplicate(tx, collection);
        const copiedBoard = await duplicate(tx, board);
        assert.deepEqual(await counts(copiedCollection.id), {
          items: 2,
          tiers: 0,
          placed: 0,
        });
        assert.deepEqual(await counts(copiedBoard.id), {
          items: 0,
          tiers: 1,
          placed: 2,
        });
      }
    });
  },
);

test(
  "a suspended account or a session owing its second factor copies nothing",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "dupowner4" });
      const suspended = await makeProfile(tx, { username: "dupsuspended4" });
      const guarded = await makeProfile(tx, { username: "dupguarded4" });
      const moderator = await makeProfile(tx, {
        role: "MODERATOR",
        username: "dupmoderator4",
      });
      const source = await seedList(tx, owner);
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
         values ($1, now() + interval '7 days', 'test suspension', $2)`,
        [suspended, moderator],
      );
      await tx.query(
        `update uloggd_auth."user" set two_factor_enabled = true where id = $1`,
        [guarded],
      );

      for (const caller of [suspended, guarded]) {
        await tx.become("authenticated", caller);
        assert.equal(await attempt(tx, source), "42501");
      }
      await asSuperuser(tx);
      const [{ n }] = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.game_lists where duplicated_from = $1",
        [source],
      );
      assert.equal(n, 0);
    });
  },
);

test(
  "a tier list is copied row by row, and its games outside the new owner's library become catalogue picks",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "dupowner5" });
      const reader = await makeProfile(tx, { username: "dupreader5" });
      const board = await seedList(tx, owner, {
        kind: "TIERLIST",
        ranked: true,
      });
      await tx.query(
        `insert into public.tierlist_tiers (id, list_id, label, color, position)
         values ($2, $1, 'Great', '#e35d6a', 0), ($3, $1, 'Fine', '#57ab5a', 1),
                ($4, $1, 'Empty', '#539bf5', 2)`,
        [board, tierId(51), tierId(52), tierId(53)],
      );
      // 9001: in the owner's library. 9002: a catalogue pick. 9003: stored
      // but no longer shown (it left the owner's library). 9004: a pick the
      // reader has in their own library.
      await tx.query(
        `insert into public.tierlist_items (list_id, tier_id, igdb_id, game_slug, position, from_catalog)
         values ($1, $2, 9001, 'one', 0, false), ($1, $2, 9002, 'two', 1, true),
                ($1, $3, 9003, 'three', 0, false), ($1, $3, 9004, 'four', 1, true)`,
        [board, tierId(51), tierId(52)],
      );
      await tx.query(
        `insert into public.user_games (profile_id, igdb_id, game_slug)
         values ($1, 9001, 'one'), ($2, 9001, 'one'), ($2, 9004, 'four')`,
        [owner, reader],
      );

      await tx.become("authenticated", reader);
      const copy = await duplicate(tx, board);
      assert.equal(copy.kind, "TIERLIST");
      assert.equal(copy.tier_shape, "ROWS");
      assert.equal(copy.ranked, false);

      const tiers = await tx.query<{
        id: string;
        label: string;
        color: string;
        position: number;
      }>(
        "select id, label, color, position from public.tierlist_tiers where list_id = $1 order by position",
        [copy.id],
      );
      assert.deepEqual(
        tiers.map(({ label, color, position }) => ({ label, color, position })),
        [
          { label: "Great", color: "#e35d6a", position: 0 },
          { label: "Fine", color: "#57ab5a", position: 1 },
          { label: "Empty", color: "#539bf5", position: 2 },
        ],
      );
      assert.ok(
        tiers.every(
          (tier) => ![tierId(51), tierId(52), tierId(53)].includes(tier.id),
        ),
        "the copy's rows are its own",
      );

      const placed = await tx.query(
        `select t.label, i.igdb_id, i.game_slug, i.position, i.from_catalog
           from public.tierlist_items i join public.tierlist_tiers t on t.id = i.tier_id
          where i.list_id = $1 order by t.position, i.position`,
        [copy.id],
      );
      assert.deepEqual(placed, [
        {
          label: "Great",
          igdb_id: 9001,
          game_slug: "one",
          position: 0,
          from_catalog: false,
        },
        {
          label: "Great",
          igdb_id: 9002,
          game_slug: "two",
          position: 1,
          from_catalog: true,
        },
        {
          label: "Fine",
          igdb_id: 9004,
          game_slug: "four",
          position: 1,
          from_catalog: false,
        },
      ]);

      // The board shows all three.
      const live = await tx.query<{ igdb_id: number }>(
        "select public.tierlist_live_ids($1) as igdb_id order by 1",
        [copy.id],
      );
      assert.deepEqual(
        live.map((row) => row.igdb_id),
        [9001, 9002, 9004],
      );

      // The owner's editor saves the board as it shows it, and the picks
      // stay picks: save_tierlist reads them before it clears the board.
      const board2 = await tx.query<{
        tier_id: string;
        igdb_id: number;
        game_slug: string;
        position: number;
      }>(
        "select tier_id, igdb_id, game_slug, position from public.tierlist_items where list_id = $1",
        [copy.id],
      );
      await tx.query("select public.save_tierlist($1, $2::jsonb, $3::jsonb)", [
        copy.id,
        JSON.stringify(tiers),
        JSON.stringify(board2),
      ]);
      const saved = await tx.query(
        `select t.label, i.igdb_id, i.game_slug, i.position, i.from_catalog
           from public.tierlist_items i join public.tierlist_tiers t on t.id = i.tier_id
          where i.list_id = $1 order by t.position, i.position`,
        [copy.id],
      );
      assert.deepEqual(saved, placed);
    });
  },
);

test(
  "a pyramid keeps its rows in order, even rows that share a position",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "dupowner6" });
      const reader = await makeProfile(tx, { username: "dupreader6" });
      const pyramid = await seedList(tx, owner, {
        kind: "TIERLIST",
        shape: "PYRAMID",
      });
      // All five rows at position 0: their order is their ids', and so are
      // their capacities, 1 to 5. New random ids must not reorder them.
      for (let row = 1; row <= 5; row++) {
        await tx.query(
          `insert into public.tierlist_tiers (id, list_id, label, color, position)
           values ($1, $2, $3, '#8b949e', 0)`,
          [tierId(60 + row), pyramid, `P${row}`],
        );
        for (let game = 0; game < row; game++) {
          await tx.query(
            `insert into public.tierlist_items (list_id, tier_id, igdb_id, game_slug, position, from_catalog)
             values ($1, $2, $3, 'g', $4, true)`,
            [pyramid, tierId(60 + row), 6000 + row * 10 + game, game],
          );
        }
      }

      await tx.become("authenticated", reader);
      const copy = await duplicate(tx, pyramid);
      assert.equal(copy.tier_shape, "PYRAMID");
      const rows = await tx.query<{
        label: string;
        position: number;
        games: number;
      }>(
        `select t.label, t.position,
                (select count(*)::int from public.tierlist_items i where i.tier_id = t.id) as games
           from public.tierlist_tiers t where t.list_id = $1 order by t.position`,
        [copy.id],
      );
      assert.deepEqual(rows, [
        { label: "P1", position: 0, games: 1 },
        { label: "P2", position: 1, games: 2 },
        { label: "P3", position: 2, games: 3 },
        { label: "P4", position: 3, games: 4 },
        { label: "P5", position: 4, games: 5 },
      ]);
    });
  },
);

test(
  "a bingo card keeps its cells, and no reader's marks",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "dupowner7" });
      const reader = await makeProfile(tx, { username: "dupreader7" });
      const card = await seedList(tx, owner, { kind: "BINGO", ranked: true });
      const cells = [0, 5, 11, 13, 24];
      for (const [index, cell] of cells.entries()) {
        await tx.query(
          `insert into public.game_list_items (list_id, igdb_id, game_slug, position, cell, added_by)
           values ($1, $2, 'g', $3, $4, $5)`,
          [card, 7100 + index, index, cell, owner],
        );
      }
      await tx.become("authenticated", reader);
      const [first] = await tx.query<{ id: string }>(
        "select id from public.game_list_items where list_id = $1 and cell = 0",
        [card],
      );
      await tx.query("select public.set_bingo_marks($1, array[$2]::uuid[])", [
        card,
        first.id,
      ]);

      const copy = await duplicate(tx, card);
      assert.equal(copy.kind, "BINGO");
      assert.equal(copy.ranked, false);
      const copied = await tx.query<{ igdb_id: number; cell: number }>(
        "select igdb_id, cell from public.game_list_items where list_id = $1 order by cell",
        [copy.id],
      );
      assert.deepEqual(
        copied,
        cells.map((cell, index) => ({ igdb_id: 7100 + index, cell })),
      );
      const [{ marks }] = await tx.query<{ marks: number }>(
        `select count(*)::int as marks from public.list_bingo_marks m
           join public.game_list_items i on i.id = m.item_id where i.list_id = $1`,
        [copy.id],
      );
      assert.equal(marks, 0);
    });
  },
);

test(
  "likes, comments, collaborators and folders stay with the original",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "dupowner8" });
      const reader = await makeProfile(tx, { username: "dupreader8" });
      const friend = await makeProfile(tx, { username: "dupfriend8" });
      const source = await seedList(tx, owner);
      await tx.query(
        `insert into public.content_likes (profile_id, content_type, content_id)
         values ($1, 'list', $3), ($2, 'list', $3)`,
        [reader, friend, source],
      );
      await tx.query(
        `insert into public.content_comments (content_type, content_id, author_id, body)
         values ('list', $1, $2, 'nice list')`,
        [source, friend],
      );
      await tx.query(
        `insert into public.list_collaborators (list_id, profile_id, added_by) values ($1, $2, $3)`,
        [source, friend, owner],
      );
      const [folder] = await tx.query<{ id: string }>(
        "insert into public.list_folders (profile_id, name) values ($1, 'Shelf') returning id",
        [owner],
      );
      await tx.query(
        "insert into public.list_folder_items (folder_id, list_id) values ($1, $2)",
        [folder.id, source],
      );

      for (const caller of [reader, owner]) {
        await tx.become("authenticated", caller);
        const copy = await duplicate(tx, source);
        await asSuperuser(tx);
        const [counts] = await tx.query(
          `select
             (select count(*)::int from public.content_likes where content_id = $1) as likes,
             (select count(*)::int from public.content_comments where content_id = $1) as comments,
             (select count(*)::int from public.list_collaborators where list_id = $1) as collaborators,
             (select count(*)::int from public.list_folder_items where list_id = $1) as folders`,
          [copy.id],
        );
        assert.deepEqual(counts, {
          likes: 0,
          comments: 0,
          collaborators: 0,
          folders: 0,
        });
      }
    });
  },
);

test(
  "the credit goes with the original, and cannot be written by hand",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "dupowner9" });
      const reader = await makeProfile(tx, { username: "dupreader9" });
      const source = await seedList(tx, owner);
      const other = await seedList(tx, owner, { name: "Other" });
      const hidden = await seedList(tx, owner, {
        name: "Hidden",
        visibility: "PRIVATE",
      });

      await tx.become("authenticated", reader);
      const copy = await duplicate(tx, source);
      assert.equal(
        await tx.attempt(
          "update public.game_lists set duplicated_from = $2 where id = $1",
          [copy.id, other],
        ),
        "22023",
        "pointed at another list",
      );
      assert.equal(
        await tx.attempt(
          `insert into public.game_lists (profile_id, name, duplicated_from)
           values ($1, 'Forged', $2)`,
          [reader, hidden],
        ),
        "P0002",
        "a new list claiming an unreadable original",
      );

      // The account's data carries it with the rest of the list.
      const [{ payload }] = await tx.query<{
        payload: { lists: { id: string; duplicated_from: string | null }[] };
      }>("select public.export_account_data() as payload");
      assert.equal(
        payload.lists.find((list) => list.id === copy.id)?.duplicated_from,
        source,
      );

      await tx.become("authenticated", owner);
      await tx.query("select public.delete_game_list($1)", [source]);
      await asSuperuser(tx);
      const [after] = await tx.query<{ duplicated_from: string | null }>(
        "select duplicated_from from public.game_lists where id = $1",
        [copy.id],
      );
      assert.equal(
        after.duplicated_from,
        null,
        "the copy outlives its original",
      );

      await tx.become("authenticated", reader);
      const [own] = await tx.query<{ id: string }>(
        "select id from public.game_lists where id = $1",
        [copy.id],
      );
      assert.ok(own, "the copy is still its owner's");
      assert.equal(
        await tx.attempt(
          "update public.game_lists set duplicated_from = null where id = $1",
          [copy.id],
        ),
        null,
        "the credit can always be removed",
      );
    });
  },
);

test(
  "duplicating counts against the hourly list limit, and a 1000-game board copies in one call",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "dupowner10" });
      const reader = await makeProfile(tx, { username: "dupreader10" });
      const board = await seedList(tx, owner, { kind: "TIERLIST" });
      await tx.query(
        `insert into public.tierlist_tiers (id, list_id, label, color, position)
         values ($2, $1, 'All', '#8b949e', 0)`,
        [board, tierId(100)],
      );
      await tx.query(
        `insert into public.tierlist_items (list_id, tier_id, igdb_id, game_slug, position, from_catalog)
         select $1, $2, 20000 + n, 'g', n, true from generate_series(0, 999) as n`,
        [board, tierId(100)],
      );

      await tx.become("authenticated", reader);
      const copy = await duplicate(tx, board);
      const [{ n }] = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.tierlist_items where list_id = $1 and from_catalog",
        [copy.id],
      );
      assert.equal(n, 1000);

      // The limit is 10 new lists an hour, made or duplicated, and the
      // refusal carries the seconds to wait, which the API answers as
      // retry_after.
      for (let index = 1; index < 10; index++) await duplicate(tx, board);
      await tx.query("savepoint over_limit");
      const refusal = await tx.query(DUPLICATE, [board, "Copy"]).then(
        () => null,
        (error: { code?: string; hint?: string }) => error,
      );
      await tx.query("rollback to savepoint over_limit");
      assert.equal(refusal?.code, "53400");
      assert.match(refusal?.hint ?? "", /^[1-9][0-9]*$/);
      assert.ok(Number(refusal?.hint) <= 3600);
      assert.equal(
        await tx.attempt(
          "select public.create_game_list(list_name => 'One more')",
        ),
        "53400",
      );
    });
  },
);
