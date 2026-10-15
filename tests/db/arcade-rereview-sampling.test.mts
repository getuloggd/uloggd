import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import {
  DATABASE_URL,
  hasDatabase,
  withRollback,
  type Tx,
} from "./harness.mts";
import {
  SHA,
  act,
  asSuperuser,
  checkResult,
  check,
  draftGame,
  freshSlug,
  launch,
  liveGame,
  person,
  refusal,
  refusalDetail,
} from "./arcade-fixtures.mts";
import {
  PASSKEY,
  onlyTheseGames,
  sampleThisWeek,
  staffMember,
} from "./arcade-staff-fixtures.mts";

/**
 * The weekly re-review draw (db/migrations/0129_arcade_phase_1_5.sql): every
 * game at the 77-day floor is scheduled, a weighted sample of the others is
 * drawn, once per ISO week across replicas, covertly; and what staff read of
 * it (the queue's source marker, the item's factors, the published game's
 * last review, the coverage strip) and the setting that sizes it.
 *
 * TRAP: `npm run e2e:serve` starts the Arcade worker against this same local
 * database, and once the worker runs the sampler its first tick of a week
 * commits that week's ledger row, after which the sampler answers null for
 * the rest of the week. Every test here therefore deletes the current week's
 * row inside its own rolled-back transaction before calling the sampler
 * (sampleThisWeek), and makes its own games the only listed ones
 * (onlyTheseGames), since a browser run may leave listed games behind.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const SAMPLER = "select private.sample_arcade_rereviews() as answer";
const WEIGHT =
  "select private.arcade_rereview_weight($1, $2, $3)::text as weight";

type Candidate = {
  app_id: string;
  live_release_id: string;
  last_reviewed_at: string | null;
  days_since_review: number | null;
  players_28d: number;
  hash_changes: number;
  weight: string;
  waiting_since: string | null;
};

/**
 * A listed game whose live release was approved `days` days ago (null: with
 * no approval time on record), on a host of its own. The caller is left as
 * the superuser.
 */
async function reviewedGame(tx: Tx, days: number | null) {
  const game = await liveGame(tx, {
    url: `https://${freshSlug("rr")}.example.com/play/`,
  });
  await tx.query(
    `update public.arcade_releases
        set approved_at = case when $2::int is null then null else now() - make_interval(days => $2::int) end
      where id = $1`,
    [game.release, days],
  );
  return game;
}

/** A completed check of the release `days` days ago, seeing `hash`. */
async function sawHash(tx: Tx, release: string, hash: string | null, days = 0) {
  await asSuperuser(tx);
  const [row] = await tx.query<{ id: string }>(
    `insert into public.arcade_url_checks (app_id, release_id, kind, url, origin, pending_until,
                                           completed_at, proof_ok, redirect_ok, framing_ok, entry_sha256)
     select r.app_id, r.id, 'scheduled', r.entry_url, r.entry_origin, now(),
            now() - make_interval(days => $3::int), true, true, true, $2
       from public.arcade_releases r where r.id = $1
     returning id`,
    [release, hash, days],
  );
  return row.id;
}

/** A passed re-review of the live release `days` days ago, certifying `check`. */
async function passedRereview(
  tx: Tx,
  reviewer: string,
  release: string,
  checkId: string | null,
  days: number,
) {
  await asSuperuser(tx);
  await tx.query(
    `insert into public.arcade_reviews (kind, app_id, release_id, reviewer_id, decision, check_id,
                                        claimed_at, claimed_until, decided_at)
     select 'rereview', r.app_id, r.id, $2, 'passed', $3,
            now() - make_interval(days => $4::int) - interval '1 hour',
            now() - make_interval(days => $4::int) + interval '1 hour',
            now() - make_interval(days => $4::int)
       from public.arcade_releases r where r.id = $1`,
    [release, reviewer, checkId, days],
  );
}

async function candidates(tx: Tx) {
  await asSuperuser(tx);
  return tx.query<Candidate>(
    "select * from private.arcade_rereview_candidates()",
  );
}

async function thisWeek(tx: Tx) {
  const [row] = await tx.query<{ week: string }>(
    "select date_trunc('week', now() at time zone 'UTC')::date::text as week",
  );
  return row.week;
}

