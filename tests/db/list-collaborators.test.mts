import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";

/**
 * Shared lists: the owner invites people who edit the list's games with them.
 * A collaborator adds games, looks after their own picks (removing, marking
 * and annotating them) and arranges a tierlist; the order of a list, the
 * other people's picks and the list itself (name, visibility, deletion, who
 * collaborates) stay the owner's. Every write is checked in the database, so these run as
 * the real roles.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";
type Tx = Awaited<Parameters<Parameters<typeof withRollback>[0]>[0]>;

/**
 * Adding somebody is inviting them (0157), so a collaboration takes their
 * acceptance; back as `then` afterwards, as the test was.
 */
async function accept(
  tx: Tx,
  list: string,
  collaborator: string,
  then: string,
) {
  await tx.become("authenticated", collaborator);
  await tx.query("select public.accept_list_invitation($1)", [list]);
  await tx.become("authenticated", then);
}

async function setup(tx: Tx, visibility = "PUBLIC") {
  const owner = await makeProfile(tx, { username: "sharedowner" });
  const friend = await makeProfile(tx, { username: "sharedfriend" });
  const stranger = await makeProfile(tx, { username: "sharedstranger" });
  const [list] = await tx.query<{ id: string }>(
    `insert into public.game_lists (profile_id, name, visibility)
     values ($1, 'Congresso Games', $2) returning id`,
    [owner, visibility],
  );
  return { owner, friend, stranger, list: list.id };
}

test(
  "an invited collaborator adds games, credited to them",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend, list } = await setup(tx);
      await tx.become("authenticated", owner);
      await tx.query(
        "select public.add_list_collaborator($1, 'SharedFriend')",
        [list],
      );
      await accept(tx, list, friend, owner);
      await tx.become("authenticated", friend);
      const [item] = await tx.query<{ added_by: string }>(
        "select * from public.add_game_to_list(target_list => $1, game_id => 1942, game_slug => 'the-witcher-3')",
        [list],
      );
      assert.equal(item.added_by, friend, "credited to whoever added it");
      assert.equal(
        await tx.attempt("select public.remove_game_from_list($1, 1942)", [
          list,
        ]),
        null,
        "and can take it out again",
      );
    });
  },
);

test(
  "somebody who was not invited cannot touch the games",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { stranger, list } = await setup(tx);
      await tx.become("authenticated", stranger);
      assert.equal(
        await tx.attempt(
          "select public.add_game_to_list(target_list => $1, game_id => 1, game_slug => 'x')",
          [list],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt(
          "insert into public.game_list_items (list_id, igdb_id, game_slug) values ($1, 2, 'y')",
          [list],
        ),
        "42501",
      );
    });
  },
);

test("the list itself stays the owner's", { skip }, async () => {
  await withRollback(async (tx) => {
    const { owner, friend, stranger, list } = await setup(tx);
    await tx.become("authenticated", owner);
    await tx.query("select public.add_list_collaborator($1, 'sharedfriend')", [
      list,
    ]);
    await accept(tx, list, friend, owner);
    await tx.become("authenticated", friend);
    assert.notEqual(
      await tx.attempt(
        "select public.update_game_list(target_list => $1, list_name => 'Mine now')",
        [list],
      ),
      null,
      "cannot rename it",
    );
    await tx.attempt("select public.delete_game_list($1)", [list]);
    assert.equal(
      (await tx.query("select id from public.game_lists where id = $1", [list]))
        .length,
      1,
      "cannot delete it",
    );
    assert.equal(
      await tx.attempt(
        "select public.add_list_collaborator($1, 'sharedstranger')",
        [list],
      ),
      "42501",
      "cannot invite others",
    );
    assert.equal(
      await tx.attempt("select public.remove_list_collaborator($1, $2)", [
        list,
        stranger,
      ]),
      "42501",
      "cannot remove others",
    );
  });
});

test(
  "a collaborator sees a private list, and can leave it",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend, stranger, list } = await setup(tx, "PRIVATE");
      await tx.become("authenticated", stranger);
      assert.equal(
        (
          await tx.query("select id from public.game_lists where id = $1", [
            list,
          ])
        ).length,
        0,
        "private to everyone else",
      );
      await tx.become("authenticated", owner);
      await tx.query(
        "select public.add_list_collaborator($1, 'sharedfriend')",
        [list],
      );
      await accept(tx, list, friend, owner);
      await tx.become("authenticated", friend);
      assert.equal(
        (
          await tx.query("select id from public.game_lists where id = $1", [
            list,
          ])
        ).length,
        1,
      );
      await tx.query("select public.remove_list_collaborator($1, $2)", [
        list,
        friend,
      ]);
      assert.equal(
        await tx.attempt(
          "select public.add_game_to_list(target_list => $1, game_id => 3, game_slug => 'z')",
          [list],
        ),
        "42501",
        "gone after leaving",
      );
    });
  },
);

