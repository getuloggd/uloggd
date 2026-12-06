import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * The release notice (0152): whoever has a game on the wishlist hears once
 * that it is out, unless they turned it off; nobody else hears anything, and
 * no browser role can send one.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

const GAME = 990_201;
const OTHER = 990_202;

async function wish(tx: Tx, profile: string, game: number, how = "flag") {
  await tx.query(
    how === "flag"
      ? `insert into public.user_games (profile_id, igdb_id, game_slug, wishlist) values ($1, $2, $3, true)`
      : `insert into public.user_games (profile_id, igdb_id, game_slug, status) values ($1, $2, $3, 'WISHLIST')`,
    [profile, game, `release-fixture-${game}`],
  );
}

async function notify(tx: Tx, releases: unknown) {
  await tx.query("reset role");
  await tx.query("set local role uloggd_backend");
  const [{ written }] = await tx.query<{ written: number }>(
    "select private.notify_wishlist_releases($1::jsonb) as written",
    [JSON.stringify(releases)],
  );
  await tx.query("reset role");
  return written;
}

async function inbox(tx: Tx, profile: string) {
  await tx.become("authenticated", profile);
  const rows = await tx.query<{
    kind: string;
    actor_id: string | null;
    target_title: string;
    target_igdb_id: number;
  }>(
    `select kind, actor_id, target_title, target_igdb_id from public.notifications where kind = 'wishlist_release'`,
  );
  await tx.query("reset role");
  return rows;
}

test(
  "a wishlisted game's release reaches its people, once",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const flagged = await makeProfile(tx);
      const status = await makeProfile(tx);
      const owner = await makeProfile(tx);
      await wish(tx, flagged, GAME);
      await wish(tx, status, GAME, "status");
      await tx.query(
        `insert into public.user_games (profile_id, igdb_id, game_slug, status) values ($1, $2, 'x', 'COMPLETED')`,
        [owner, GAME],
      );
      const releases = [{ igdb_id: GAME, name: "Fixture Quest" }];
      assert.equal(await notify(tx, releases), 2);
      assert.deepEqual(await inbox(tx, flagged), [
        {
          kind: "wishlist_release",
          actor_id: null,
          target_title: "Fixture Quest",
          target_igdb_id: GAME,
        },
      ]);
      assert.equal((await inbox(tx, status)).length, 1);
      assert.deepEqual(await inbox(tx, owner), [], "a game already owned");
      // The worker comes round again, and after the notice was deleted.
      assert.equal(await notify(tx, releases), 0);
      await tx.query(
        `delete from public.notifications where recipient_id = $1 and kind = 'wishlist_release'`,
        [flagged],
      );
      assert.equal(await notify(tx, releases), 0, "a release noticed twice");
      const [push] = await tx.query<{ queued: number }>(
        `select count(*)::int as queued from private.push_outbox o
         join public.notifications n on n.id = o.notification_id
        where n.recipient_id = $1 and n.kind = 'wishlist_release'`,
        [status],
      );
      assert.equal(push.queued, 1, "no push queued");
    });
  },
);

test(
  "turned off, or banned, hears nothing; turned back on hears it",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const quiet = await makeProfile(tx);
      const banned = await makeProfile(tx);
      await wish(tx, quiet, GAME);
      await wish(tx, banned, GAME);
      await tx.query(
        `insert into public.notification_preferences (profile_id, releases_enabled) values ($1, false)`,
        [quiet],
      );
      await tx.query(
        `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
       values ($1, null, 'fixture', $1)`,
        [banned],
      );
      const releases = [{ igdb_id: GAME, name: "Fixture Quest" }];
      assert.equal(await notify(tx, releases), 0);
      await tx.query(
        `update public.notification_preferences set releases_enabled = true where profile_id = $1`,
        [quiet],
      );
      assert.equal(await notify(tx, releases), 1);
    });
  },
);

test(
  "each game is its own notice, and bad input is refused",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const profile = await makeProfile(tx);
      await wish(tx, profile, GAME);
      await wish(tx, profile, OTHER);
      assert.equal(
        await notify(tx, [
          { igdb_id: GAME, name: "One" },
          { igdb_id: OTHER, name: "Two" },
          { igdb_id: -1, name: "Nothing" },
          { igdb_id: OTHER + 1, name: "  " },
        ]),
        2,
      );
      await tx.query("set local role uloggd_backend");
      assert.equal(
        await tx.attempt(
          `select private.notify_wishlist_releases('{}'::jsonb)`,
        ),
        "22023",
      );
    });
  },
);

test("no browser role can send a release notice", { skip }, async () => {
  await withRollback(async (tx) => {
    const profile = await makeProfile(tx);
    await tx.become("authenticated", profile);
    assert.equal(
      await tx.attempt(`select private.notify_wishlist_releases('[]'::jsonb)`),
      "42501",
    );
    assert.equal(
      await tx.attempt(`select * from private.wishlist_release_notices`),
      "42501",
    );
  });
});
