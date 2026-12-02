import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Gallery folders (migration 0144): the headings an author files their shots
 * and clips under.
 *
 * A folder is the owner's to make, rename, order and delete; an item can only
 * be filed in a folder of its own author; deleting a folder sends its items
 * back to the root rather than taking them with it; and a folder is seen by
 * anybody else only while it holds something they may see, decided by the
 * items' own policy.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";

/** A shot, written as the upload route's backend would write it. */
async function shot(
  tx: Tx,
  owner: string,
  visibility: "PUBLIC" | "FOLLOWERS" | "PRIVATE" = "PUBLIC",
  folder: string | null = null,
) {
  await tx.query("reset role");
  const [row] = await tx.query<{ id: string }>(
    `insert into public.screenshots
       (profile_id, igdb_id, game_slug, width, height, image_url, visibility, folder_id)
     values ($1, 101, 'a-game', 1920, 1080,
             'https://cdn.imgchest.com/files/test-' || gen_random_uuid() || '.webp',
             $2::public."Visibility", $3)
     returning id`,
    [owner, visibility, folder],
  );
  return row.id;
}

async function folder(tx: Tx, owner: string, name: string) {
  await tx.query("reset role");
  await tx.become("authenticated", owner);
  const [row] = await tx.query<{ id: string }>(
    "insert into public.gallery_folders (profile_id, name) values ($1, $2) returning id",
    [owner, name],
  );
  await tx.query("reset role");
  return row.id;
}

async function seenBy(tx: Tx, who: string | null) {
  await tx.query("reset role");
  if (who) await tx.become("authenticated", who);
  else await tx.become("anon");
  const rows = await tx.query<{ id: string }>(
    "select id from public.gallery_folders",
  );
  await tx.query("reset role");
  return rows.map((row) => row.id);
}

test(
  "the owner makes, renames, orders and deletes their folders, and nobody else can",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      const stranger = await makeProfile(tx);
      const mine = await folder(tx, owner, "Chefes");

      await tx.become("authenticated", owner);
      const [renamed] = await tx.query<{ name: string; position: number }>(
        `update public.gallery_folders set name = 'Chefões', position = 3
        where id = $1 returning name, position`,
        [mine],
      );
      assert.deepEqual(renamed, { name: "Chefões", position: 3 });
      // The database's columns stay the database's.
      assert.equal(
        await tx.attempt(
          "update public.gallery_folders set public_id = 'Forged12' where id = $1",
          [mine],
        ),
        "42501",
      );
      assert.equal(
        await tx.attempt(
          "insert into public.gallery_folders (profile_id, name, public_id) values ($1, 'X', 'Forged12')",
          [owner],
        ),
        "42501",
      );

      await tx.query("reset role");
      await tx.become("authenticated", stranger);
      // Made in somebody else's name: refused.
      assert.equal(
        await tx.attempt(
          "insert into public.gallery_folders (profile_id, name) values ($1, 'Roubada')",
          [owner],
        ),
        "42501",
      );
      // Somebody else's folder is not there to rename or delete.
      const touched = await tx.query(
        "update public.gallery_folders set name = 'Roubada' where id = $1 returning id",
        [mine],
      );
      const removed = await tx.query(
        "delete from public.gallery_folders where id = $1 returning id",
        [mine],
      );
      assert.equal(touched.length, 0);
      assert.equal(removed.length, 0);

      await tx.query("reset role");
      await tx.become("authenticated", owner);
      const gone = await tx.query(
        "delete from public.gallery_folders where id = $1 returning id",
        [mine],
      );
      assert.equal(gone.length, 1);
    });
  },
);

test(
  "an item can only be filed in its own author's folder, by its author",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      const stranger = await makeProfile(tx);
      const mine = await folder(tx, owner, "2026");
      const theirs = await folder(tx, stranger, "Deles");
      const picture = await shot(tx, owner);
      const other = await shot(tx, stranger);

      await tx.become("authenticated", owner);
      assert.equal(
        await tx.attempt(
          "update public.screenshots set folder_id = $2 where id = $1",
          [picture, mine],
        ),
        null,
      );
      // Somebody else's folder would start counting my picture: the key is the
      // folder and its owner together.
      assert.equal(
        await tx.attempt(
          "update public.screenshots set folder_id = $2 where id = $1",
          [picture, theirs],
        ),
        "23503",
      );
      // And their picture is not mine to move, even into my own folder.
      const moved = await tx.query(
        "update public.screenshots set folder_id = $2 where id = $1 returning id",
        [other, mine],
      );
      assert.equal(moved.length, 0);
      // Moving is the one new thing the author may write: the rest of the row
      // is as it was.
      assert.equal(
        await tx.attempt(
          "update public.screenshots set profile_id = $2 where id = $1",
          [picture, stranger],
        ),
        "42501",
      );

      await tx.query("reset role");
      const [row] = await tx.query<{ folder_id: string | null }>(
        "select folder_id from public.screenshots where id = $1",
        [picture],
      );
      assert.equal(row.folder_id, mine);
    });
  },
);