test(
  "nobody blocked, nobody twice, never the owner, at most twenty",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend, list } = await setup(tx);
      await tx.query(
        "insert into public.blocks (blocker_id, blocked_id) values ($1, $2)",
        [friend, owner],
      );
      await tx.become("authenticated", owner);
      assert.equal(
        await tx.attempt(
          "select public.add_list_collaborator($1, 'sharedfriend')",
          [list],
        ),
        "P0002",
        "a blocked account is not found",
      );
      assert.equal(
        await tx.attempt(
          "select public.add_list_collaborator($1, 'sharedowner')",
          [list],
        ),
        "22023",
      );
      await tx.query("reset role");
      const others: string[] = [];
      for (let index = 0; index < 20; index++)
        others.push(await makeProfile(tx, { username: `sharedmany${index}` }));
      await tx.become("authenticated", owner);
      for (let index = 0; index < 20; index++)
        await tx.query("select public.add_list_collaborator($1, $2)", [
          list,
          `sharedmany${index}`,
        ]);
      await tx.query("select public.add_list_collaborator($1, 'sharedmany0')", [
        list,
      ]);
      await tx.query("reset role");
      const extra = await makeProfile(tx, { username: "sharedextra" });
      assert(extra);
      await tx.become("authenticated", owner);
      assert.equal(
        await tx.attempt(
          "select public.add_list_collaborator($1, 'sharedextra')",
          [list],
        ),
        "22023",
        "the twenty-first is refused",
      );
    });
  },
);

test("a collaborator's pick stays on a shared tierlist", { skip }, async () => {
  await withRollback(async (tx) => {
    const { owner, friend } = await setup(tx);
    const [board] = await tx.query<{ id: string }>(
      `insert into public.game_lists (profile_id, name, visibility, kind)
       values ($1, 'Shared tiers', 'PUBLIC', 'TIERLIST') returning id`,
      [owner],
    );
    await tx.query(
      `insert into public.user_games (profile_id, igdb_id, game_slug) values ($1, 7346, 'zelda-botw')`,
      [friend],
    );
    await tx.become("authenticated", owner);
    await tx.query("select public.add_list_collaborator($1, 'sharedfriend')", [
      board.id,
    ]);
    await accept(tx, board.id, friend, owner);
    await tx.become("authenticated", friend);
    const tier = "00000000-0000-4000-8000-000000000001";
    await tx.query("select public.save_tierlist($1, $2::jsonb, $3::jsonb)", [
      board.id,
      JSON.stringify([{ id: tier, label: "S", color: "#ff0000", position: 0 }]),
      JSON.stringify([
        { tier_id: tier, igdb_id: 7346, game_slug: "zelda-botw", position: 0 },
      ]),
    ]);
    await tx.become("anon");
    const live = await tx.query<{ tierlist_live_ids: number }>(
      "select * from public.tierlist_live_ids($1)",
      [board.id],
    );
    assert.deepEqual(
      live.map((row) => Number(Object.values(row)[0])),
      [7346],
      "a game only the collaborator owns is still on the board",
    );
  });
});