async function requestedAt(tx: Tx, app: string) {
  await asSuperuser(tx);
  const [row] = await tx.query<{ at: string | null }>(
    "select rereview_requested_at::text as at from public.arcade_apps where id = $1",
    [app],
  );
  return row.at;
}

async function setSampleSize(tx: Tx, size: number) {
  await asSuperuser(tx);
  await tx.query(
    "update private.arcade_settings set rereview_sample_size = $1 where id",
    [size],
  );
}

test(
  "the candidates count live players, unvouched hashes and days, and leave out games not eligible",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await reviewedGame(tx, 20);
      const reviewer = await staffMember(tx);

      // Players: distinct live players of the last 28 days. Twice is one
      // player; a play 29 days old is none; the owner's own test is no
      // player's.
      const [one, two, old] = [
        await person(tx, 25),
        await person(tx, 25),
        await person(tx, 25),
      ];
      await launch(tx, one, "live", game.slug);
      await launch(tx, one, "live", game.slug);
      await launch(tx, two, "live", game.slug);
      const stale = await launch(tx, old, "live", game.slug);
      await launch(tx, game.owner, "test", game.release);
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_plays set started_at = now() - interval '29 days' where id = $1",
        [stale.instance_id],
      );

      // Hashes: a passed re-review 15 days ago certified the hash F, so the
      // last review is 15 days ago. Since then the checks saw C twice, D,
      // the approved hash, F again and nothing; before it, E.
      const certified = await sawHash(tx, game.release, "f".repeat(64), 15);
      await passedRereview(tx, reviewer, game.release, certified, 15);
      await sawHash(tx, game.release, "e".repeat(64), 30);
      for (const hash of ["c", "c", "d", "f"])
        await sawHash(tx, game.release, hash.repeat(64));
      await sawHash(tx, game.release, SHA);
      await sawHash(tx, game.release, null);

      // Not eligible: suspended, hidden, flagged, banned developer, draft,
      // removed. Waiting for a re-review already is eligible.
      const suspended = await reviewedGame(tx, 20);
      await tx.query(
        "update public.arcade_apps set status = 'suspended' where id = $1",
        [suspended.app],
      );
      const hidden = await reviewedGame(tx, 20);
      await tx.query(
        "update public.arcade_apps set status = 'hidden', hidden_reason = 'invariant' where id = $1",
        [hidden.app],
      );
      const flagged = await reviewedGame(tx, 20);
      await tx.query(
        "insert into private.arcade_flags (level, app_id, reason) values ('app', $1, 'test')",
        [flagged.app],
      );
      const banned = await reviewedGame(tx, 20);
      await tx.query(
        "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test ban')",
        [banned.owner],
      );
      const draft = await draftGame(tx);
      const removed = await reviewedGame(tx, 20);
      await act(tx, "authenticated", removed.owner);
      await tx.query("select * from public.remove_arcade_app($1)", [
        removed.app,
      ]);
      const waiting = await reviewedGame(tx, 50);
      await tx.query(
        "update public.arcade_apps set rereview_requested_at = now() where id = $1",
        [waiting.app],
      );

      const rows = await candidates(tx);
      const mine = rows.find((row) => row.app_id === game.app);
      assert.ok(mine, "the game is a candidate");
      assert.equal(mine.live_release_id, game.release);
      assert.equal(mine.players_28d, 2);
      assert.equal(mine.hash_changes, 2);
      assert.equal(mine.days_since_review, 15);
      assert.equal(mine.waiting_since, null);
      const [expected] = await tx.query<{ weight: string }>(WEIGHT, [2, 2, 15]);
      assert.equal(String(mine.weight), expected.weight);
      const [formula] = await tx.query<{ weight: string }>(
        "select ((1 + ln(3::numeric)) * 5 * (0.25 + 15 / 77.0))::text as weight",
      );
      assert.equal(expected.weight, formula.weight, "the documented formula");

      const ids = new Set(rows.map((row) => row.app_id));
      for (const [label, absent] of Object.entries({
        suspended,
        hidden,
        flagged,
        banned,
        draft,
        removed,
      }))
        assert.equal(ids.has(absent.app), false, label);
      const queued = rows.find((row) => row.app_id === waiting.app);
      assert.ok(queued?.waiting_since, "a game already waiting is a candidate");
      assert.equal(queued?.days_since_review, 50);
    });
  },
);

