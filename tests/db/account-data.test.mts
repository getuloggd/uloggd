import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";

/**
 * Export and erasure.
 *
 * The two operations where being wrong is not recoverable: an export that
 * leaks somebody else's rows cannot be un-downloaded, and a delete that takes
 * more than it was asked for cannot be undone. Both are checked against a
 * second account whose data must be untouched either way.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function seed(
  tx: Parameters<Parameters<typeof withRollback>[0]>[0],
  name: string,
) {
  const id = await makeProfile(tx, { username: name });
  await tx.query(
    `insert into public.user_games (profile_id, igdb_id, game_slug, status)
     select $1, i, 'g-' || i, 'PLAYING' from generate_series(1, 3) as i`,
    [id],
  );
  await tx.query(
    `insert into public.reviews (profile_id, igdb_id, game_slug, content)
     values ($1, 900, 'g-900', 'Mine.')`,
    [id],
  );
  return id;
}

test("an export contains only the caller's own rows", { skip }, async () => {
  await withRollback(async (tx) => {
    const mineId = await seed(tx, "exportmine");
    await seed(tx, "exportyours");

    await tx.become("authenticated", mineId);
    const [row] = await tx.query<{
      export_account_data: Record<string, unknown>;
    }>(`select public.export_account_data()`);
    await tx.query("reset role");

    const payload = row.export_account_data as {
      library: { profile_id: string }[];
      reviews: { profile_id: string }[];
      profile: { id: string };
    };
    assert.equal(
      payload.library.length,
      3,
      "the export is empty, so it proves nothing",
    );
    assert.equal(payload.reviews.length, 1);
    assert.equal(payload.profile.id, mineId);
    for (const item of [...payload.library, ...payload.reviews])
      assert.equal(
        item.profile_id,
        mineId,
        "the export contains another account's rows",
      );
  });
});

test("erasing a category leaves the others alone", { skip }, async () => {
  await withRollback(async (tx) => {
    const mineId = await seed(tx, "erasemine");
    const yoursId = await seed(tx, "eraseyours");

    await tx.become("authenticated", mineId);
    const [removed] = await tx.query<{ erase_account_data: string }>(
      `select public.erase_account_data('library')`,
    );
    await tx.query("reset role");

    const [mineLibrary] = await tx.query<{ n: string }>(
      `select count(*)::text as n from public.user_games where profile_id = $1`,
      [mineId],
    );
    const [mineReviews] = await tx.query<{ n: string }>(
      `select count(*)::text as n from public.reviews where profile_id = $1`,
      [mineId],
    );
    const [yourLibrary] = await tx.query<{ n: string }>(
      `select count(*)::text as n from public.user_games where profile_id = $1`,
      [yoursId],
    );

    assert.equal(
      Number(removed.erase_account_data),
      3,
      "the row count is wrong",
    );
    assert.equal(Number(mineLibrary.n), 0);
    assert.equal(
      Number(mineReviews.n),
      1,
      "clearing the library took the reviews with it",
    );
    assert.equal(
      Number(yourLibrary.n),
      3,
      "clearing one account's library cleared another's",
    );
  });
});

test("clearing journeys keeps the sessions", { skip }, async () => {
  await withRollback(async (tx) => {
    // Stated separately because it is a product decision, not a side effect: a
    // journey is a grouping, and deleting a grouping should not take a year of
    // logs with it.
    const mineId = await makeProfile(tx, { username: "erasejourney" });
    const [journey] = await tx.query<{ id: string }>(
      `insert into public.journeys (profile_id, igdb_id, game_slug, title)
       values ($1, 901, 'g-901', 'Run') returning id`,
      [mineId],
    );
    await tx.query(
      `insert into public.diary_entries (profile_id, igdb_id, game_slug, played_on, journey_id)
       values ($1, 901, 'g-901', current_date, $2)`,
      [mineId, journey.id],
    );

    await tx.become("authenticated", mineId);
    await tx.query(`select public.erase_account_data('journeys')`);
    await tx.query("reset role");

    const [sessions] = await tx.query<{ n: string; journey_id: string | null }>(
      `select count(*)::text as n, max(journey_id::text) as journey_id
         from public.diary_entries where profile_id = $1`,
      [mineId],
    );
    assert.equal(Number(sessions.n), 1, "the session went with the journey");
    assert.equal(
      sessions.journey_id,
      null,
      "the session still points at a gone journey",
    );
  });
});

test(
  "an unknown category is refused rather than ignored",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      // A silent no-op would tell someone their data was cleared when nothing
      // ran, which is the worst possible outcome for this particular button.
      const mineId = await makeProfile(tx, { username: "erasebogus" });
      await tx.become("authenticated", mineId);
      const refused = await tx.attempt(
        `select public.erase_account_data('profiles')`,
      );
      await tx.query("reset role");
      assert.equal(refused, "22023");
    });
  },
);

// `delete_own_account` is gone on purpose: the account deletes through the
// endpoint the General tab has always used, and two paths to the most
// destructive action means two places to keep correct forever.
test("neither function works signed out", { skip }, async () => {
  await withRollback(async (tx) => {
    await tx.become("anon");
    const exported = await tx.attempt(`select public.export_account_data()`);
    const erased = await tx.attempt(
      `select public.erase_account_data('library')`,
    );
    await tx.query("reset role");
    assert.equal(exported, "42501", "anon can call the export");
    assert.equal(erased, "42501");
  });
});

test(
  "clearing everything is every category in one call",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const mineId = await seed(tx, "eraseall");
      const yoursId = await seed(tx, "eraseallother");

      await tx.become("authenticated", mineId);
      const [removed] = await tx.query<{ erase_account_data: string }>(
        `select public.erase_account_data('everything')`,
      );
      await tx.query("reset role");

      const [mineLibrary] = await tx.query<{ n: string }>(
        `select count(*)::text as n from public.user_games where profile_id = $1`,
        [mineId],
      );
      const [mineReviews] = await tx.query<{ n: string }>(
        `select count(*)::text as n from public.reviews where profile_id = $1`,
        [mineId],
      );
      const [yourLibrary] = await tx.query<{ n: string }>(
        `select count(*)::text as n from public.user_games where profile_id = $1`,
        [yoursId],
      );

      assert.equal(
        Number(removed.erase_account_data),
        4,
        "three library rows and one review should be exactly four",
      );
      assert.equal(Number(mineLibrary.n), 0);
      assert.equal(Number(mineReviews.n), 0);
      assert.equal(
        Number(yourLibrary.n),
        3,
        "clearing my everything cleared somebody else's",
      );
    });
  },
);

/**
 * Lists used to arrive without their games, and copies, tier lists, awards
 * and likes not at all. Each is seeded for both accounts so the export has to
 * pick the caller's out, not merely include something.
 */
