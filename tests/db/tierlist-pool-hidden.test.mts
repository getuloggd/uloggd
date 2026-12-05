import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * An editor takes games out of their own pool on one tierlist (0149).
 *
 * The rows are private to the editor who wrote them; only an editor of the
 * board (its owner, or a collaborator) writes them, and only on a tierlist.
 * Deleting the board or the account takes them along.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function makeList(tx: Tx, owner: string, kind = "TIERLIST") {
  await tx.become("authenticated", owner);
  const [list] = await tx.query<{ id: string }>(
    `select id from public.create_game_list(
       list_name => 'Board', list_visibility => 'PUBLIC'::public."Visibility", list_kind => $1)`,
    [kind],
  );
  return list.id;
}

const hide = (tx: Tx, list: string, profile: string, game: number) =>
  tx.attempt(
    "insert into public.tierlist_pool_hidden (list_id, profile_id, igdb_id) values ($1, $2, $3)",
    [list, profile, game],
  );

async function seen(tx: Tx) {
  const rows = await tx.query<{ igdb_id: number }>(
    "select igdb_id from public.tierlist_pool_hidden order by igdb_id",
  );
  return rows.map((row) => row.igdb_id);
}

test(
  "the owner sets games aside on their board, and nobody else reads them",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "poolowner" });
      const other = await makeProfile(tx, { username: "poolother" });
      const board = await makeList(tx, owner);

      assert.equal(await hide(tx, board, owner, 501), null);
      assert.equal(await hide(tx, board, owner, 502), null);
      assert.deepEqual(await seen(tx), [501, 502]);
      // Twice is the primary key's refusal, which the route's ON CONFLICT
      // turns into nothing.
      assert.equal(await hide(tx, board, owner, 501), "23505");

      await tx.become("authenticated", other);
      assert.deepEqual(await seen(tx), []);
      // Not their board, and never in somebody else's name.
      assert.equal(await hide(tx, board, other, 503), "42501");
      assert.equal(await hide(tx, board, owner, 503), "42501");
      await tx.query(
        "delete from public.tierlist_pool_hidden where list_id = $1",
        [board],
      );

      await tx.become("authenticated", owner);
      assert.deepEqual(await seen(tx), [501, 502]);
      await tx.query(
        "delete from public.tierlist_pool_hidden where list_id = $1 and igdb_id = 502",
        [board],
      );
      assert.deepEqual(await seen(tx), [501]);

      await tx.become("anon");
      assert.equal(
        await tx.attempt("select 1 from public.tierlist_pool_hidden"),
        "42501",
      );
    });
  },
);

test(
  "only a tierlist has a pool, and a collaborator keeps their own",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "poolowner2" });
      const helper = await makeProfile(tx, { username: "poolhelper" });
      const collection = await makeList(tx, owner, "COLLECTION");
      assert.equal(await hide(tx, collection, owner, 601), "42501");

      const board = await makeList(tx, owner);
      await tx.query("reset role");
      await tx.query(
        "insert into public.list_collaborators (list_id, profile_id) values ($1, $2)",
        [board, helper],
      );
      await tx.become("authenticated", helper);
      assert.equal(await hide(tx, board, helper, 602), null);
      assert.deepEqual(await seen(tx), [602]);
      await tx.become("authenticated", owner);
      assert.deepEqual(await seen(tx), []);
    });
  },
);

test("deleting the board takes its rows along", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "poolowner3" });
    const board = await makeList(tx, owner);
    assert.equal(await hide(tx, board, owner, 701), null);
    await tx.query("delete from public.game_lists where id = $1", [board]);
    assert.deepEqual(await seen(tx), []);
  });
});