test(
  "every game at the 77-day floor is scheduled whatever the sample size, and only those",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const reviewer = await staffMember(tx);
      const due = await reviewedGame(tx, 78);
      const recent = await reviewedGame(tx, 30);
      const vouched = await reviewedGame(tx, 100);
      await passedRereview(tx, reviewer, vouched.release, null, 10);
      const never = await reviewedGame(tx, null);
      await onlyTheseGames(tx, [due.app, recent.app, vouched.app, never.app]);
      await setSampleSize(tx, 0);

      const answer = await sampleThisWeek(tx);
      assert.deepEqual(answer, {
        week: await thisWeek(tx),
        sample_size: 0,
        eligible: 4,
        quarterly: 2,
        sampled: 0,
      });
      assert.ok(await requestedAt(tx, due.app));
      assert.ok(
        await requestedAt(tx, never.app),
        "never reviewed counts as overdue",
      );
      assert.equal(await requestedAt(tx, recent.app), null);
      assert.equal(
        await requestedAt(tx, vouched.app),
        null,
        "a passed re-review 10 days ago",
      );

      const [event] = await tx.query<{
        actor_id: string | null;
        release_id: string;
        metadata: Record<string, unknown>;
        same_time: boolean;
      }>(
        `select e.actor_id, e.release_id, e.metadata, e.at = a.rereview_requested_at as same_time
           from public.arcade_app_events e join public.arcade_apps a on a.id = e.app_id
          where e.app_id = $1 and e.kind = 'rereview_scheduled'`,
        [due.app],
      );
      assert.equal(event.actor_id, null);
      assert.equal(event.release_id, due.release);
      assert.equal(event.same_time, true);
      assert.deepEqual(Object.keys(event.metadata).sort(), [
        "days_since_review",
        "hash_changes",
        "last_reviewed_at",
        "players_28d",
        "source",
        "week",
        "weight",
      ]);
      assert.equal(event.metadata.source, "quarterly");
      assert.equal(event.metadata.days_since_review, 78);
      assert.equal(event.metadata.week, await thisWeek(tx));

      // The ledger keeps what it scheduled, with the factors.
      const [ledger] = await tx.query<{
        picks: { app_id: string; source: string }[];
      }>(
        "select picks from private.arcade_rereview_weeks where week_start = $1::date",
        [await thisWeek(tx)],
      );
      assert.deepEqual(
        ledger.picks.map((pick) => pick.app_id).sort(),
        [due.app, never.app].sort(),
      );
    });
  },
);

test(
  "the draw takes exactly the sample size among games reviewed 7 to 76 days ago, never one waiting",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const staff = await staffMember(tx);
      const a = await reviewedGame(tx, 10);
      const b = await reviewedGame(tx, 20);
      const c = await reviewedGame(tx, 40);
      const fresh = await reviewedGame(tx, 3);
      const handed = await reviewedGame(tx, 50);
      await act(tx, "authenticated", staff);
      await tx.query(
        "select public.moderate_arcade_app($1, 'schedule_rereview', 'routine', null, null)",
        [handed.app],
      );
      await onlyTheseGames(tx, [a.app, b.app, c.app, fresh.app, handed.app]);
      await setSampleSize(tx, 2);
      const handedAt = await requestedAt(tx, handed.app);

      for (let i = 0; i < 30; i += 1) {
        const drawn = await tx.query<{ app_id: string; source: string }>(
          "select app_id, source from private.arcade_rereview_draw(2)",
        );
        assert.equal(drawn.length, 2);
        for (const row of drawn) {
          assert.equal(row.source, "sample");
          assert.ok([a.app, b.app, c.app].includes(row.app_id), row.app_id);
        }
      }

      const answer = await sampleThisWeek(tx);
      assert.equal(answer?.sampled, 2);
      assert.equal(answer?.quarterly, 0);
      assert.equal(answer?.eligible, 5);
      const scheduled = [];
      for (const game of [a, b, c])
        if (await requestedAt(tx, game.app)) scheduled.push(game.app);
      assert.equal(scheduled.length, 2);
      assert.equal(
        await requestedAt(tx, fresh.app),
        null,
        "reviewed within the week",
      );

      // The re-review scheduled by hand keeps its time and its one event.
      assert.equal(await requestedAt(tx, handed.app), handedAt);
      const events = await tx.query<{ actor_id: string | null }>(
        "select actor_id from public.arcade_app_events where app_id = $1 and kind = 'rereview_scheduled'",
        [handed.app],
      );
      assert.deepEqual(events, [{ actor_id: staff }]);
    });
  },
);