// The board shows the games in the owner's and every collaborator's
// libraries, and save_tierlist used to keep only the saver's: whoever saved a
// shared board last silently dropped everybody else's picks.
test(
  "the owner's save keeps a collaborator's pick, which still follows the collaborator's library",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend } = await setup(tx);
      const [board] = await tx.query<{ id: string }>(
        `insert into public.game_lists (profile_id, name, visibility, kind)
         values ($1, 'Shared tiers', 'PUBLIC', 'TIERLIST') returning id`,
        [owner],
      );
      await tx.query(
        `insert into public.user_games (profile_id, igdb_id, game_slug) values ($1, 7346, 'zelda-botw')`,
        [friend],
      );
      await tx.become("authenticated", owner);
      await tx.query(
        "select public.add_list_collaborator($1, 'sharedfriend')",
        [board.id],
      );
      await accept(tx, board.id, friend, owner);
      const tier = "00000000-0000-4000-8000-000000000001";
      await tx.query("select public.save_tierlist($1, $2::jsonb, $3::jsonb)", [
        board.id,
        JSON.stringify([
          { id: tier, label: "S", color: "#ff0000", position: 0 },
        ]),
        JSON.stringify([
          {
            tier_id: tier,
            igdb_id: 7346,
            game_slug: "zelda-botw",
            position: 0,
          },
        ]),
      ]);
      const live = async () =>
        (
          await tx.query<{ igdb_id: number }>(
            "select public.tierlist_live_ids(target_list => $1) as igdb_id",
            [board.id],
          )
        ).map((row) => Number(row.igdb_id));
      assert.deepEqual(
        await live(),
        [7346],
        "the owner's save dropped the collaborator's pick",
      );

      // A library pick, not a catalogue one: it leaves the board with the
      // collaborator's copy of the game.
      await tx.query("reset role");
      await tx.query("select set_config('uloggd.profile_id', '', true)");
      await tx.query(
        "delete from public.user_games where profile_id = $1 and igdb_id = 7346",
        [friend],
      );
      await tx.become("anon");
      assert.deepEqual(await live(), []);
    });
  },
);

test(
  "a collaborator fills a bingo card with the owner, and the cells stay the owner's",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend, stranger } = await setup(tx);
      await tx.become("authenticated", owner);
      const [card] = await tx.query<{ id: string }>(
        `select id from public.create_game_list(list_name => 'Shared card', list_kind => 'BINGO')`,
      );
      await tx.query(
        "select public.add_list_collaborator($1, 'sharedfriend')",
        [card.id],
      );
      await accept(tx, card.id, friend, owner);

      await tx.become("authenticated", friend);
      const [first] = await tx.query<{
        id: string;
        cell: number;
        added_by: string;
      }>(
        "select * from public.add_game_to_list(target_list => $1, game_id => 1, game_slug => 'one')",
        [card.id],
      );
      assert.equal(first.cell, 0, "into the first free cell");
      assert.equal(first.added_by, friend);
      const [chosen] = await tx.query<{ cell: number }>(
        "select * from public.add_game_to_bingo(target_list => $1, game_id => 2, game_slug => 'two', target_cell => 9)",
        [card.id],
      );
      assert.equal(chosen.cell, 9, "into the cell they chose");
      assert.equal(
        await tx.attempt(
          "insert into public.game_list_items (list_id, igdb_id, game_slug) values ($1, 3, 'three')",
          [card.id],
        ),
        "22023",
        "a direct write follows the card's rules too",
      );

      assert.equal(
        await tx.attempt("select public.place_bingo_cell($1, $2, 3)", [
          card.id,
          first.id,
        ]),
        "42501",
        "moving games is the owner's",
      );
      assert.equal(
        await tx.attempt(
          "update public.game_list_items set cell = 3 where id = $1",
          [first.id],
        ),
        "42501",
        "even their own pick, directly",
      );

      for (const role of ["stranger", "anon"] as const) {
        if (role === "anon") await tx.become("anon");
        else await tx.become("authenticated", stranger);
        for (const sql of [
          "select public.add_game_to_list(target_list => $1, game_id => 4, game_slug => 'x')",
          "select public.add_game_to_bingo(target_list => $1, game_id => 4, game_slug => 'x', target_cell => 4)",
          "select public.place_bingo_cell($1, $2, 4)",
        ])
          assert.equal(
            await tx.attempt(
              sql,
              sql.includes("$2") ? [card.id, first.id] : [card.id],
            ),
            "42501",
            `${role}: ${sql}`,
          );
      }

      await tx.become("authenticated", owner);
      const [moved] = await tx.query<{ moved: boolean }>(
        "select public.place_bingo_cell($1, $2, 3) as moved",
        [card.id, first.id],
      );
      assert.equal(moved.moved, true, "the owner moves anybody's pick");
    });
  },
);

