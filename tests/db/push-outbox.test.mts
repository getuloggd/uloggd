import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import {
  DATABASE_URL,
  hasDatabase,
  subjects,
  withRollback,
} from "./harness.mts";
const skip = !hasDatabase;

/**
 * Puts a test's own jobs first in the claim order (available_at, then
 * created_at). The test database is shared with E2E runs, whose
 * notifications leave jobs pending (the test server has no push worker), so
 * a claim would otherwise take one of those instead. A claim returns its
 * batch in the table's order, not the claim order, so a test that reads the
 * first job it gets claims a batch of one.
 */
async function claimFirst(
  db: { query: (text: string, values: unknown[]) => Promise<unknown> },
  notificationIds: string[],
) {
  await db.query(
    "update private.push_outbox set available_at = now() - interval '100 years' where notification_id = any($1::uuid[])",
    [notificationIds],
  );
}

test(
  "notification triggers enqueue inside the same transaction and never perform HTTP",
  { skip },
  async () => {
    const db = new Client({ connectionString: DATABASE_URL });
    await db.connect();
    let id: string | undefined;
    try {
      await db.query("begin");
      const {
        rows: [users],
      } = await db.query(
        "select array_agg(id) as ids from (select id from public.profiles limit 2) p",
      );
      const {
        rows: [notification],
      } = await db.query(
        "insert into public.notifications(recipient_id,actor_id,kind) values($1,$2,'follow') returning id",
        [users.ids[0], users.ids[1]],
      );
      id = notification.id;
      assert.equal(
        (
          await db.query(
            "select count(*)::int as n from private.push_outbox where notification_id=$1",
            [id],
          )
        ).rows[0].n,
        1,
      );
      const definition = (
        await db.query(
          "select pg_get_functiondef('private.dispatch_push()'::regprocedure) as sql",
        )
      ).rows[0].sql;
      assert.doesNotMatch(definition, /http|net\./i);
      await db.query("rollback");
      assert.equal(
        (
          await db.query(
            "select count(*)::int as n from private.push_outbox where notification_id=$1",
            [id],
          )
        ).rows[0].n,
        0,
      );
    } finally {
      await db.query("rollback").catch(() => {});
      await db.end();
    }
  },
);

test(
  "delivery data requires a valid unexpired claim and public roles cannot claim jobs",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const { ordinary, other } = await subjects(tx);
      const [notice] = await tx.query<{ id: string }>(
        "insert into public.notifications(recipient_id,actor_id,kind) values($1,$2,'follow') returning id",
        [ordinary.id, other.id],
      );
      await claimFirst(tx, [notice.id]);
      const [job] = await tx.query<{
        notification_id: string;
        lease_token: string;
      }>("select * from private.claim_push_jobs(1)");
      assert.equal(job.notification_id, notice.id);
      const [bad] = await tx.query<{ data: unknown }>(
        "select private.push_delivery_payload($1,$2) as data",
        [notice.id, randomUUID()],
      );
      assert.equal(bad.data, null);
      const [valid] = await tx.query<{
        data: {
          notification: { recipient_id: string };
          actor: Record<string, unknown>;
        };
      }>("select private.push_delivery_payload($1,$2) as data", [
        notice.id,
        job.lease_token,
      ]);
      assert.equal(valid.data.notification.recipient_id, ordinary.id);
      assert.equal("birth_date" in valid.data.actor, false);
      await tx.query(
        "update private.push_outbox set locked_until=now()-interval '1 second' where notification_id=$1",
        [notice.id],
      );
      const [expired] = await tx.query<{ data: unknown }>(
        "select private.push_delivery_payload($1,$2) as data",
        [notice.id, job.lease_token],
      );
      assert.equal(expired.data, null);
      for (const role of ["anon", "authenticated"] as const) {
        await tx.become(role, ordinary.id);
        assert.equal(
          await tx.attempt("select private.claim_push_jobs(16)"),
          "42501",
        );
      }
    }),
);