test(
  "the draw weighs games: one about ten times heavier is drawn far more often",
  skip,
  async () => {
    await withRollback(async (tx) => {
      // Heavy: 70 days and one hash no review vouched for, 3 x 1.159.
      // Light: 7 days, nothing else, 0.341.
      const heavy = await reviewedGame(tx, 70);
      await sawHash(tx, heavy.release, "c".repeat(64));
      const light = await reviewedGame(tx, 7);
      await onlyTheseGames(tx, [heavy.app, light.app]);
      const [ratio] = await tx.query<{ ratio: number }>(
        `select (select weight from private.arcade_rereview_candidates() where app_id = $1)
              / (select weight from private.arcade_rereview_candidates() where app_id = $2) as ratio`,
        [heavy.app, light.app],
      );
      assert.ok(
        Number(ratio.ratio) > 9 && Number(ratio.ratio) < 11,
        `ratio ${ratio.ratio}`,
      );

      await tx.query("select setseed(0.42)");
      const counts = new Map<string, number>();
      for (let i = 0; i < 400; i += 1) {
        const [row] = await tx.query<{ app_id: string }>(
          "select app_id from private.arcade_rereview_draw(1)",
        );
        counts.set(row.app_id, (counts.get(row.app_id) ?? 0) + 1);
      }
      const heavyCount = counts.get(heavy.app) ?? 0;
      const lightCount = counts.get(light.app) ?? 0;
      assert.equal(heavyCount + lightCount, 400);
      assert.ok(
        heavyCount > 3 * lightCount,
        `heavy ${heavyCount}, light ${lightCount}`,
      );
    });
  },
);

test(
  "the sampler runs once a week: again it answers null, and a second replica at once",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const due = await reviewedGame(tx, 78);
      await onlyTheseGames(tx, [due.app]);
      const first = await sampleThisWeek(tx);
      assert.equal(first?.quarterly, 1);

      // Even with the re-review cleared, the week has run.
      await tx.query(
        "update public.arcade_apps set rereview_requested_at = null where id = $1",
        [due.app],
      );
      await act(tx, "backend");
      const [again] = await tx.query<{ answer: unknown }>(SAMPLER);
      assert.equal(again.answer, null);
      assert.equal(await requestedAt(tx, due.app), null);

      // Another replica, while this transaction holds the week: null, at
      // once, without waiting for this one to finish.
      const replica = new pg.Client({ connectionString: DATABASE_URL });
      await replica.connect();
      try {
        await replica.query("begin");
        await replica.query("set local role uloggd_backend");
        await replica.query("set local lock_timeout = '2s'");
        const started = Date.now();
        const { rows } = await replica.query<{ answer: unknown }>(SAMPLER);
        assert.equal(rows[0].answer, null);
        assert.ok(
          Date.now() - started < 2000,
          "the second replica did not wait",
        );
      } finally {
        await replica.query("rollback").catch(() => {});
        await replica.end();
      }
    });
  },
);

