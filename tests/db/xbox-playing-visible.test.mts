import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";

/**
 * The Xbox "playing now" switch (0153). On by default like Steam's, readable
 * by the visitors the profile page renders for, and movable by its owner
 * alone.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

test("the switch is on until its owner turns it off", { skip }, async () => {
  await withRollback(async (tx) => {
    const id = await makeProfile(tx, { username: "xboxplayingdefault" });
    const [row] = await tx.query<{ v: boolean }>(
      `select xbox_playing_visible as v from public.profiles where id = $1`,
      [id],
    );
    assert.equal(row.v, true);
  });
});

test("an owner moves only their own switch", { skip }, async () => {
  await withRollback(async (tx) => {
    const mineId = await makeProfile(tx, { username: "xboxplayingmine" });
    const theirsId = await makeProfile(tx, { username: "xboxplayingtheirs" });
    await tx.become("authenticated", mineId);
    await tx.query(`select public.set_xbox_playing_visible(false)`);
    const direct = await tx.attempt(
      `update public.profiles set xbox_playing_visible = false where id = $1`,
      [theirsId],
    );
    await tx.query("reset role");
    assert.equal(direct, "42501", "the column is directly writable");

    const rows = await tx.query<{ id: string; v: boolean }>(
      `select id, xbox_playing_visible as v from public.profiles where id = any($1::uuid[])`,
      [[mineId, theirsId]],
    );
    const by = new Map(rows.map((row) => [row.id, row.v]));
    assert.equal(by.get(mineId), false, "my own switch did not move");
    assert.equal(by.get(theirsId), true, "someone else's switch moved");

    await tx.become("authenticated", mineId);
    await tx.query(`select public.set_xbox_playing_visible(null)`);
    await tx.query("reset role");
    const [back] = await tx.query<{ v: boolean }>(
      `select xbox_playing_visible as v from public.profiles where id = $1`,
      [mineId],
    );
    assert.equal(back.v, true, "null should mean the default, on");
  });
});

test("nothing moves it signed out", { skip }, async () => {
  await withRollback(async (tx) => {
    await tx.become("anon");
    assert.equal(
      await tx.attempt(`select public.set_xbox_playing_visible(false)`),
      "42501",
    );
    await tx.query("reset role");
  });
});

test("visitors can read the switch", { skip }, async () => {
  await withRollback(async (tx) => {
    const id = await makeProfile(tx, { username: "xboxplayingpublic" });
    await tx.become("anon");
    const rows = await tx.query<{ v: boolean }>(
      `select xbox_playing_visible as v from public.profiles where id = $1`,
      [id],
    );
    await tx.query("reset role");
    assert.equal(rows[0]?.v, true);
  });
});