test(
  "being added notifies the person once, and removal takes it back",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend, list } = await setup(tx);
      await tx.become("authenticated", owner);
      // Adding is inviting since 0157: one notice, however often it is sent.
      await tx.query(
        "select public.add_list_collaborator($1, 'sharedfriend')",
        [list],
      );
      await tx.query(
        "select public.add_list_collaborator($1, 'sharedfriend')",
        [list],
      );
      await tx.become("authenticated", friend);
      const invited = await tx.query<{
        actor_id: string;
        target_id: string;
        target_title: string;
      }>(
        "select actor_id, target_id, target_title from public.notifications where kind = 'list_invitation'",
      );
      assert.deepEqual(invited, [
        { actor_id: owner, target_id: list, target_title: "Congresso Games" },
      ]);
      assert.equal(
        (
          await tx.query(
            "select 1 from public.notifications where kind = 'list_collaborator'",
          )
        ).length,
        0,
        "nobody is added without accepting",
      );
      // Adding somebody who already collaborates answers the collaboration.
      await accept(tx, list, friend, owner);
      const [again] = await tx.query<{ profile_id: string | null }>(
        "select (public.add_list_collaborator($1, 'sharedfriend')).profile_id",
        [list],
      );
      assert.equal(again.profile_id, friend);
      await tx.become("authenticated", friend);
      assert.equal(
        (
          await tx.query(
            "select 1 from public.notifications where kind = 'list_invitation'",
          )
        ).length,
        0,
        "accepting takes the invitation's notice",
      );

      // A collaboration from before 0155, added directly, kept the notice
      // it was given; removing it takes that back.
      await tx.query("reset role");
      await tx.query(
        "delete from public.list_collaborators where list_id = $1 and profile_id = $2",
        [list, friend],
      );
      await tx.query(
        "insert into public.list_collaborators (list_id, profile_id, added_by) values ($1, $2, $3)",
        [list, friend, owner],
      );
      await tx.become("authenticated", friend);
      assert.deepEqual(
        await tx.query(
          "select actor_id, target_id, target_title from public.notifications where kind = 'list_collaborator'",
        ),
        [{ actor_id: owner, target_id: list, target_title: "Congresso Games" }],
      );
      await tx.query("select public.remove_list_collaborator($1, $2)", [
        list,
        friend,
      ]);
      const after = await tx.query(
        "select 1 from public.notifications where kind = 'list_collaborator'",
      );
      assert.equal(after.length, 0);
    });
  },
);

test(
  "a collaborator looks after their own picks, and the order is the owner's",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { owner, friend, list } = await setup(tx);
      await tx.become("authenticated", owner);
      await tx.query(
        "select public.add_list_collaborator($1, 'sharedfriend')",
        [list],
      );
      await accept(tx, list, friend, owner);
      const [ownerPick] = await tx.query<{ id: string }>(
        "select * from public.add_game_to_list(target_list => $1, game_id => 10, game_slug => 'owner-pick')",
        [list],
      );
      await tx.become("authenticated", friend);
      const [friendPick] = await tx.query<{ id: string }>(
        "select * from public.add_game_to_list(target_list => $1, game_id => 20, game_slug => 'friend-pick')",
        [list],
      );

      assert.equal(
        await tx.attempt("select public.set_list_item_note($1, $2, 'mine')", [
          list,
          friendPick.id,
        ]),
        null,
        "notes their own pick",
      );
      assert.equal(
        await tx.attempt("select public.set_list_item_mark($1, $2, 'DIM')", [
          list,
          friendPick.id,
        ]),
        null,
        "marks their own pick",
      );
      for (const [sql, args, what] of [
        ["select public.remove_game_from_list($1, 10)", [list], "remove"],
        [
          "select public.set_list_item_note($1, $2, 'x')",
          [list, ownerPick.id],
          "annotate",
        ],
        [
          "select public.set_list_item_mark($1, $2, 'DIM')",
          [list, ownerPick.id],
          "mark",
        ],
        [
          "select public.move_list_item($1, $2, 'top')",
          [list, friendPick.id],
          "reorder",
        ],
        [
          "select public.place_list_item($1, $2, 0)",
          [list, friendPick.id],
          "place",
        ],
        [
          "update public.game_list_items set note = 'x' where id = $1",
          [ownerPick.id],
          "write directly to",
        ],
      ] as const)
        await tx
          .attempt(sql, [...args])
          .then((code) =>
            code === null && what === "write directly to"
              ? undefined
              : assert.notEqual(code, null, `cannot ${what} the owner's pick`),
          );
      const [untouched] = await tx.query<{ note: string | null }>(
        "select note from public.game_list_items where id = $1",
        [ownerPick.id],
      );
      assert.equal(untouched.note, null, "the owner's pick is untouched");

      await tx.become("authenticated", owner);
      assert.equal(
        await tx.attempt("select public.move_list_item($1, $2, 'top')", [
          list,
          friendPick.id,
        ]),
        null,
        "the owner reorders",
      );
      assert.equal(
        await tx.attempt("select public.remove_game_from_list($1, 20)", [list]),
        null,
        "and removes anybody's pick",
      );
    });
  },
);
