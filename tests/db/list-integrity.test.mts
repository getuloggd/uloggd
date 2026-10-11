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