async function seedEverything(
  tx: Parameters<Parameters<typeof withRollback>[0]>[0],
  id: string,
) {
  await tx.query(
    `insert into public.library_entries
       (profile_id, igdb_id, game_slug, platform_id, platform_name, ownership)
     values ($1, 1, 'g-1', 6, 'PC', 'OWNED')`,
    [id],
  );
  const [list] = await tx.query<{ id: string }>(
    `insert into public.game_lists (profile_id, name) values ($1, 'Favourites') returning id`,
    [id],
  );
  await tx.query(
    `insert into public.game_list_items (list_id, igdb_id, game_slug, position)
     values ($1, 2, 'g-2', 1), ($1, 1, 'g-1', 0)`,
    [list.id],
  );
  const [board] = await tx.query<{ id: string }>(
    `insert into public.game_lists (profile_id, name, kind) values ($1, 'Tiers', 'TIERLIST') returning id`,
    [id],
  );
  const [tier] = await tx.query<{ id: string }>(
    `insert into public.tierlist_tiers (list_id, label, color, position)
     values ($1, 'S', '#ff0000', 0) returning id`,
    [board.id],
  );
  await tx.query(
    `insert into public.tierlist_items (list_id, tier_id, igdb_id, game_slug, position)
     values ($1, $2, 3, 'g-3', 0)`,
    [board.id, tier.id],
  );
  // A pyramid and a bingo card (0142): the shape, the cell and the marks
  // other readers leave on the card are what the export must sort out.
  await tx.query(
    `insert into public.game_lists (profile_id, name, kind, tier_shape)
     values ($1, 'Pyramid', 'TIERLIST', 'PYRAMID')`,
    [id],
  );
  const [card] = await tx.query<{ id: string }>(
    `insert into public.game_lists (profile_id, name, kind) values ($1, 'Card', 'BINGO') returning id`,
    [id],
  );
  await tx.query(
    `insert into public.game_list_items (list_id, igdb_id, game_slug, cell)
     values ($1, 4, 'g-4', 13)`,
    [card.id],
  );
  await tx.query(
    `insert into public.game_awards (profile_id, name, year, mode, categories)
     values ($1, 'Awards', 2026, 'PERSONAL', $2)`,
    [
      id,
      JSON.stringify([
        {
          id: "00000000-0000-4000-8000-0000000000c1",
          name: "Game of the year",
          description: "",
          max_nominees: 5,
          nominees: [1],
          winner: 1,
        },
      ]),
    ],
  );
  return list.id;
}

