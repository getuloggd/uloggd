import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * Badge notices, migration 0167: a badge earned by what somebody did is
 * told once, from nobody, under its own switch; a backfill over everybody
 * and a crossing written long after it happened tell nobody, and a notice
 * that cannot be written never costs the badge.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";

async function notices(tx: Tx, profile: string) {
  await tx.query("reset role");
  const rows = await tx.query<{
    target_title: string;
    actor_id: string | null;
  }>(
    "select target_title, actor_id from public.notifications where recipient_id = $1 and kind = 'badge_earned' order by target_title",
    [profile],
  );
  return rows;
}

async function folder(tx: Tx, profile: string, name: string, when = "now()") {
  await tx.query(
    `insert into public.list_folders (profile_id, name, created_at) values ($1, $2, ${when})`,
    [profile, name],
  );
}

test("a badge earned is told once, from nobody, with its slug", { skip }, () =>
  withRollback(async (tx) => {
    const me = await makeProfile(tx);
    await tx.query("reset role");
    // Signing up earns early-member, which is not news.
    assert.deepEqual(
      (await notices(tx, me)).map((row) => row.target_title),
      [],
    );
    await folder(tx, me, "RPGs");
    const rows = await notices(tx, me);
    assert.deepEqual(
      rows.map((row) => row.target_title),
      ["folders-1"],
    );
    assert.equal(rows[0].actor_id, null);
    // The next folder crosses nothing; the owner's read heals nothing new.
    await folder(tx, me, "Indies");
    await tx.become("authenticated", me);
    await tx.query("select public.claim_my_badges()");
    assert.equal((await notices(tx, me)).length, 1);
  }),
);

test(
  "a backfill tells nobody; what follows it in the transaction does",
  { skip },
  () =>
    withRollback(async (tx) => {
      const me = await makeProfile(tx);
      await tx.query("reset role");
      await tx.query(
        "alter table public.list_folders disable trigger badges_after_insert",
      );
      await folder(tx, me, "RPGs");
      await tx.query(
        "alter table public.list_folders enable trigger badges_after_insert",
      );
      await tx.query("select private.award_badges('folders', null)");
      const [badge] = await tx.query(
        "select 1 from public.profile_badges where profile_id = $1 and slug = 'folders-1'",
        [me],
      );
      assert.ok(badge, "the backfill awarded it");
      assert.deepEqual(
        (await notices(tx, me)).map((row) => row.target_title),
        [],
      );
      const [setting] = await tx.query<{ value: string | null }>(
        "select current_setting('uloggd.badge_backfill', true) as value",
      );
      assert.notEqual(
        setting.value,
        "on",
        "the backfill left the setting as it was",
      );
      await tx.query(
        "insert into public.gallery_folders (profile_id, name) select $1, 'F' || i from generate_series(1, 9) i",
        [me],
      );
      assert.deepEqual(
        (await notices(tx, me)).map((row) => row.target_title),
        ["folders-10"],
      );
    }),
);

test(
  "an old crossing, the switch off or a banned account tell nobody",
  { skip },
  () =>
    withRollback(async (tx) => {
      const old = await makeProfile(tx);
      await tx.query("reset role");
      await folder(tx, old, "Antiga", "'2020-01-01T12:00:00Z'");
      assert.deepEqual(
        (await notices(tx, old)).map((row) => row.target_title),
        [],
      );

      const quiet = await makeProfile(tx);
      await tx.query("reset role");
      await tx.query(
        "insert into public.notification_preferences (profile_id, badges_enabled) values ($1, false)",
        [quiet],
      );
      await folder(tx, quiet, "RPGs");
      assert.deepEqual(
        (await notices(tx, quiet)).map((row) => row.target_title),
        [],
      );

      const banned = await makeProfile(tx);
      await tx.query("reset role");
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by) values ($1, null, 'test ban', $2)",
        [banned, old],
      );
      await folder(tx, banned, "RPGs");
      const [held] = await tx.query(
        "select 1 from public.profile_badges where profile_id = $1 and slug = 'folders-1'",
        [banned],
      );
      assert.ok(held, "the badge is still earned");
      assert.deepEqual(
        (await notices(tx, banned)).map((row) => row.target_title),
        [],
      );
    }),
);

test("the owner reads the notice and may turn the switch off", { skip }, () =>
  withRollback(async (tx) => {
    const me = await makeProfile(tx);
    await tx.query("reset role");
    await folder(tx, me, "RPGs");
    await tx.become("authenticated", me);
    const seen = await tx.query<{ kind: string }>(
      "select kind from public.notifications where kind = 'badge_earned'",
    );
    assert.equal(seen.length, 1);
    await tx.query(
      "insert into public.notification_preferences (profile_id, badges_enabled) values ($1, false)",
      [me],
    );
    await tx.query("reset role");
    const [answer] = await tx.query<{ on: boolean }>(
      "select public.notification_preference_enabled($1, 'badge_earned') as on",
      [me],
    );
    assert.equal(answer.on, false);
  }),
);
