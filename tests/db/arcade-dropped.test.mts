import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";

/**
 * The retired Arcade, dropped for good (db/migrations/0145_drop_arcade.sql):
 * nothing of it is left in the schema, SCAM is no longer a report reason,
 * and the two things its triggers and functions sat in the way of, an
 * account's export and an account's (or an app's) deletion, work without it.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

test(
  "nothing of the retired Arcade is left in the schema",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const left = await tx.query<{ kind: string; name: string }>(
        `select 'relation' as kind, c.oid::regclass::text as name
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname in ('public', 'private') and c.relname ~* 'arcade'
       union all
       select 'function', p.oid::regprocedure::text
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private')
          and (p.proname ~* 'arcade' or p.prosrc ~* 'arcade')
       union all
       select 'trigger', tgrelid::regclass::text || '.' || tgname
         from pg_trigger where tgname ~* 'arcade'
       union all
       select 'policy', polname from pg_policy where polname ~* 'arcade'
       union all
       select 'constraint', conrelid::regclass::text || '.' || conname
         from pg_constraint where pg_get_constraintdef(oid) ~* 'arcade'`,
      );
      assert.deepEqual(left, []);
      const [reasons] = await tx.query<{ reasons: string }>(
        `select enum_range(null::public."ReportReason")::text as reasons`,
      );
      assert.equal(
        reasons.reasons,
        "{HARASSMENT,HATE_SPEECH,SPAM,IMPERSONATION,SEXUAL_CONTENT,CHILD_SAFETY,SELF_HARM,VIOLENCE,PRIVACY,OTHER,SPOILER}",
      );
    });
  },
);

test("the shared tables refuse Arcade's kinds now", { skip }, async () => {
  await withRollback(async (tx) => {
    const owner = await makeProfile(tx, { username: "arcadegone" });
    const reporter = await makeProfile(tx, { username: "arcadegone2" });
    assert.equal(
      await tx.attempt(
        `insert into public.notifications (recipient_id, actor_id, kind)
         values ($1, null, 'arcade_app_hidden')`,
        [owner],
      ),
      "23514",
    );
    assert.equal(
      await tx.attempt(
        `insert into public.moderation_actions (moderator_id, action)
         values ($1, 'ARCADE_APP_SUSPENDED')`,
        [reporter],
      ),
      "23514",
    );
    assert.equal(
      await tx.attempt(
        `insert into public.reports (reporter_id, target_profile_id, reason)
         values ($1, $2, 'SCAM')`,
        [reporter, owner],
      ),
      "22P02",
    );
    // A moderation notice from nobody still passes, and every other reason.
    await tx.query(
      `insert into public.notifications (recipient_id, actor_id, kind)
       values ($1, null, 'moderation_warning')`,
      [owner],
    );
    await tx.query(
      `insert into public.reports (reporter_id, target_profile_id, reason)
       values ($1, $2, 'OTHER')`,
      [reporter, owner],
    );
  });
});

test(
  "an export has no Arcade keys and still has the developer's apps",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const id = await makeProfile(tx, { username: "arcadeexport" });
      await tx.query(
        `insert into public.developer_apps (profile_id, name) values ($1, 'Neon')`,
        [id],
      );
      await tx.become("authenticated", id);
      const [row] = await tx.query<{
        export_account_data: Record<string, unknown>;
      }>(`select public.export_account_data()`);
      await tx.query("reset role");
      const payload = row.export_account_data as {
        profile: { id: string };
        developer_apps: { name: string }[];
      };
      assert.equal(payload.profile.id, id);
      assert.deepEqual(
        payload.developer_apps.map((app) => app.name),
        ["Neon"],
      );
      assert.deepEqual(
        Object.keys(payload).filter((key) => key.startsWith("arcade")),
        [],
      );
    });
  },
);

test(
  "a developer app and an account with one are deleted",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const id = await makeProfile(tx, { username: "arcadedelete" });
      const [first] = await tx.query<{ id: string }>(
        `insert into public.developer_apps (profile_id, name) values ($1, 'One')
       returning id`,
        [id],
      );
      await tx.query(
        `insert into public.developer_apps (profile_id, name) values ($1, 'Two')`,
        [id],
      );
      await tx.become("authenticated", id);
      const deleted = await tx.query(
        `delete from public.developer_apps where id = $1 returning id`,
        [first.id],
      );
      assert.equal(deleted.length, 1);
      await tx.query("reset role");
      await tx.query(`delete from uloggd_auth."user" where id = $1`, [id]);
      const left = await tx.query(
        `select 1 from public.profiles where id = $1
       union all
       select 1 from public.developer_apps where profile_id = $1`,
        [id],
      );
      assert.deepEqual(left, []);
    });
  },
);