test(
  "the sampler is covert: the developer sees, reads and is told nothing",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await reviewedGame(tx, 80);
      await onlyTheseGames(tx, [game.app]);
      const snapshot = async () => {
        await act(tx, "authenticated", game.owner);
        const [view] = await tx.query<{ view: unknown }>(
          "select public.arcade_owner_view($1) as view",
          [game.app],
        );
        const [exported] = await tx.query<{ data: Record<string, unknown> }>(
          "select public.export_account_data() as data",
        );
        await asSuperuser(tx);
        const [app] = await tx.query<{
          updated_at: string;
          next_check_at: string | null;
        }>(
          "select updated_at::text, next_check_at::text from public.arcade_apps where id = $1",
          [game.app],
        );
        const [told] = await tx.query<{ notices: number; audit: number }>(
          `select (select count(*)::int from public.notifications where recipient_id = $1) as notices,
                  (select count(*)::int from public.moderation_actions where metadata ->> 'content_id' = $2::text) as audit`,
          [game.owner, game.app],
        );
        return { view: view.view, exported: exported.data, app, told };
      };
      const before = await snapshot();
      const answer = await sampleThisWeek(tx);
      assert.equal(answer?.quarterly, 1);
      assert.ok(await requestedAt(tx, game.app));
      const after = await snapshot();

      assert.deepEqual(after.view, before.view, "the owner view");
      assert.deepEqual(
        Object.keys(after.exported).sort(),
        Object.keys(before.exported).sort(),
      );
      assert.deepEqual(
        after.exported,
        before.exported,
        "the export, its events included",
      );
      assert.deepEqual(after.app, before.app, "updated_at and next_check_at");
      assert.deepEqual(
        after.told,
        before.told,
        "no notification and no audit line",
      );
      assert.equal(after.told.audit, 0);

      // The column stays the developer's to never read.
      await act(tx, "authenticated", game.owner);
      assert.equal(
        (
          await refusal(
            tx,
            "select rereview_requested_at from public.arcade_apps where id = $1",
            [game.app],
          )
        )?.slice(0, 5),
        "42501",
      );
      await asSuperuser(tx);
      const [event] = await tx.query<{
        actor_id: string | null;
        source: string;
      }>(
        "select actor_id, metadata ->> 'source' as source from public.arcade_app_events where app_id = $1 and kind = 'rereview_scheduled'",
        [game.app],
      );
      assert.deepEqual(event, { actor_id: null, source: "quarterly" });
    });
  },
);

test(
  "only the backend runs the sampler, and nobody runs the draw or its helpers",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await reviewedGame(tx, 78);
      await onlyTheseGames(tx, [game.app]);
      const moderator = await staffMember(tx, { role: "ADMIN" });
      for (const [role, who] of [
        ["anon", null],
        ["authenticated", game.owner],
        ["authenticated", moderator],
      ] as const) {
        await act(tx, role, who, PASSKEY);
        assert.equal(
          (await refusal(tx, SAMPLER))?.slice(0, 5),
          "42501",
          `${role} ${who}`,
        );
      }
      for (const role of ["backend", "authenticated"] as const) {
        await act(tx, role, role === "backend" ? null : moderator, PASSKEY);
        for (const sql of [
          "select * from private.arcade_rereview_draw(1)",
          "select * from private.arcade_rereview_candidates()",
          "select private.arcade_rereview_weight(1, 1, 1)",
          "select private.arcade_release_approver(gen_random_uuid())",
          "select private.arcade_override_origin_valid('http://localhost:1')",
          "select private.arcade_override_host_denied('localhost')",
          "select private.arcade_data_event_counts(gen_random_uuid())",
          "select * from private.arcade_rereview_weeks",
        ])
          assert.equal(
            (await refusal(tx, sql))?.slice(0, 5),
            "42501",
            `${role}: ${sql}`,
          );
      }
      const answer = await sampleThisWeek(tx);
      assert.equal(answer?.quarterly, 1, "the backend runs it");
    });
  },
);

