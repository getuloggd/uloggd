import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Tier lists and their pyramid shape (0142).
 *
 * A pyramid is a tier list (kind TIERLIST) whose `tier_shape` is PYRAMID:
 * exactly five rows, the k-th from the top (by position, then id) holding at
 * most k games. `save_tierlist` is the only writer of a board, so the rule is
 * checked there and the request roles cannot write the board's tables
 * directly. Everything else about a pyramid is a tier list's, which is why the
 * readers of a board are tested here too: followers of a followers-only board
 * used to get its list and none of its rows, and a game placed from the
 * catalogue used to vanish on save.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const tierId = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function asSuperuser(tx: Tx) {
  await tx.query("reset role");
  await tx.query("select set_config('uloggd.profile_id', '', true)");
}

type TierInput = {
  id: string;
  label?: string;
  color?: string;
  position: number;
};

async function save(
  tx: Tx,
  list: string,
  tiers: TierInput[],
  items: { tier: string; game: number; position?: number }[],
) {
  return tx.attempt("select public.save_tierlist($1, $2::jsonb, $3::jsonb)", [
    list,
    JSON.stringify(
      tiers.map((tier) => ({
        id: tier.id,
        label: tier.label ?? `T${tier.position}`,
        color: tier.color ?? "#8b949e",
        position: tier.position,
      })),
    ),
    JSON.stringify(
      items.map((item, index) => ({
        tier_id: item.tier,
        igdb_id: item.game,
        game_slug: `game-${item.game}`,
        position: item.position ?? index,
      })),
    ),
  ]);
}

async function liveIds(tx: Tx, list: string) {
  const rows = await tx.query<{ igdb_id: number }>(
    "select public.tierlist_live_ids(target_list => $1) as igdb_id order by 1",
    [list],
  );
  return rows.map((row) => Number(row.igdb_id));
}

async function storedIds(tx: Tx, list: string) {
  const rows = await tx.query<{ igdb_id: number }>(
    "select igdb_id from public.tierlist_items where list_id = $1 order by igdb_id",
    [list],
  );
  return rows.map((row) => Number(row.igdb_id));
}

// A board with one row and one game still in its owner's library, written
// as the schema owner so it does not depend on the function under test.
async function seedBoard(tx: Tx, owner: string, visibility: string) {
  const [board] = await tx.query<{ id: string }>(
    `insert into public.game_lists (profile_id, name, kind, visibility)
     values ($1, 'Followers board', 'TIERLIST', $2) returning id`,
    [owner, visibility],
  );
  const [tier] = await tx.query<{ id: string }>(
    `insert into public.tierlist_tiers (list_id, label, color, position)
     values ($1, 'S', '#e35d6a', 0) returning id`,
    [board.id],
  );
  await tx.query(
    `insert into public.tierlist_items (list_id, tier_id, igdb_id, game_slug, position)
     values ($1, $2, 8001, 'board-game', 0)`,
    [board.id, tier.id],
  );
  await tx.query(
    `insert into public.user_games (profile_id, igdb_id, game_slug) values ($1, 8001, 'board-game')`,
    [owner],
  );
  return board.id;
}

async function boardSeen(tx: Tx, list: string) {
  const [tiers] = await tx.query<{ n: number }>(
    "select count(*)::int as n from public.tierlist_tiers where list_id = $1",
    [list],
  );
  const [items] = await tx.query<{ n: number }>(
    "select count(*)::int as n from public.tierlist_items where list_id = $1",
    [list],
  );
  return {
    tiers: tiers.n,
    items: items.n,
    live: (await liveIds(tx, list)).length,
  };
}

const NOTHING = { tiers: 0, items: 0, live: 0 };
const WHOLE = { tiers: 1, items: 1, live: 1 };

