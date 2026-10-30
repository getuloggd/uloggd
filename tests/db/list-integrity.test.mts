import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Two things a list kept getting wrong about its own games.
 *
 * The add-to-list picker offered tier lists and wrote a `game_list_items` row
 * for them, which the board never draws (it reads `tierlist_items`): "Added"
 * on screen, nothing on the board, and the game marked as already in the
 * list for good. And `updated_at` moved only for marks and tier list saves,
 * so adding, removing, reordering or annotating games left a list sorted as
 * if nobody had touched it.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

// `now()` is the transaction's start, so a list created in this transaction
// already carries the time any later write would stamp. Pushing it back a
// day first is what lets the test see a write move it.
async function backdate(tx: Tx, list: string) {
  await tx.query("reset role");
  await tx.query(
    `update public.game_lists set updated_at = now() - interval '1 day' where id = $1`,
    [list],
  );
}

async function touched(tx: Tx, list: string) {
  const [row] = await tx.query<{ fresh: boolean }>(
    `select updated_at > now() - interval '1 hour' as fresh from public.game_lists where id = $1`,
    [list],
  );
  return row.fresh;
}

test(
  "a tier list refuses list items, through the picker or directly",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "tierowner" });
      const [board] = await tx.query<{ id: string }>(
        `insert into public.game_lists (profile_id, name, kind)
       values ($1, 'Tiers', 'TIERLIST') returning id`,
        [owner],
      );
      const [shelf] = await tx.query<{ id: string }>(
        `insert into public.game_lists (profile_id, name) values ($1, 'Shelf') returning id`,
        [owner],
      );
      await tx.become("authenticated", owner);
      assert.equal(
        await tx.attempt(
          `select public.add_game_to_list(target_list => $1, game_id => 9901, game_slug => 'tier-game')`,
          [board.id],
        ),
        "22023",
        "the picker still writes an invisible row into a tier list",
      );
      assert.equal(
        await tx.attempt(
          `insert into public.game_list_items (list_id, igdb_id, game_slug) values ($1, 9901, 'tier-game')`,
          [board.id],
        ),
        "22023",
      );
      // Moving an existing row into a tier list is the same write.
      const [item] = await tx.query<{ id: string }>(
        `select id from public.add_game_to_list(target_list => $1, game_id => 9901, game_slug => 'tier-game')`,
        [shelf.id],
      );
      assert.equal(
        await tx.attempt(
          `update public.game_list_items set list_id = $1 where id = $2`,
          [board.id, item.id],
        ),
        "22023",
      );
    });
  },
);

test(
  "adding, reordering, annotating and removing games updates the list",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "touchowner" });
      const [list] = await tx.query<{ id: string }>(
        `insert into public.game_lists (profile_id, name) values ($1, 'Touched') returning id`,
        [owner],
      );
      await tx.become("authenticated", owner);

      await backdate(tx, list.id);
      await tx.become("authenticated", owner);
      await tx.query(
        `select public.add_game_to_list(target_list => $1, game_id => 9911, game_slug => 'one')`,
        [list.id],
      );
      assert.equal(
        await touched(tx, list.id),
        true,
        "adding a game did not update the list",
      );
      const [second] = await tx.query<{ id: string }>(
        `select id from public.add_game_to_list(target_list => $1, game_id => 9912, game_slug => 'two')`,
        [list.id],
      );

      const steps: [label: string, sql: string, values: unknown[]][] = [
        [
          "moving",
          `select public.move_list_item($1, $2, 'up')`,
          [list.id, second.id],
        ],
        [
          "placing",
          `select public.place_list_item($1, $2, 1)`,
          [list.id, second.id],
        ],
        [
          "annotating",
          `select public.set_list_item_note($1, $2, 'a note')`,
          [list.id, second.id],
        ],
        [
          "removing",
          `select public.remove_game_from_list($1, 9911)`,
          [list.id],
        ],
      ];
      for (const [label, sql, values] of steps) {
        await backdate(tx, list.id);
        await tx.become("authenticated", owner);
        await tx.query(sql, values);
        assert.equal(
          await touched(tx, list.id),
          true,
          `${label} did not update the list`,
        );
      }

      // Deleting the list with its games in it still works.
      assert.equal(
        await tx.attempt(`select public.delete_game_list($1)`, [list.id]),
        null,
      );
    });
  },
);