test(
  "lease replacement refuses stale completion and failed attempts back off into dead letters",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const { ordinary, other } = await subjects(tx);
      const [notice] = await tx.query<{ id: string }>(
        "insert into public.notifications(recipient_id,actor_id,kind) values($1,$2,'follow') returning id",
        [ordinary.id, other.id],
      );
      const [old] = await tx.query<{ lease_token: string }>(
        "select * from private.claim_push_jobs(16)",
      );
      await tx.query(
        "update private.push_outbox set locked_until=now()-interval '1 second' where notification_id=$1",
        [notice.id],
      );
      const [replacement] = await tx.query<{ lease_token: string }>(
        "select * from private.claim_push_jobs(16)",
      );
      const [stale] = await tx.query<{ completed: boolean }>(
        "select private.complete_push_job($1,$2) as completed",
        [notice.id, old.lease_token],
      );
      assert.equal(stale.completed, false);
      await tx.query(
        "select private.fail_push_job($1,$2,'service_unavailable')",
        [notice.id, replacement.lease_token],
      );
      const [retry] = await tx.query<{ state: string; delayed: boolean }>(
        "select state,available_at>now() as delayed from private.push_outbox where notification_id=$1",
        [notice.id],
      );
      assert.equal(retry.state, "pending");
      assert.equal(retry.delayed, true);
      await tx.query(
        "update private.push_outbox set attempts=11,available_at=now() where notification_id=$1",
        [notice.id],
      );
      const [last] = await tx.query<{ lease_token: string }>(
        "select * from private.claim_push_jobs(16)",
      );
      await tx.query(
        "select private.fail_push_job($1,$2,'unsafe private diagnostic')",
        [notice.id, last.lease_token],
      );
      const [dead] = await tx.query<{ state: string; last_error_code: string }>(
        "select state,last_error_code from private.push_outbox where notification_id=$1",
        [notice.id],
      );
      assert.equal(dead.state, "dead");
      assert.equal(dead.last_error_code, "delivery_failed");
      assert.equal(
        (await tx.query("select * from private.claim_push_jobs(16)")).length,
        0,
      );
    }),
);

test(
  "expired device removal is limited to the claimed notification recipient",
  { skip },
  async () =>
    withRollback(async (tx) => {
      const { ordinary, other } = await subjects(tx);
      const [notice] = await tx.query<{ id: string }>(
        "insert into public.notifications(recipient_id,actor_id,kind) values($1,$2,'follow') returning id",
        [ordinary.id, other.id],
      );
      await claimFirst(tx, [notice.id]);
      const [job] = await tx.query<{ lease_token: string }>(
        "select * from private.claim_push_jobs(1)",
      );
      const own = randomUUID(),
        foreign = randomUUID();
      await tx.query(
        "insert into public.push_subscriptions(id,profile_id,endpoint,p256dh,auth) values($1,$2,$3,'key','auth'),($4,$5,$6,'key','auth')",
        [
          own,
          ordinary.id,
          "https://push.test/" + own,
          foreign,
          other.id,
          "https://push.test/" + foreign,
        ],
      );
      await tx.query(
        "select private.remove_expired_push_devices($1,$2,$3::uuid[])",
        [notice.id, job.lease_token, [own, foreign]],
      );
      const saved = await tx.query<{ id: string }>(
        "select id from public.push_subscriptions where id=any($1::uuid[])",
        [[own, foreign]],
      );
      assert.deepEqual(
        saved.map((row) => row.id),
        [foreign],
      );
    }),
);

test(
  "concurrent workers claim each committed job only once",
  { skip },
  async () => {
    const root = new Client({ connectionString: DATABASE_URL }),
      a = new Client({ connectionString: DATABASE_URL }),
      b = new Client({ connectionString: DATABASE_URL });
    const ids = [randomUUID(), randomUUID()];
    await Promise.all([root.connect(), a.connect(), b.connect()]);
    try {
      const {
        rows: [users],
      } = await root.query(
        "select array_agg(id) as ids from (select id from public.profiles limit 2) p",
      );
      for (const id of ids)
        await root.query(
          "insert into public.notifications(id,recipient_id,actor_id,kind,target_id) values($1,$2,$3,'review_like',$1)",
          [id, ...users.ids],
        );
      await claimFirst(root, ids);
      await Promise.all([a.query("begin"), b.query("begin")]);
      const results = await Promise.all([
        a.query("select * from private.claim_push_jobs(1)"),
        b.query("select * from private.claim_push_jobs(1)"),
      ]);
      const claimed = results.flatMap((result) =>
        result.rows.map(
          (row: { notification_id: string }) => row.notification_id,
        ),
      );
      assert.deepEqual(new Set(claimed), new Set(ids));
      assert.equal(claimed.length, 2);
    } finally {
      await Promise.all([a.query("rollback"), b.query("rollback")]);
      await root.query(
        "delete from public.notifications where id=any($1::uuid[])",
        [ids],
      );
      await Promise.all([root.end(), a.end(), b.end()]);
    }
  },
);
