import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * A tier list's board has a revision (0157), so two editors saving it from
 * the same starting point cannot overwrite each other unnoticed: the second
 * save names the revision it read, finds the board moved on, and changes
 * nothing. Run as the real roles.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const tierId = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const ROWS = [1, 2, 3, 4, 5].map((n) => ({
  id: tierId(n),
  label: `T${n}`,
  color: "#8b949e",
  position: n - 1,
}));

function board(games: number[], rows = ROWS) {
  return [
    JSON.stringify(rows),
    JSON.stringify(
      games.map((game, index) => ({
        tier_id: rows[0].id,
        igdb_id: game,
        game_slug: `game-${game}`,
        position: index,
      })),
    ),
  ];
}

async function makeBoard(tx: Tx, owner: string, shape = "ROWS") {
  await tx.query("reset role");
  const [list] = await tx.query<{ id: string }>(
    `insert into public.game_lists (profile_id, name, visibility, kind, tier_shape)
     values ($1, 'Quadro', 'PUBLIC', 'TIERLIST', $2) returning id`,
    [owner, shape],
  );
  return list.id;
}

async function revision(tx: Tx, list: string) {
  await tx.query("reset role");
  const [row] = await tx.query<{ board_revision: string }>(
    "select board_revision from public.game_lists where id = $1",
    [list],
  );
  return Number(row.board_revision);
}

async function games(tx: Tx, list: string) {
  await tx.query("reset role");
  const rows = await tx.query<{ igdb_id: number }>(
    "select igdb_id from public.tierlist_items where list_id = $1 order by igdb_id",
    [list],
  );
  return rows.map((row) => Number(row.igdb_id));
}

function saveAt(
  tx: Tx,
  list: string,
  gamesOnBoard: number[],
  at: number | null,
) {
  return tx.query<{ revision: string }>(
    "select public.save_tierlist_at($1, $2::jsonb, $3::jsonb, $4) as revision",
    [list, ...board(gamesOnBoard), at],
  );
}

function attemptAt(
  tx: Tx,
  list: string,
  gamesOnBoard: number[],
  at: number | null,
) {
  return tx.attempt(
    "select public.save_tierlist_at($1, $2::jsonb, $3::jsonb, $4)",
    [list, ...board(gamesOnBoard), at],
  );
}

test(
  "a save at the board's revision moves it on by one",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "revowner" });
      const list = await makeBoard(tx, owner);
      assert.equal(await revision(tx, list), 0, "a new board starts at 0");
      await tx.become("authenticated", owner);
      const [first] = await saveAt(tx, list, [1, 2], 0);
      assert.equal(Number(first.revision), 1);
      await tx.become("authenticated", owner);
      const [second] = await saveAt(tx, list, [1, 2, 3], 1);
      assert.equal(Number(second.revision), 2);
      assert.deepEqual(await games(tx, list), [1, 2, 3]);
    });
  },
);

test(
  "two editors from the same revision: the second changes nothing",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "revowner2" });
      const friend = await makeProfile(tx, { username: "revfriend2" });
      const list = await makeBoard(tx, owner);
      await tx.query(
        "insert into public.list_collaborators (list_id, profile_id, added_by, accepted_at) values ($1, $2, $3, now())",
        [list, friend, owner],
      );
      // Both opened the editor at revision 0; the friend saves first.
      await tx.become("authenticated", friend);
      await saveAt(tx, list, [10, 11], 0);
      await tx.become("authenticated", owner);
      assert.equal(
        await attemptAt(tx, list, [99], 0),
        "40001",
        "the board changed",
      );
      assert.deepEqual(
        await games(tx, list),
        [10, 11],
        "the friend's board stands",
      );
      assert.equal(await revision(tx, list), 1, "and its revision too");

      // The refusal says where the board is now.
      await tx.become("authenticated", owner);
      const hint = await tx
        .query("select public.save_tierlist_at($1, $2::jsonb, $3::jsonb, 0)", [
          list,
          ...board([99]),
        ])
        .then(
          () => null,
          (error: { hint?: string }) => error.hint ?? null,
        );
      assert.equal(hint, "1");
    });
  },
);

test(
  "with no revision the save goes through, as before",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "revowner3" });
      const list = await makeBoard(tx, owner);
      await tx.become("authenticated", owner);
      await saveAt(tx, list, [1], 0);
      await tx.become("authenticated", owner);
      const [saved] = await saveAt(tx, list, [2], null);
      assert.equal(Number(saved.revision), 2);
      assert.deepEqual(await games(tx, list), [2]);
    });
  },
);

test(
  "the build still serving keeps saving with save_tierlist, and moves the revision",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "revowner4" });
      const list = await makeBoard(tx, owner);
      await tx.become("authenticated", owner);
      // As src/app/api/v1/lists/[id]/tiers/route.ts called it before 0157.
      await tx.query(
        `select public.save_tierlist(
           target_list => $1, tiers => $2::jsonb, items => $3::jsonb)`,
        [list, ...board([5, 6])],
      );
      assert.deepEqual(await games(tx, list), [5, 6]);
      assert.equal(await revision(tx, list), 1);
      // So an editor of the new build that read revision 0 is told.
      await tx.become("authenticated", owner);
      assert.equal(await attemptAt(tx, list, [7], 0), "40001");
      assert.deepEqual(await games(tx, list), [5, 6]);
    });
  },
);

test(
  "only editors save, and a refused board keeps its revision",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "revowner5" });
      const stranger = await makeProfile(tx, { username: "revstranger5" });
      const list = await makeBoard(tx, owner);
      const pyramid = await makeBoard(tx, owner, "PYRAMID");
      await tx.become("authenticated", stranger);
      assert.equal(await attemptAt(tx, list, [1], 0), "42501");
      await tx.become("anon");
      assert.equal(await attemptAt(tx, list, [1], 0), "42501");

      await tx.become("authenticated", owner);
      assert.equal(
        await attemptAt(tx, pyramid, [1, 2], 0),
        "22023",
        "a pyramid's first row holds one game",
      );
      assert.equal(await revision(tx, pyramid), 0);
      await tx.become("authenticated", owner);
      assert.equal(await attemptAt(tx, pyramid, [1], 0), null);
      assert.equal(await revision(tx, pyramid), 1, "pyramids count too");

      await tx.query("reset role");
      const [collection] = await tx.query<{ id: string }>(
        "insert into public.game_lists (profile_id, name) values ($1, 'Coleção') returning id",
        [owner],
      );
      await tx.become("authenticated", owner);
      assert.equal(
        await attemptAt(tx, collection.id, [], 0),
        "22023",
        "not a tier list",
      );
    });
  },
);