async function markCards(
  tx: Parameters<Parameters<typeof withRollback>[0]>[0],
  reader: string,
  owner: string,
) {
  const [card] = await tx.query<{ id: string; item: string }>(
    `select l.id, i.id as item from public.game_lists l
       join public.game_list_items i on i.list_id = l.id
      where l.profile_id = $1 and l.kind = 'BINGO'`,
    [owner],
  );
  await tx.become("authenticated", reader);
  await tx.query(`select public.set_bingo_marks($1, array[$2]::uuid[])`, [
    card.id,
    card.item,
  ]);
  await tx.query("reset role");
  return card;
}

test(
  "the export carries list items, tier lists, copies, awards and likes",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const mineId = await seed(tx, "exportfull");
      const yoursId = await seed(tx, "exportfullother");
      await seedEverything(tx, mineId);
      const theirList = await seedEverything(tx, yoursId);
      // Each marks the other's card, so only one of the two marks is mine.
      await markCards(tx, yoursId, mineId);
      const theirCard = await markCards(tx, mineId, yoursId);
      await tx.become("authenticated", mineId);
      await tx.query(`select public.toggle_content_like('list', $1)`, [
        theirList,
      ]);

      const [row] = await tx.query<{
        export_account_data: Record<string, unknown>;
      }>(`select public.export_account_data()`);
      await tx.query("reset role");
      const payload = row.export_account_data as {
        lists: {
          name: string;
          profile_id: string;
          tier_shape: string;
          items: { igdb_id: number; cell: number | null }[];
          tiers: { label: string }[];
          tier_items: { igdb_id: number; from_catalog: boolean }[];
        }[];
        copies: { profile_id: string }[];
        awards: { profile_id: string }[];
        likes: { profile_id: string; content_id: string }[];
        bingo_marks: { profile_id: string; item_id: string; list_id: string }[];
      };
      const favourites = payload.lists.find(
        (list) => list.name === "Favourites",
      );
      assert.ok(favourites, "the list is missing");
      assert.deepEqual(
        favourites.items.map((item) => item.igdb_id),
        [1, 2],
        "the list arrived without its games, or out of order",
      );
      const tiers = payload.lists.find((list) => list.name === "Tiers")!;
      assert.deepEqual(
        tiers.tiers.map((t) => t.label),
        ["S"],
      );
      assert.deepEqual(
        tiers.tier_items.map((t) => [t.igdb_id, t.from_catalog]),
        [[3, false]],
      );
      assert.equal(tiers.tier_shape, "ROWS");
      assert.equal(
        payload.lists.find((list) => list.name === "Pyramid")?.tier_shape,
        "PYRAMID",
      );
      assert.deepEqual(
        payload.lists
          .find((list) => list.name === "Card")
          ?.items.map((item) => [item.igdb_id, item.cell]),
        [[4, 13]],
        "the card arrived without its cells",
      );
      assert.equal(favourites.items[0].cell, null);
      assert.deepEqual(
        payload.bingo_marks.map((mark) => [mark.list_id, mark.item_id]),
        [[theirCard.id, theirCard.item]],
        "the export carries somebody else's marks, or none of mine",
      );
      assert.equal(payload.copies.length, 1);
      assert.equal(payload.awards.length, 1);
      assert.deepEqual(
        payload.likes.map((like) => like.content_id),
        [theirList],
      );
      for (const item of [
        ...payload.lists,
        ...payload.copies,
        ...payload.awards,
        ...payload.likes,
        ...payload.bingo_marks,
      ])
        assert.equal(
          item.profile_id,
          mineId,
          "the export contains another account's rows",
        );
    });
  },
);

test("clearing the library clears its copies too", { skip }, async () => {
  await withRollback(async (tx) => {
    const mineId = await seed(tx, "erasecopies");
    const yoursId = await seed(tx, "erasecopiesother");
    await seedEverything(tx, mineId);
    await seedEverything(tx, yoursId);
    await tx.become("authenticated", mineId);
    const [removed] = await tx.query<{ erase_account_data: string }>(
      `select public.erase_account_data('library')`,
    );
    await tx.query("reset role");
    const copies = await tx.query<{ profile_id: string }>(
      `select profile_id from public.library_entries where profile_id = any($1::uuid[])`,
      [[mineId, yoursId]],
    );
    assert.deepEqual(
      copies.map((copy) => copy.profile_id),
      [yoursId],
      "the copies outlived the library, or somebody else's went with it",
    );
    assert.equal(
      Number(removed.erase_account_data),
      4,
      "three games and one copy",
    );
  });
});