/**
 * A bingo card (0142) keeps its games in game_list_items, each in a cell of
 * the 5x5 card read row by row; the centre, 12, is FREE and never stored.
 */
async function makeCard(tx: Tx, owner: string) {
  await tx.become("authenticated", owner);
  const [card] = await tx.query<{ id: string }>(
    `select id from public.create_game_list(list_name => 'Card', list_kind => 'BINGO')`,
  );
  return card.id;
}

async function cells(tx: Tx, list: string) {
  const rows = await tx.query<{ igdb_id: number; cell: number }>(
    "select igdb_id, cell from public.game_list_items where list_id = $1 order by cell",
    [list],
  );
  return rows.map((row) => [Number(row.igdb_id), row.cell]);
}

const add = (tx: Tx, list: string, game: number) =>
  tx.query<{ id: string; cell: number }>(
    `select id, cell from public.add_game_to_list(target_list => $1, game_id => $2, game_slug => $3)`,
    [list, game, `game-${game}`],
  );

test(
  "a bingo card keeps one game a cell and the centre free, at the table",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "cardtable" });
      const card = await makeCard(tx, owner);
      const [shelf] = await tx.query<{ id: string }>(
        `select id from public.create_game_list(list_name => 'Shelf')`,
      );
      const insert = (list: string, game: number, cell: number | null) =>
        tx.attempt(
          `insert into public.game_list_items (list_id, igdb_id, game_slug, cell) values ($1, $2, 'x', $3)`,
          [list, game, cell],
        );

      assert.equal(
        await insert(card, 1, null),
        "22023",
        "a card's game without a cell",
      );
      for (const cell of [12, 25, -1])
        assert.equal(await insert(card, 1, cell), "23514", `cell ${cell}`);
      assert.equal(await insert(card, 1, 0), null);
      assert.equal(await insert(card, 2, 0), "23505", "two games in one cell");
      assert.equal(await insert(card, 1, 1), "23505", "one game in two cells");
      assert.equal(
        await insert(shelf.id, 3, 4),
        "22023",
        "a collection's game in a cell",
      );
      assert.equal(await insert(shelf.id, 3, null), null);
      assert.equal(
        await tx.attempt(
          `update public.game_list_items set cell = 4 where list_id = $1`,
          [shelf.id],
        ),
        "22023",
      );
      assert.equal(
        await tx.attempt(
          `update public.game_list_items set cell = null where list_id = $1`,
          [card],
        ),
        "22023",
      );
      assert.equal(
        await tx.attempt(
          `update public.game_list_items set cell = 7 where list_id = $1`,
          [card],
        ),
        null,
        "the owner moves a game directly",
      );
      assert.deepEqual(await cells(tx, card), [[1, 7]]);
    });
  },
);

test(
  "the add-to-list picker fills a card's first free cell, up to 24 games",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "cardfiller" });
      const card = await makeCard(tx, owner);

      for (let game = 1; game <= 13; game++) await add(tx, card, game);
      assert.deepEqual(
        (await cells(tx, card)).map(([, cell]) => cell),
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13],
        "the centre was not skipped",
      );
      const [again] = await add(tx, card, 1);
      assert.equal(
        again.cell,
        0,
        "a game already on the card stays where it is",
      );

      for (let game = 14; game <= 24; game++) await add(tx, card, game);
      assert.equal((await cells(tx, card)).length, 24);
      assert.equal(
        await tx.attempt(
          `select public.add_game_to_list(target_list => $1, game_id => 25, game_slug => 'x')`,
          [card],
        ),
        "22023",
        "the 25th game",
      );
      const [present] = await add(tx, card, 24);
      assert.equal(
        present.cell,
        24,
        "a full card still answers for a game on it",
      );

      // The running build's reorder calls move `position` and never a cell,
      // and a removal frees its cell for the next game.
      const before = await cells(tx, card);
      const [fifth] = await tx.query<{ id: string }>(
        "select id from public.game_list_items where list_id = $1 and cell = 5",
        [card],
      );
      await tx.query(`select public.move_list_item($1, $2, 'top')`, [
        card,
        fifth.id,
      ]);
      await tx.query(`select public.place_list_item($1, $2, 20)`, [
        card,
        fifth.id,
      ]);
      assert.deepEqual(await cells(tx, card), before);
      await tx.query(`select public.remove_game_from_list($1, 6)`, [card]);
      const [next] = await add(tx, card, 99);
      assert.equal(next.cell, 5);
    });
  },
);