test(
  "staff read why a re-review waits, the factors, the last review and the coverage",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const staff = await staffMember(tx);
      const player = await person(tx, 30);
      const sampled = await reviewedGame(tx, 30);
      const comingDue = await reviewedGame(tx, 80);
      const overdue = await reviewedGame(tx, 100);
      const never = await reviewedGame(tx, null);
      const handed = await reviewedGame(tx, 20);
      const moved = await reviewedGame(tx, 10);
      await act(tx, "authenticated", staff);
      await tx.query(
        "select public.moderate_arcade_app($1, 'schedule_rereview', 'routine', null, null)",
        [handed.app],
      );
      // A re-check that sees the provider and the TLS key move asks for one
      // (and hides the game, so it leaves the coverage).
      await check(
        tx,
        moved.owner,
        moved.app,
        moved.release,
        "manual",
        checkResult({ provider: "elsewhere.net", spki: "spki-two" }),
      );
      await onlyTheseGames(tx, [
        sampled.app,
        comingDue.app,
        overdue.app,
        never.app,
        handed.app,
        moved.app,
      ]);
      await setSampleSize(tx, 10);
      const answer = await sampleThisWeek(tx);
      assert.deepEqual(
        [answer?.eligible, answer?.quarterly, answer?.sampled],
        [5, 3, 1],
      );

      // The queue marks each re-review with why it waits.
      await act(tx, "authenticated", staff);
      const [{ page }] = await tx.query<{
        page: {
          data: {
            app_id: string;
            rereview_source: string | null;
            approved_by_me: boolean;
          }[];
        };
      }>("select public.arcade_review_queue('rereview', null, 100) as page");
      const source = new Map(
        page.data.map((item) => [item.app_id, item.rereview_source]),
      );
      assert.deepEqual(
        [sampled, comingDue, overdue, never, handed, moved].map((game) =>
          source.get(game.app),
        ),
        [
          "sample",
          "quarterly",
          "quarterly",
          "quarterly",
          "staff",
          "provider_change",
        ],
      );
      assert.ok(page.data.every((item) => item.approved_by_me === false));
      const [{ pending }] = await tx.query<{
        pending: {
          data: {
            item_kind: string;
            rereview_source: string | null;
            approved_by_me: boolean;
          }[];
        };
      }>("select public.arcade_review_queue('pending', null, 100) as pending");
      assert.ok(
        pending.data.every(
          (item) =>
            item.rereview_source === null && item.approved_by_me === false,
        ),
      );

      // The item carries the factors the draw used, never the staff reason.
      const [{ item }] = await tx.query<{
        item: {
          rereview: Record<string, unknown> | null;
          approved_by_me: boolean;
          claim_rule: string | null;
        };
      }>("select public.arcade_review_item('rereview', $1) as item", [
        sampled.app,
      ]);
      assert.deepEqual(Object.keys(item.rereview ?? {}).sort(), [
        "days_since_review",
        "hash_changes",
        "last_reviewed_at",
        "players_28d",
        "requested_at",
        "source",
        "week",
        "weight",
      ]);
      assert.equal(item.rereview?.source, "sample");
      assert.equal(item.rereview?.week, await thisWeek(tx));
      assert.equal(item.rereview?.days_since_review, 30);
      assert.equal(item.rereview?.players_28d, 0);
      assert.equal(item.rereview?.hash_changes, 0);
      assert.ok(Number(item.rereview?.weight) > 0);
      assert.ok(item.rereview?.requested_at && item.rereview?.last_reviewed_at);
      assert.deepEqual([item.approved_by_me, item.claim_rule], [false, null]);
      const [{ item: byHand }] = await tx.query<{
        item: { rereview: Record<string, unknown> };
      }>("select public.arcade_review_item('rereview', $1) as item", [
        handed.app,
      ]);
      assert.equal(byHand.rereview.source, "staff");
      assert.equal(byHand.rereview.week, null);
      assert.equal(
        JSON.stringify(byHand.rereview).includes("routine"),
        false,
        "never the staff reason",
      );
      const [{ item: release }] = await tx.query<{
        item: {
          rereview: unknown;
          approved_by_me: boolean;
          claim_rule: unknown;
        };
      }>("select public.arcade_review_item('release', $1) as item", [
        sampled.release,
      ]);
      assert.deepEqual(
        [release.rereview, release.approved_by_me, release.claim_rule],
        [null, false, null],
      );

      // The published game: when it was last reviewed, and whether it waits.
      const [{ published }] = await tx.query<{
        published: {
          data: {
            app_id: string;
            last_reviewed_at: string | null;
            rereview: Record<string, unknown> | null;
          }[];
        };
      }>("select public.arcade_published($1, null, 10) as published", [
        sampled.slug,
      ]);
      const shown = published.data.find((one) => one.app_id === sampled.app);
      await asSuperuser(tx);
      const [{ same }] = await tx.query<{ same: boolean }>(
        "select approved_at = $2::timestamptz as same from public.arcade_releases where id = $1",
        [sampled.release, shown?.last_reviewed_at],
      );
      assert.equal(same, true, "the approval, with no review since");
      assert.deepEqual(Object.keys(shown?.rereview ?? {}).sort(), [
        "requested_at",
        "source",
      ]);
      assert.equal(shown?.rereview?.source, "sample");

      // Coverage: five eligible games (the moved one is hidden).
      await act(tx, "authenticated", staff);
      const [{ coverage }] = await tx.query<{
        coverage: {
          apps: {
            app_id: string;
            days_since_review: number | null;
            waiting_since: string | null;
          }[];
          weeks: {
            week: string;
            quarterly: number;
            sampled: number;
            eligible: number;
            sample_size: number;
          }[];
        } & Record<string, unknown>;
      }>("select public.arcade_rereview_coverage() as coverage");
      assert.deepEqual(Object.keys(coverage).sort(), [
        "apps",
        "coming_due",
        "covered",
        "eligible",
        "floor_days",
        "overdue",
        "quarter_days",
        "sample_size",
        "waiting",
        "weeks",
      ]);
      assert.deepEqual(
        [coverage.quarter_days, coverage.floor_days, coverage.sample_size],
        [90, 77, 10],
      );
      assert.deepEqual(
        [
          coverage.eligible,
          coverage.covered,
          coverage.coming_due,
          coverage.overdue,
          coverage.waiting,
        ],
        [5, 3, 1, 2, 5],
      );
      assert.deepEqual(
        coverage.apps.map((one) => [one.app_id, one.days_since_review]),
        [
          [never.app, null],
          [overdue.app, 100],
          [comingDue.app, 80],
        ],
      );
      assert.ok(coverage.apps.every((one) => one.waiting_since));
      assert.deepEqual(
        [
          coverage.weeks[0].week,
          coverage.weeks[0].eligible,
          coverage.weeks[0].quarterly,
          coverage.weeks[0].sampled,
          coverage.weeks[0].sample_size,
        ],
        [await thisWeek(tx), 5, 3, 1, 10],
      );
      await act(tx, "authenticated", player);
      assert.equal(
        await refusal(tx, "select public.arcade_rereview_coverage()"),
        "42501 not_reviewer",
      );
      await act(tx, "anon");
      assert.equal(
        (await refusal(tx, "select public.arcade_rereview_coverage()"))?.slice(
          0,
          5,
        ),
        "42501",
      );
    });
  },
);

