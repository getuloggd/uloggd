import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";

/**
 * Roles on a shared list (0159): a CONTRIBUTOR keeps exactly the rights of
 * 0113 (add games, look after their own picks), an EDITOR also sets the
 * order, moves a card's cells and looks after every game, and the list
 * itself stays the owner's. A collaborator who leaves tells the owner. Run
 * as the real roles, with the calls the previous build makes.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";
type Tx = Awaited<Parameters<Parameters<typeof withRollback>[0]>[0]>;

async function setup(tx: Tx, kind = "COLLECTION") {
  const owner = await makeProfile(tx, { username: "roleowner" });
  const editor = await makeProfile(tx, { username: "roleeditor" });
  const helper = await makeProfile(tx, { username: "rolehelper" });
  const stranger = await makeProfile(tx, { username: "rolestranger" });
  await tx.become("authenticated", owner);
  const [list] = await tx.query<{ id: string }>(
    `select id from public.create_game_list(list_name => 'Lista da turma', list_kind => $1)`,
    [kind],
  );
  return { owner, editor, helper, stranger, list: list.id };
}

async function inviteAs(
  tx: Tx,
  owner: string,
  list: string,
  username: string,
  role: string | null,
) {
  await tx.become("authenticated", owner);
  return tx.attempt(
    "select public.invite_list_collaborator_as(target_list => $1, collaborator_username => $2, invited_role => $3)",
    [list, username, role],
  );
}

async function join(
  tx: Tx,
  owner: string,
  list: string,
  username: string,
  person: string,
  role: string | null,
) {
  assert.equal(await inviteAs(tx, owner, list, username, role), null);
  await tx.become("authenticated", person);
  await tx.query("select public.accept_list_invitation($1)", [list]);
}

async function roleOf(tx: Tx, table: string, list: string, profile: string) {
  await tx.query("reset role");
  const [row] = await tx.query<{ role: string }>(
    `select role from public.${table} where list_id = $1 and profile_id = $2`,
    [list, profile],
  );
  return row?.role ?? null;
}

async function add(tx: Tx, person: string, list: string, game: number) {
  await tx.become("authenticated", person);
  const [item] = await tx.query<{ id: string }>(
    "select id from public.add_game_to_list(target_list => $1, game_id => $2, game_slug => 'g')",
    [list, game],
  );
  return item.id;
}

async function order(tx: Tx, list: string) {
  await tx.query("reset role");
  const rows = await tx.query<{ igdb_id: number }>(
    "select igdb_id from public.game_list_items where list_id = $1 order by position",
    [list],
  );
  return rows.map((row) => Number(row.igdb_id));
}

async function notices(tx: Tx, recipient: string, kind: string, list: string) {
  await tx.query("reset role");
  return tx.query<{ actor_id: string; target_title: string }>(
    "select actor_id, target_title from public.notifications where recipient_id = $1 and kind = $2 and target_id = $3",
    [recipient, kind, list],
  );
}

// The calls src/app/api/v1/lists/[id]/items/[item_id]/route.ts makes, in
// both builds.
const MOVE =
  "select public.move_list_item(target_list => $1, item_id => $2, direction => $3)";
const PLACE =
  "select public.place_list_item(target_list => $1, item_id => $2, new_position => $3)";
const NOTE =
  "select public.set_list_item_note(target_list => $1, item_id => $2, item_note => $3)";
const MARK =
  "select public.set_list_item_mark(target_list => $1, item_id => $2, mode => 'DIM')";
const REMOVE =
  "select public.remove_game_from_list(target_list => $1, game_id => $2)";
const CELL =
  "select public.place_bingo_cell(target_list => $1, item_id => $2, target_cell => $3)";

test(
  "a collaboration is a CONTRIBUTOR unless the invitation says otherwise",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, editor, helper, list } = await setup(tx);
      // The previous build's call: no role.
      await tx.become("authenticated", owner);
      assert.equal(
        await tx.attempt("select public.invite_list_collaborator($1, $2)", [
          list,
          "rolehelper",
        ]),
        null,
      );
      assert.equal(
        await roleOf(tx, "list_invitations", list, helper),
        "CONTRIBUTOR",
      );
      await tx.become("authenticated", helper);
      await tx.query("select public.accept_list_invitation($1)", [list]);
      assert.equal(
        await roleOf(tx, "list_collaborators", list, helper),
        "CONTRIBUTOR",
      );

      await join(tx, owner, list, "roleeditor", editor, "EDITOR");
      assert.equal(
        await roleOf(tx, "list_collaborators", list, editor),
        "EDITOR",
      );
    });
  },
);

test(
  "inviting again changes the role of the invitation that stands, once notified",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, editor, list } = await setup(tx);
      assert.equal(
        await inviteAs(tx, owner, list, "roleeditor", "CONTRIBUTOR"),
        null,
      );
      assert.equal(
        await inviteAs(tx, owner, list, "roleeditor", "EDITOR"),
        null,
      );
      assert.equal(
        await roleOf(tx, "list_invitations", list, editor),
        "EDITOR",
      );
      // The previous build inviting again keeps the role that stands.
      await tx.become("authenticated", owner);
      await tx.query("select public.invite_list_collaborator($1, $2)", [
        list,
        "roleeditor",
      ]);
      assert.equal(
        await roleOf(tx, "list_invitations", list, editor),
        "EDITOR",
      );
      assert.equal(
        (await notices(tx, editor, "list_invitation", list)).length,
        1,
      );

      assert.equal(
        await inviteAs(tx, owner, list, "roleeditor", "OWNER"),
        "22023",
      );
      assert.equal(
        await inviteAs(tx, owner, list, "roleeditor", "editor"),
        "22023",
      );
    });
  },
);

test(
  "only the owner gives a role, and only to a collaborator",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, editor, helper, stranger, list } = await setup(tx);
      await join(tx, owner, list, "roleeditor", editor, "EDITOR");
      await join(tx, owner, list, "rolehelper", helper, null);
      const SET =
        "select public.set_list_collaborator_role(target_list => $1, collaborator => $2, collaborator_role => $3)";

      for (const person of [editor, helper, stranger]) {
        await tx.become("authenticated", person);
        assert.equal(await tx.attempt(SET, [list, helper, "EDITOR"]), "42501");
      }
      await tx.become("anon");
      assert.equal(await tx.attempt(SET, [list, helper, "EDITOR"]), "42501");
      assert.equal(
        await roleOf(tx, "list_collaborators", list, helper),
        "CONTRIBUTOR",
      );

      await tx.become("authenticated", owner);
      assert.equal(await tx.attempt(SET, [list, helper, "EDITOR"]), null);
      assert.equal(
        await roleOf(tx, "list_collaborators", list, helper),
        "EDITOR",
      );
      await tx.become("authenticated", owner);
      assert.equal(await tx.attempt(SET, [list, editor, "CONTRIBUTOR"]), null);
      assert.equal(
        await roleOf(tx, "list_collaborators", list, editor),
        "CONTRIBUTOR",
      );
      await tx.become("authenticated", owner);
      assert.equal(await tx.attempt(SET, [list, stranger, "EDITOR"]), "P0002");
      assert.equal(await tx.attempt(SET, [list, helper, "OWNER"]), "22023");
      assert.equal(await tx.attempt(SET, [list, helper, null]), "22023");
      // Collaborators still cannot invite, whatever their role (plan, P8).
      await tx.query("reset role");
      await tx.query(
        "update public.list_collaborators set role = 'EDITOR' where list_id = $1",
        [list],
      );
      assert.equal(
        await inviteAs(tx, editor, list, "rolestranger", null),
        "42501",
      );
    });
  },
);

test(
  "a CONTRIBUTOR keeps 0113's rights, an EDITOR sets the order and looks after every game",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, editor, helper, list } = await setup(tx);
      await join(tx, owner, list, "roleeditor", editor, "EDITOR");
      await join(tx, owner, list, "rolehelper", helper, "CONTRIBUTOR");
      const first = await add(tx, owner, list, 101);
      const second = await add(tx, owner, list, 102);
      const helpers = await add(tx, helper, list, 103);
      assert.deepEqual(await order(tx, list), [101, 102, 103]);

      await tx.become("authenticated", helper);
      assert.equal(await tx.attempt(MOVE, [list, second, "up"]), "42501");
      assert.equal(await tx.attempt(MOVE, [list, helpers, "top"]), "42501");
      assert.equal(await tx.attempt(PLACE, [list, helpers, 0]), "42501");
      assert.equal(await tx.attempt(NOTE, [list, first, "não"]), "42501");
      assert.equal(await tx.attempt(MARK, [list, first]), "42501");
      assert.equal(await tx.attempt(REMOVE, [list, 101]), "42501");
      assert.equal(await tx.attempt(NOTE, [list, helpers, "minha"]), null);
      assert.equal(await tx.attempt(MARK, [list, helpers]), null);
      assert.deepEqual(await order(tx, list), [101, 102, 103]);

      await tx.become("authenticated", editor);
      assert.equal(await tx.attempt(MOVE, [list, second, "up"]), null);
      assert.deepEqual(await order(tx, list), [102, 101, 103]);
      await tx.become("authenticated", editor);
      assert.equal(await tx.attempt(PLACE, [list, helpers, 0]), null);
      assert.deepEqual(await order(tx, list), [103, 102, 101]);
      await tx.become("authenticated", editor);
      assert.equal(await tx.attempt(NOTE, [list, first, "do editor"]), null);
      assert.equal(await tx.attempt(MARK, [list, helpers]), null);
      assert.equal(await tx.attempt(REMOVE, [list, 101]), null);
      assert.deepEqual(await order(tx, list), [103, 102]);

      // The list itself stays the owner's.
      await tx.become("authenticated", editor);
      await tx.query(
        "update public.game_lists set name = 'Minha agora' where id = $1",
        [list],
      );
      assert.equal(
        await tx.attempt(
          "delete from public.game_lists where id = $1 returning id",
          [list],
        ),
        null,
      );
      await tx.query("reset role");
      const [row] = await tx.query<{ name: string }>(
        "select name from public.game_lists where id = $1",
        [list],
      );
      assert.equal(row.name, "Lista da turma");
      await tx.become("authenticated", editor);
      assert.equal(await tx.attempt(REMOVE, [list, 102]), null);
      await tx.become("authenticated", editor);
      assert.equal(
        await tx.attempt("select public.remove_list_collaborator($1, $2)", [
          list,
          helper,
        ]),
        "42501",
      );

      // Back to CONTRIBUTOR, the order is out of reach again.
      await tx.become("authenticated", owner);
      await tx.query(
        "select public.set_list_collaborator_role($1, $2, 'CONTRIBUTOR')",
        [list, editor],
      );
      await tx.become("authenticated", editor);
      assert.equal(await tx.attempt(MOVE, [list, helpers, "down"]), "42501");
    });
  },
);

test(
  "an EDITOR moves a card's cells, a CONTRIBUTOR does not",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, editor, helper, list } = await setup(tx, "BINGO");
      await join(tx, owner, list, "roleeditor", editor, "EDITOR");
      await join(tx, owner, list, "rolehelper", helper, null);
      const ownerGame = await add(tx, owner, list, 201);
      const helperGame = await add(tx, helper, list, 202);

      await tx.become("authenticated", helper);
      assert.equal(await tx.attempt(CELL, [list, helperGame, 20]), "42501");
      assert.equal(
        await tx.attempt(
          "update public.game_list_items set cell = 21 where id = $1",
          [helperGame],
        ),
        "42501",
        "the cell guard refuses a direct move too",
      );

      await tx.become("authenticated", editor);
      assert.equal(await tx.attempt(CELL, [list, ownerGame, 20]), null);
      await tx.become("authenticated", editor);
      assert.equal(
        await tx.attempt(CELL, [list, helperGame, 20]),
        null,
        "a swap",
      );
      await tx.query("reset role");
      const cells = await tx.query<{ id: string; cell: number }>(
        "select id, cell from public.game_list_items where list_id = $1",
        [list],
      );
      assert.equal(cells.find((row) => row.id === helperGame)?.cell, 20);
      assert.notEqual(cells.find((row) => row.id === ownerGame)?.cell, 20);
    });
  },
);

test(
  "every collaborator still arranges a tier list board",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, helper, list } = await setup(tx, "TIERLIST");
      await join(tx, owner, list, "rolehelper", helper, "CONTRIBUTOR");
      const rows = [1, 2, 3].map((n) => ({
        id: crypto.randomUUID(),
        label: `T${n}`,
        color: "#8b949e",
        position: n - 1,
      }));
      await tx.become("authenticated", helper);
      assert.equal(
        await tx.attempt(
          "select public.save_tierlist_at($1, $2::jsonb, $3::jsonb, null)",
          [
            list,
            JSON.stringify(rows),
            JSON.stringify([
              {
                tier_id: rows[0].id,
                igdb_id: 301,
                game_slug: "g",
                position: 0,
              },
            ]),
          ],
        ),
        null,
      );
    });
  },
);

test(
  "a collaborator who leaves tells the owner, and joining again takes it back",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, editor, helper, list } = await setup(tx);
      await join(tx, owner, list, "roleeditor", editor, "EDITOR");
      await join(tx, owner, list, "rolehelper", helper, null);
      const LEAVE = "select public.remove_list_collaborator($1, $2)";

      await tx.become("authenticated", helper);
      assert.equal(await tx.attempt(LEAVE, [list, helper]), null);
      const [left] = await notices(tx, owner, "list_collaborator_left", list);
      assert.equal(left?.actor_id, helper);
      assert.equal(left?.target_title, "Lista da turma");
      assert.equal(
        (await notices(tx, owner, "list_invitation_accepted", list)).filter(
          (notice) => notice.actor_id === helper,
        ).length,
        0,
        "the acceptance goes with the collaboration",
      );

      // Leaving twice, or a removal by the owner, tells nobody anything new.
      await tx.become("authenticated", helper);
      assert.equal(await tx.attempt(LEAVE, [list, helper]), null);
      await tx.become("authenticated", owner);
      assert.equal(await tx.attempt(LEAVE, [list, editor]), null);
      const all = await notices(tx, owner, "list_collaborator_left", list);
      assert.deepEqual(
        all.map((notice) => notice.actor_id),
        [helper],
      );
      await tx.query("reset role");
      const told = await tx.query(
        "select 1 from public.notifications where recipient_id = $1 and kind = 'list_collaborator_left'",
        [editor],
      );
      assert.equal(told.length, 0);

      await join(tx, owner, list, "rolehelper", helper, null);
      assert.equal(
        (await notices(tx, owner, "list_collaborator_left", list)).length,
        0,
      );

      await tx.become("authenticated", helper);
      await tx.query(LEAVE, [list, helper]);
      assert.equal(
        (await notices(tx, owner, "list_collaborator_left", list)).length,
        1,
      );
      await tx.become("authenticated", owner);
      await tx.query("delete from public.game_lists where id = $1", [list]);
      assert.equal(
        (await notices(tx, owner, "list_collaborator_left", list)).length,
        0,
        "a deleted list takes its notices",
      );
    });
  },
);

test(
  "a block clears the notice of a collaborator who left",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, helper, list } = await setup(tx);
      await join(tx, owner, list, "rolehelper", helper, null);
      await tx.become("authenticated", helper);
      await tx.query("select public.remove_list_collaborator($1, $2)", [
        list,
        helper,
      ]);
      assert.equal(
        (await notices(tx, owner, "list_collaborator_left", list)).length,
        1,
      );
      await tx.become("authenticated", owner);
      await tx.query("select public.block_profile($1)", [helper]);
      assert.equal(
        (await notices(tx, owner, "list_collaborator_left", list)).length,
        0,
      );
    });
  },
);
