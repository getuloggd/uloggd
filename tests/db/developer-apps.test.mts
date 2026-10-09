import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";

/**
 * Developer apps (db/migrations/0114_developer_apps.sql): what a key belongs
 * to. Each rule here is one the portal leans on, checked in the database
 * where it is enforced, as the account that would try to break it.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

test(
  "an account makes up to ten apps, and only sees its own",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { username: "appowner" });
      const stranger = await makeProfile(tx, { username: "appstranger" });

      await tx.become("authenticated", owner);
      for (let i = 1; i <= 10; i += 1)
        await tx.query("select * from public.create_developer_app($1, $2)", [
          `App ${i}`,
          "",
        ]);
      assert.equal(
        await tx.attempt(
          "select * from public.create_developer_app('Eleventh', '')",
        ),
        "22023",
        "an eleventh app was made",
      );
      const mine = await tx.query("select id from public.developer_apps");
      assert.equal(mine.length, 10);

      await tx.become("authenticated", stranger);
      const seen = await tx.query("select id from public.developer_apps");
      assert.equal(seen.length, 0, "another account's apps were readable");
      const renamed = await tx.query(
        "update public.developer_apps set name = 'Mine now' returning id",
      );
      assert.equal(renamed.length, 0, "another account's app was renamed");
      assert.equal(
        await tx.attempt(
          "select * from public.create_app_key($1, 'theirs', null)",
          [(mine[0] as { id: string }).id],
        ),
        "P0002",
        "a key was made on someone else's app",
      );
    });
  },
);

test("an app's permissions are its keys' permissions", skip, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "appscopes" });
    await tx.become("authenticated", owner);
    const [app] = await tx.query<{ id: string }>(
      "select id from public.create_developer_app('Scoped', 'For a test')",
    );
    await tx.query("select public.set_developer_app_scopes($1, $2::text[])", [
      app.id,
      ["library.read", "catalog.read", "library.read"],
    ]);
    const [key] = await tx.query<{ id: string; token: string }>(
      "select id, token from public.create_app_key($1, 'bot', null)",
      [app.id],
    );
    assert.match(key.token, /^ulg_live_[0-9a-f]{32}$/);

    const scopesOf = async () =>
      (
        await tx.query<{ scopes: string[] }>(
          "select scopes from public.api_keys where id = $1",
          [key.id],
        )
      )[0].scopes;
    assert.deepEqual(await scopesOf(), ["catalog.read", "library.read"]);

    await tx.query("select public.set_developer_app_scopes($1, $2::text[])", [
      app.id,
      ["reviews.write"],
    ]);
    assert.deepEqual(await scopesOf(), ["reviews.write"]);

    assert.equal(
      await tx.attempt(
        "select public.set_developer_app_scopes($1, $2::text[])",
        [app.id, ["everything.write"]],
      ),
      "23514",
      "a scope that does not exist was stored",
    );
  });
});

test("deleting an app takes its keys with it", skip, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "appdelete" });
    await tx.become("authenticated", owner);
    const [app] = await tx.query<{ id: string }>(
      "select id from public.create_developer_app('Short-lived', '')",
    );
    const [key] = await tx.query<{ id: string }>(
      "select id from public.create_app_key($1, 'bot', null)",
      [app.id],
    );
    await tx.query("delete from public.developer_apps where id = $1", [app.id]);
    await tx.query("reset role");
    const left = await tx.query(
      "select id from public.api_keys where id = $1",
      [key.id],
    );
    assert.equal(left.length, 0, "a key outlived its app");
  });
});

test("an app's icon counts as a stored image in use", skip, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "appicon" });
    await tx.become("authenticated", owner);
    const [app] = await tx.query<{ id: string }>(
      "select id from public.create_developer_app('Pictured', '')",
    );
    const key = `avatars/${owner}/0b0e1f6e-6b1c-4c4f-9a43-1f0d4e0a9b11.avif`;
    await tx.query(
      "update public.developer_apps set icon_url = $1 where id = $2",
      [key, app.id],
    );
    await tx.query("reset role");
    const [{ referenced }] = await tx.query<{ referenced: boolean }>(
      "select public.media_is_referenced($1) as referenced",
      [key],
    );
    assert.equal(referenced, true, "cleanup could delete an icon in use");

    // Replaced, the old icon is queued for cleanup like an old avatar.
    await tx.query(
      "update public.developer_apps set icon_url = null where id = $1",
      [app.id],
    );
    const queued = await tx.query(
      "select 1 from public.media_delete_queue where storage_key = $1",
      [key],
    );
    assert.equal(queued.length, 1, "a replaced icon was never cleaned up");
  });
});

test("every key made before apps belongs to one now", skip, async () => {
  await withRollback(async (tx) => {
    const orphans = await tx.query(
      "select id from public.api_keys where app_id is null",
    );
    assert.equal(orphans.length, 0, "a key was left without an app");
  });
});