test(
  "the sample size is an ADMIN's setting from 0 to 10, on a passkey session",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const admin = await staffMember(tx, { role: "ADMIN" });
      const moderator = await staffMember(tx);
      const SETTINGS =
        "select public.set_arcade_settings($1::jsonb) as settings";
      const lines = async () => {
        await asSuperuser(tx);
        const [row] = await tx.query<{ n: number }>(
          `select count(*)::int as n from public.moderation_actions
            where moderator_id = $1 and action = 'ARCADE_ACCESS_CHANGED' and metadata ->> 'access' = 'settings'`,
          [admin],
        );
        return row.n;
      };
      for (const size of [0, 10]) {
        const before = await lines();
        await act(tx, "authenticated", admin, PASSKEY);
        const [{ settings }] = await tx.query<{
          settings: Record<string, unknown>;
        }>(SETTINGS, [JSON.stringify({ rereview_sample_size: size })]);
        assert.equal(settings.rereview_sample_size, size);
        assert.equal(await lines(), before + 1, "one audit line");
      }
      const before = await lines();
      await act(tx, "authenticated", admin, PASSKEY);
      for (const size of [11, -1, "3", 2.5, null])
        assert.equal(
          await refusalDetail(tx, SETTINGS, [
            JSON.stringify({ rereview_sample_size: size }),
          ]),
          "22023 fields_invalid rereview_sample_size",
          String(size),
        );
      assert.equal(await lines(), before);
      await act(tx, "authenticated", moderator, PASSKEY);
      assert.equal(
        await refusal(tx, SETTINGS, [
          JSON.stringify({ rereview_sample_size: 4 }),
        ]),
        "42501 admin_required",
      );
      await act(tx, "authenticated", admin, { passkey: false });
      assert.equal(
        await refusal(tx, SETTINGS, [
          JSON.stringify({ rereview_sample_size: 4 }),
        ]),
        "42501 passkey_required",
      );
      // The access view and the coverage read it.
      await act(tx, "authenticated", admin, PASSKEY);
      const [{ overview }] = await tx.query<{
        overview: { settings: Record<string, unknown> };
      }>("select public.arcade_access_overview() as overview");
      assert.equal(overview.settings.rereview_sample_size, 10);
      const [{ coverage }] = await tx.query<{
        coverage: { sample_size: number };
      }>("select public.arcade_rereview_coverage() as coverage");
      assert.equal(coverage.sample_size, 10);
    });
  },
);