test(
  "add_game_to_bingo puts a game in the cell an editor chose",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "cardchooser" });
      const card = await makeCard(tx, owner);
      const [shelf] = await tx.query<{ id: string }>(
        `select id from public.create_game_list(list_name => 'Shelf')`,
      );
      const [board] = await tx.query<{ id: string }>(
        `select id from public.create_game_list(list_name => 'Board', list_kind => 'TIERLIST')`,
      );
      const choose = (list: string, game: number, cell: number | null) =>
        tx.attempt(
          `select public.add_game_to_bingo(target_list => $1, game_id => $2, game_slug => 'x', target_cell => $3)`,
          [list, game, cell],
        );
      const placed = async (game: number, cell: number | null) =>
        (
          await tx.query<{ cell: number }>(
            `select cell from public.add_game_to_bingo(target_list => $1, game_id => $2, game_slug => 'x', target_cell => $3)`,
            [card, game, cell],
          )
        )[0].cell;

      assert.equal(await placed(1, 7), 7);
      assert.equal(await choose(card, 2, 7), "23505", "a taken cell");
      for (const cell of [12, 25, -1])
        assert.equal(await choose(card, 2, cell), "22023", `cell ${cell}`);
      assert.equal(await placed(2, null), 0, "no cell is the first free one");
      assert.equal(
        await placed(1, 3),
        7,
        "a game already on the card stays where it is",
      );
      assert.equal(await choose(shelf.id, 3, 1), "22023", "a collection");
      assert.equal(await choose(board.id, 3, 1), "22023", "a tier list");

      for (let game = 3; game <= 24; game++) await placed(game, null);
      assert.equal(await choose(card, 25, null), "22023", "a full card");
      assert.equal(await choose(card, 25, 4), "23505", "a full card's cell");
    });
  },
);

test("the owner moves a card's games and swaps them", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "cardmover" });
    const stranger = await makeProfile(tx, { username: "cardstranger" });
    const card = await makeCard(tx, owner);
    const other = await makeCard(tx, owner);
    const [shelf] = await tx.query<{ id: string }>(
      `select id from public.create_game_list(list_name => 'Shelf')`,
    );
    const [a] = await add(tx, card, 1);
    await add(tx, card, 2);
    const [elsewhere] = await add(tx, other, 3);
    const [shelved] = await add(tx, shelf.id, 4);
    const place = (list: string, item: string, cell: number | null) =>
      tx.query<{ moved: boolean }>(
        `select public.place_bingo_cell(target_list => $1, item_id => $2, target_cell => $3) as moved`,
        [list, item, cell],
      );
    const attempt = (list: string, item: string, cell: number | null) =>
      tx.attempt(`select public.place_bingo_cell($1, $2, $3)`, [
        list,
        item,
        cell,
      ]);

    assert.deepEqual(
      await place(card, a.id, 5),
      [{ moved: true }],
      "to a free cell",
    );
    assert.deepEqual(await cells(tx, card), [
      [2, 1],
      [1, 5],
    ]);
    assert.deepEqual(
      await place(card, a.id, 1),
      [{ moved: true }],
      "onto another game",
    );
    assert.deepEqual(
      await cells(tx, card),
      [
        [1, 1],
        [2, 5],
      ],
      "the two swapped",
    );
    assert.deepEqual(
      await place(card, a.id, 1),
      [{ moved: false }],
      "where it already is",
    );

    for (const cell of [12, 25, -1, null])
      assert.equal(await attempt(card, a.id, cell), "22023", `cell ${cell}`);
    assert.equal(
      await attempt(card, elsewhere.id, 2),
      "P0002",
      "another card's game",
    );
    assert.equal(
      await attempt(card, "00000000-0000-4000-8000-000000000999", 2),
      "P0002",
    );
    assert.equal(
      await attempt(shelf.id, shelved.id, 2),
      "22023",
      "a collection",
    );

    await tx.become("authenticated", stranger);
    assert.equal(await attempt(card, a.id, 2), "42501");
    assert.equal(
      await tx.attempt(
        `update public.game_list_items set cell = 2 where id = $1`,
        [a.id],
      ),
      null,
      "an update the policies do not let through changes nothing",
    );
    await tx.become("anon");
    assert.equal(await attempt(card, a.id, 2), "42501");
    await tx.become("authenticated", owner);
    assert.deepEqual(await cells(tx, card), [
      [1, 1],
      [2, 5],
    ]);
  });
});