test(
  "deleting a folder sends its items back to the root",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      const shelf = await folder(tx, owner, "Pôr do sol");
      const first = await shot(tx, owner, "PUBLIC", shelf);
      const second = await shot(tx, owner, "PRIVATE", shelf);

      await tx.become("authenticated", owner);
      await tx.query("delete from public.gallery_folders where id = $1", [
        shelf,
      ]);
      await tx.query("reset role");

      const rows = await tx.query<{ id: string; folder_id: string | null }>(
        "select id, folder_id from public.screenshots where id = any($1::uuid[]) order by id",
        [[first, second]],
      );
      assert.equal(rows.length, 2, "an item went with its folder");
      for (const row of rows) assert.equal(row.folder_id, null);
    });
  },
);

test(
  "a folder is seen by others only while it holds something they may see",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      const visitor = await makeProfile(tx);
      const follower = await makeProfile(tx);
      const blocked = await makeProfile(tx);
      const empty = await folder(tx, owner, "Vazia");
      const open = await folder(tx, owner, "Abertas");
      const secret = await folder(tx, owner, "Presentes");
      const friends = await folder(tx, owner, "Amigos");
      await shot(tx, owner, "PUBLIC", open);
      await shot(tx, owner, "PRIVATE", secret);
      await shot(tx, owner, "FOLLOWERS", friends);
      // A removed item no longer holds its folder up, even for staff.
      const removedFolder = await folder(tx, owner, "Removida");
      const removed = await shot(tx, owner, "PUBLIC", removedFolder);
      await tx.query(
        "update public.screenshots set deleted_at = now() where id = $1",
        [removed],
      );
      await tx.query(
        "insert into public.follows (follower_id, following_id) values ($1, $2)",
        [follower, owner],
      );
      await tx.query(
        "insert into public.blocks (blocker_id, blocked_id) values ($1, $2)",
        [owner, blocked],
      );

      const own = await seenBy(tx, owner);
      for (const id of [empty, open, secret, friends, removedFolder])
        assert.ok(own.includes(id), "the owner sees every folder of theirs");

      for (const who of [null, visitor]) {
        const seen = await seenBy(tx, who);
        assert.ok(seen.includes(open));
        assert.ok(!seen.includes(empty), "an empty folder is the owner's");
        assert.ok(!seen.includes(secret), "a private item hides its folder");
        assert.ok(
          !seen.includes(friends),
          "a followers' item is for followers",
        );
        assert.ok(!seen.includes(removedFolder));
      }

      const followed = await seenBy(tx, follower);
      assert.ok(followed.includes(friends));
      assert.ok(!followed.includes(secret));

      // A block hides the items, and with them the headings over them.
      assert.deepEqual(await seenBy(tx, blocked), []);
    });
  },
);

test(
  "a folder needs a name that says something, once per owner",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx);
      const other = await makeProfile(tx);
      await folder(tx, owner, "Séries");
      await tx.become("authenticated", owner);
      const make = (name: string) =>
        tx.attempt(
          "insert into public.gallery_folders (profile_id, name) values ($1, $2)",
          [owner, name],
        );
      assert.equal(await make("   "), "23514");
      assert.equal(await make("x".repeat(61)), "23514");
      assert.equal(
        await make(" Espaços "),
        "23514",
        "the route stores it trimmed",
      );
      assert.equal(await make("Séries"), "23505");
      assert.equal(
        await tx.attempt(
          "update public.gallery_folders set position = 1000 where profile_id = $1",
          [owner],
        ),
        "23514",
      );
      await tx.query("reset role");
      // The same name is somebody else's own folder.
      await folder(tx, other, "Séries");
    });
  },
);

test("a gallery holds at most 100 folders", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx);
    await tx.become("authenticated", owner);
    await tx.query(
      `insert into public.gallery_folders (profile_id, name)
       select $1, 'Pasta ' || n from generate_series(1, 100) n`,
      [owner],
    );
    assert.equal(
      await tx.attempt(
        "insert into public.gallery_folders (profile_id, name) values ($1, 'Mais uma')",
        [owner],
      ),
      "22023",
    );
    // Room again once one goes.
    await tx.query(
      "delete from public.gallery_folders where profile_id = $1 and name = 'Pasta 1'",
      [owner],
    );
    assert.equal(
      await tx.attempt(
        "insert into public.gallery_folders (profile_id, name) values ($1, 'Mais uma')",
        [owner],
      ),
      null,
    );
  });
});

test("a folder gets a short id of its own", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx);
    await folder(tx, owner, "Um");
    await folder(tx, owner, "Dois");
    const rows = await tx.query<{ public_id: string }>(
      "select public_id from public.gallery_folders where profile_id = $1",
      [owner],
    );
    assert.equal(rows.length, 2);
    for (const row of rows) assert.match(row.public_id, /^[0-9A-Za-z]{8,24}$/);
    assert.notEqual(rows[0].public_id, rows[1].public_id);
  });
});