test(
  "a followers-only tier list shows its board to followers, and to nobody else",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "shapeowner" });
      const follower = await makeProfile(tx, { username: "shapefollower" });
      const stranger = await makeProfile(tx, { username: "shapestranger" });
      const blocked = await makeProfile(tx, { username: "shapeblocked" });
      await tx.query(
        `insert into public.follows (follower_id, following_id) values ($1, $3), ($2, $3)`,
        [follower, blocked, owner],
      );
      const board = await seedBoard(tx, owner, "FOLLOWERS");

      await tx.become("authenticated", follower);
      assert.deepEqual(
        await boardSeen(tx, board),
        WHOLE,
        "a follower reads the list but not its rows",
      );
      await tx.become("authenticated", blocked);
      assert.deepEqual(
        await boardSeen(tx, board),
        WHOLE,
        "followed before the block",
      );
      await tx.become("authenticated", stranger);
      assert.deepEqual(
        await boardSeen(tx, board),
        NOTHING,
        "a stranger reads it",
      );
      await tx.become("anon");
      assert.deepEqual(
        await boardSeen(tx, board),
        NOTHING,
        "a visitor reads it",
      );

      await asSuperuser(tx);
      await tx.query(
        "insert into public.blocks (blocker_id, blocked_id) values ($1, $2)",
        [owner, blocked],
      );
      await tx.become("authenticated", blocked);
      assert.deepEqual(
        await boardSeen(tx, board),
        NOTHING,
        "a blocked account reads it",
      );

      await asSuperuser(tx);
      const moderator = await makeProfile(tx, {
        role: "MODERATOR",
        username: "shapemoderator",
      });
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
         values ($1, now() + interval '7 days', 'test suspension', $2)`,
        [owner, moderator],
      );
      await tx.become("authenticated", follower);
      assert.deepEqual(
        await boardSeen(tx, board),
        NOTHING,
        "a suspended author's board is still read",
      );
      await tx.become("authenticated", owner);
      assert.deepEqual(
        await boardSeen(tx, board),
        WHOLE,
        "its author still reads it",
      );
    });
  },
);

test(
  "a game placed from the catalogue stays on the board; a library game follows the library",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "pickowner" });
      const [board] = await tx.query<{ id: string }>(
        `insert into public.game_lists (profile_id, name, kind) values ($1, 'Picks', 'TIERLIST') returning id`,
        [owner],
      );
      await tx.query(
        `insert into public.user_games (profile_id, igdb_id, game_slug) values ($1, 8101, 'game-8101')`,
        [owner],
      );
      const row = { id: tierId(1), position: 0 };

      await tx.become("authenticated", owner);
      assert.equal(
        await save(
          tx,
          board.id,
          [row],
          [
            { tier: row.id, game: 8101 },
            { tier: row.id, game: 8102 },
          ],
        ),
        null,
      );
      assert.deepEqual(
        await storedIds(tx, board.id),
        [8101, 8102],
        "the game added from the catalogue was dropped on save",
      );
      assert.deepEqual(await liveIds(tx, board.id), [8101, 8102]);

      // Leaving the library takes a library game off the board, as it
      // always did, and leaves the catalogue pick where it is.
      await asSuperuser(tx);
      await tx.query("delete from public.user_games where profile_id = $1", [
        owner,
      ]);
      await tx.become("authenticated", owner);
      assert.deepEqual(await liveIds(tx, board.id), [8102]);

      // A pick stays a pick across saves, even after its game has been in
      // the library and left it again.
      await asSuperuser(tx);
      await tx.query(
        `insert into public.user_games (profile_id, igdb_id, game_slug) values ($1, 8102, 'game-8102')`,
        [owner],
      );
      await tx.become("authenticated", owner);
      assert.equal(
        await save(tx, board.id, [row], [{ tier: row.id, game: 8102 }]),
        null,
      );
      await asSuperuser(tx);
      await tx.query("delete from public.user_games where profile_id = $1", [
        owner,
      ]);
      await tx.become("anon");
      assert.deepEqual(await liveIds(tx, board.id), [8102]);
    });
  },
);

const SEED = [
  { label: "S", color: "#e35d6a" },
  { label: "A", color: "#f0883e" },
  { label: "B", color: "#e3b341" },
  { label: "C", color: "#57ab5a" },
  { label: "D", color: "#539bf5" },
];

test(
  "create_game_list makes pyramids and bingo cards without a new signature",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "shapemaker" });
      await tx.become("authenticated", owner);
      const make = async (kind: string) => {
        const [list] = await tx.query<{
          id: string;
          kind: string;
          tier_shape: string;
          ranked: boolean;
        }>(
          `select id, kind, tier_shape, ranked from public.create_game_list(
             list_name => $1, list_description => null, list_visibility => 'PUBLIC',
             list_ranked => true, list_kind => $1)`,
          [kind],
        );
        const tiers = await tx.query<{ label: string; color: string }>(
          "select label, color from public.tierlist_tiers where list_id = $1 order by position",
          [list.id],
        );
        return { ...list, tiers };
      };

      const pyramid = await make("PYRAMID");
      assert.equal(pyramid.kind, "TIERLIST", "a pyramid is a tier list");
      assert.equal(pyramid.tier_shape, "PYRAMID");
      assert.equal(pyramid.ranked, false);
      assert.deepEqual(
        pyramid.tiers,
        SEED,
        "seeded with S to D, as a tier list",
      );

      const rows = await make("TIERLIST");
      assert.equal(rows.tier_shape, "ROWS");
      assert.equal(rows.ranked, false);
      assert.deepEqual(rows.tiers, SEED);

      const bingo = await make("BINGO");
      assert.equal(bingo.kind, "BINGO");
      assert.equal(bingo.tier_shape, "ROWS");
      assert.equal(bingo.ranked, false, "a card is never ranked");
      assert.deepEqual(bingo.tiers, [], "a card has no rows");

      const unknown = await make("SOMETHING");
      assert.equal(
        unknown.kind,
        "COLLECTION",
        "anything unknown is a collection",
      );
      assert.equal(unknown.ranked, true, "and a collection keeps its ranking");
    });
  },
);

// Five rows, from the top: capacity 1, 2, 3, 4, 5.
const ROWS = [1, 2, 3, 4, 5].map((k) => ({ id: tierId(k), position: k - 1 }));

function fill(counts: number[], first = 9000) {
  let game = first;
  return counts.flatMap((count, row) =>
    Array.from({ length: count }, () => ({ tier: ROWS[row].id, game: game++ })),
  );
}

async function perRow(tx: Tx, list: string) {
  const rows = await tx.query<{ n: number }>(
    `select count(i.id)::int as n from public.tierlist_tiers t
       left join public.tierlist_items i on i.tier_id = t.id
      where t.list_id = $1 group by t.id, t.position order by t.position, t.id`,
    [list],
  );
  return rows.map((row) => row.n);
}

async function makePyramid(tx: Tx, owner: string) {
  await tx.become("authenticated", owner);
  const [list] = await tx.query<{ id: string }>(
    `select id from public.create_game_list(list_name => 'Pyramid', list_kind => 'PYRAMID')`,
  );
  return list.id;
}

test(
  "a pyramid holds k games in its k-th row and no more",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "pyramidowner" });
      const pyramid = await makePyramid(tx, owner);

      assert.equal(
        await save(tx, pyramid, ROWS, fill([1, 2, 3, 4, 5])),
        null,
        "a full pyramid",
      );
      assert.deepEqual(await perRow(tx, pyramid), [1, 2, 3, 4, 5]);
      assert.equal(
        await save(tx, pyramid, ROWS, fill([0, 1, 0, 4, 2])),
        null,
        "gaps are fine",
      );
      assert.deepEqual(await perRow(tx, pyramid), [0, 1, 0, 4, 2]);

      for (const counts of [
        [2, 0, 0, 0, 0],
        [0, 3, 0, 0, 0],
        [1, 2, 4, 4, 5],
        [0, 0, 0, 0, 6],
      ])
        assert.equal(
          await save(tx, pyramid, ROWS, fill(counts)),
          "22023",
          `a pyramid took ${counts.join(", ")}`,
        );
      assert.deepEqual(
        await perRow(tx, pyramid),
        [0, 1, 0, 4, 2],
        "a refused save changed the board",
      );
    });
  },
);

test("a pyramid has exactly five rows, edited in place", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "pyramidrows" });
    const pyramid = await makePyramid(tx, owner);
    const six = [...ROWS, { id: tierId(6), position: 5 }];

    for (const count of [0, 1, 4, 6])
      assert.equal(
        await save(tx, pyramid, six.slice(0, count), []),
        "22023",
        `a pyramid of ${count} rows was saved`,
      );
    assert.deepEqual(
      await perRow(tx, pyramid),
      [0, 0, 0, 0, 0],
      "the seeded rows are still there",
    );

    // Labels and colours are the owner's to change.
    const renamed = ROWS.map((row, index) => ({
      ...row,
      label: `Row ${index + 1}`,
      color: "#123abc",
    }));
    assert.equal(await save(tx, pyramid, renamed, fill([1, 0, 0, 0, 0])), null);
    const tiers = await tx.query<{ label: string; color: string }>(
      "select label, color from public.tierlist_tiers where list_id = $1 order by position",
      [pyramid],
    );
    assert.deepEqual(
      tiers.map((tier) => tier.label),
      ["Row 1", "Row 2", "Row 3", "Row 4", "Row 5"],
    );
    assert.ok(tiers.every((tier) => tier.color === "#123abc"));
  });
});

test("a pyramid's rows are ranked by position, then id", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "pyramidorder" });
    const pyramid = await makePyramid(tx, owner);

    // Sent bottom row first: the order of the array does not matter.
    const reversed = [...ROWS].reverse();
    assert.equal(
      await save(tx, pyramid, reversed, [
        ...fill([0, 0, 0, 0, 5]),
        { tier: ROWS[0].id, game: 9500 },
      ]),
      null,
    );
    // Every row at one position: the ids decide, smallest on top.
    const tied = ROWS.map((row) => ({ ...row, position: 0 }));
    assert.equal(await save(tx, pyramid, tied, fill([0, 0, 0, 0, 5])), null);
    assert.equal(await save(tx, pyramid, tied, fill([2, 0, 0, 0, 0])), "22023");
  });
});

test("an ordinary tier list keeps its free rows", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "rowsowner" });
    await tx.become("authenticated", owner);
    const [list] = await tx.query<{ id: string }>(
      `select id from public.create_game_list(list_name => 'Rows', list_kind => 'TIERLIST')`,
    );
    const seven = Array.from({ length: 7 }, (_, index) => ({
      id: tierId(index + 1),
      position: index,
    }));
    assert.equal(
      await save(
        tx,
        list.id,
        seven,
        Array.from({ length: 12 }, (_, index) => ({
          tier: seven[0].id,
          game: 9600 + index,
        })),
      ),
      null,
    );
  });
});

test(
  "a pyramid is saved by its editors only, and only through save_tierlist",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "pyramidshared" });
      const friend = await makeProfile(tx, { username: "pyramidfriend" });
      const stranger = await makeProfile(tx, { username: "pyramidstranger" });
      const pyramid = await makePyramid(tx, owner);
      await tx.query(
        "select public.add_list_collaborator($1, 'pyramidfriend')",
        [pyramid],
      );
      // Adding is inviting (0157): the friend accepts.
      await tx.become("authenticated", friend);
      await tx.query("select public.accept_list_invitation($1)", [pyramid]);
      await tx.become("authenticated", owner);

      await tx.become("authenticated", friend);
      assert.equal(
        await save(tx, pyramid, ROWS, fill([1, 2])),
        null,
        "a collaborator arranges it",
      );
      assert.equal(
        await save(tx, pyramid, ROWS, fill([2])),
        "22023",
        "within the same rules",
      );
      await tx.become("authenticated", stranger);
      assert.equal(await save(tx, pyramid, ROWS, []), "42501");
      await tx.become("anon");
      assert.equal(await save(tx, pyramid, ROWS, []), "42501");

      // Writing the board's tables directly would skip every rule above.
      await tx.become("authenticated", owner);
      const [row] = await tx.query<{ id: string }>(
        "select id from public.tierlist_tiers where list_id = $1 order by position limit 1",
        [pyramid],
      );
      for (const [what, sql, values] of [
        [
          "add a row",
          `insert into public.tierlist_tiers (list_id, label, color, position) values ($1, 'E', '#000000', 5)`,
          [pyramid],
        ],
        [
          "overfill a row",
          `insert into public.tierlist_items (list_id, tier_id, igdb_id, game_slug, position) values ($1, $2, 9700, 'x', 1)`,
          [pyramid, row.id],
        ],
        [
          "rename a row",
          `update public.tierlist_tiers set label = 'Z' where id = $1`,
          [row.id],
        ],
        [
          "remove a row",
          `delete from public.tierlist_tiers where id = $1`,
          [row.id],
        ],
        [
          "empty the board",
          `delete from public.tierlist_items where list_id = $1`,
          [pyramid],
        ],
      ] as const)
        assert.equal(
          await tx.attempt(sql, [...values]),
          "42501",
          `the owner could ${what} directly`,
        );
      assert.deepEqual(
        await perRow(tx, pyramid),
        [1, 2, 0, 0, 0],
        "and the board is untouched",
      );
    });
  },
);

test("a list keeps the kind and shape it was made with", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "kindkeeper" });
    const pyramid = await makePyramid(tx, owner);
    const [shelf] = await tx.query<{ id: string }>(
      `select id from public.create_game_list(list_name => 'Shelf')`,
    );
    for (const [sql, id] of [
      [
        `update public.game_lists set kind = 'COLLECTION' where id = $1`,
        pyramid,
      ],
      [
        `update public.game_lists set tier_shape = 'ROWS' where id = $1`,
        pyramid,
      ],
      [`update public.game_lists set kind = 'BINGO' where id = $1`, shelf.id],
      [
        `update public.game_lists set kind = 'TIERLIST' where id = $1`,
        shelf.id,
      ],
    ] as const)
      assert.equal(await tx.attempt(sql, [id]), "22023", sql);
    // Naming the column without changing it is not a change.
    assert.equal(
      await tx.attempt(
        `update public.game_lists set kind = kind, name = 'Kept' where id = $1`,
        [shelf.id],
      ),
      null,
    );

    // Not even the schema's owner; and only a tier list has a shape.
    await asSuperuser(tx);
    assert.equal(
      await tx.attempt(
        `update public.game_lists set tier_shape = 'ROWS' where id = $1`,
        [pyramid],
      ),
      "22023",
    );
    for (const kind of ["COLLECTION", "BINGO"])
      assert.equal(
        await tx.attempt(
          `insert into public.game_lists (profile_id, name, kind, tier_shape) values ($1, 'Odd', $2, 'PYRAMID')`,
          [owner, kind],
        ),
        "23514",
        `a ${kind} took a pyramid shape`,
      );
    assert.equal(
      await tx.attempt(
        `insert into public.game_lists (profile_id, name, kind) values ($1, 'Odd', 'GRID')`,
        [owner],
      ),
      "23514",
    );
  });
});
