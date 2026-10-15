import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, withRollback, type Tx } from "./harness.mts";
import {
  act,
  approve,
  asSuperuser,
  check,
  consent,
  dataEvents,
  draftGame,
  freshSlug,
  launch,
  liveGame,
  person,
  refusal,
} from "./arcade-fixtures.mts";

/**
 * Data events (db/migrations/0127_arcade.sql, arcade.md 5.5): every path
 * that changes a player's grant tells the game's server, account deletion
 * included, and the worker delivers them under a lease. Deleting a developer
 * app or a developer's account removes the Arcade app and keeps its
 * evidence.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

/** A player with an `identify` grant for the game; answers the subject. */
async function grantedPlayer(tx: Tx, slug: string, nickname = "Lontra Veloz") {
  const player = await person(tx, 30);
  const record = await launch(tx, player, "live", slug);
  await consent(tx, record.instance_id, nickname);
  const [row] = await tx.query<{ subject: string }>(
    "select subject::text from public.arcade_grants where profile_id = $1",
    [player],
  );
  return { player, subject: row.subject };
}

/**
 * The claim reads one queue for every game, so events a browser run left in
 * the local database would be leased beside the test's own. Settling them
 * inside the test's transaction, which rolls back, keeps the claims about
 * this test's events only.
 */
async function quietQueue(tx: Tx) {
  await asSuperuser(tx);
  await tx.query(
    "update private.arcade_data_events set failed_at = now() where delivered_at is null and failed_at is null",
  );
}

/** Deletes an account as the server does: the backend role, as that account. */
async function deleteAccount(tx: Tx, id: string) {
  await act(tx, "backend", id, { mfa: true });
  await tx.query(`delete from uloggd_auth."user" where id = $1`, [id]);
  await asSuperuser(tx);
}

test(
  "revoke, rename, forget and account deletion each tell the game",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const first = await grantedPlayer(tx, game.slug);
      await act(tx, "authenticated", first.player);
      await tx.query("select public.set_arcade_nickname($1, 'Outro Nome')", [
        game.app,
      ]);
      await tx.query("select public.revoke_arcade_grant($1)", [game.app]);
      // Revoking twice says nothing new; forgetting deletes the grant.
      await tx.query("select public.revoke_arcade_grant($1)", [game.app]);
      await tx.query("select public.forget_arcade_grant($1)", [game.app]);
      assert.equal(
        (
          await tx.query(
            "select 1 from public.arcade_grants where profile_id = $1",
            [first.player],
          )
        ).length,
        0,
      );
      // The trigger's marker for the forget does not outlive it.
      const [marker] = await tx.query<{ value: string | null }>(
        "select current_setting('uloggd.arcade_forget', true) as value",
      );
      assert.ok(!marker.value);

      // Re-consent after forgetting: a new subject.
      const record = await launch(tx, first.player, "live", game.slug);
      await consent(tx, record.instance_id, "De Volta");
      const [renewed] = await tx.query<{ subject: string }>(
        "select subject::text from public.arcade_grants where profile_id = $1",
        [first.player],
      );
      assert.notEqual(renewed.subject, first.subject);

      // Deleting the account.
      const second = await grantedPlayer(tx, game.slug, "Segunda Pessoa");
      await deleteAccount(tx, second.player);

      assert.deepEqual(
        (await dataEvents(tx, game.app)).map((e) => [
          e.subject,
          e.event,
          e.nickname,
        ]),
        [
          [first.subject, "nickname_changed", "Outro Nome"],
          [first.subject, "grant_revoked", null],
          [first.subject, "grant_forgotten", null],
          [second.subject, "account_deleted", null],
        ],
      );
      // The deleted account's plays stay, without the account.
      const [plays] = await tx.query<{ anonymous: number }>(
        "select count(*)::int as anonymous from public.arcade_plays where app_id = $1 and profile_id is null",
        [game.app],
      );
      assert.equal(plays.anonymous, 1);
    });
  },
);

test(
  "a revoked grant's re-consent is not a rename, and a rename while revoked is refused",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const one = await grantedPlayer(tx, game.slug);
      await act(tx, "authenticated", one.player);
      await tx.query("select public.revoke_arcade_grant($1)", [game.app]);
      assert.equal(
        await refusal(
          tx,
          "select public.set_arcade_nickname($1, 'Escondido')",
          [game.app],
        ),
        "42501 grant_required",
      );
      const record = await launch(tx, one.player, "live", game.slug);
      await consent(tx, record.instance_id, "Lontra Veloz");
      const [kept] = await tx.query<{
        subject: string;
        revoked_at: string | null;
      }>(
        "select subject::text, revoked_at from public.arcade_grants where profile_id = $1",
        [one.player],
      );
      assert.equal(kept.subject, one.subject, "revoking changed the subject");
      assert.equal(kept.revoked_at, null);
      assert.deepEqual(
        (await dataEvents(tx, game.app)).map((e) => e.event),
        ["grant_revoked"],
      );
    });
  },
);

test(
  "the worker leases events, delivers them, and retries on a schedule until failure",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietQueue(tx);
      const game = await liveGame(tx);
      const one = await grantedPlayer(tx, game.slug);
      await act(tx, "authenticated", one.player);
      await tx.query("select public.revoke_arcade_grant($1)", [game.app]);

      await act(tx, "backend");
      const leased = await tx.query<{ event_id: string; lease_token: string }>(
        "select * from private.claim_arcade_data_events(10)",
      );
      assert.equal(leased.length, 1);
      const [{ event_id: id, lease_token: token }] = leased;
      // Leased: nobody else gets it.
      assert.equal(
        (await tx.query("select * from private.claim_arcade_data_events(10)"))
          .length,
        0,
      );
      const [payload] = await tx.query<{ payload: Record<string, unknown> }>(
        "select private.arcade_data_event_payload($1, $2) as payload",
        [id, token],
      );
      assert.equal(
        payload.payload.url,
        "https://api.studio.example.com/uloggd/events",
      );
      assert.equal(payload.payload.subject, one.subject);
      assert.equal(payload.payload.event, "grant_revoked");
      assert.equal(payload.payload.app_id, game.app);
      const wrong = "00000000-0000-4000-8000-000000000000";
      const [none] = await tx.query<{ payload: unknown }>(
        "select private.arcade_data_event_payload($1, $2) as payload",
        [id, wrong],
      );
      assert.equal(none.payload, null);
      assert.equal(
        await refusal(
          tx,
          "select private.complete_arcade_data_event($1, $2, true, null)",
          [id, wrong],
        ),
        "55006 lease_lost",
      );

      // A failure schedules a retry a minute later and gives the lease up.
      // It is the app's first failure of the day, so the owner is emailed
      // now, while the retries go on (5.5), not once the event gives up.
      const [retry] = await tx.query<{ outcome: Record<string, unknown> }>(
        "select private.complete_arcade_data_event($1, $2, false, 'status_500') as outcome",
        [id, token],
      );
      assert.deepEqual(retry.outcome, {
        state: "retry",
        app_id: game.app,
        first_failure_today: true,
      });
      assert.equal(
        await refusal(
          tx,
          "select private.complete_arcade_data_event($1, $2, true, null)",
          [id, token],
        ),
        "55006 lease_lost",
        "a lease was used twice",
      );
      await asSuperuser(tx);
      const [scheduled] = await tx.query<{
        attempts: number;
        due_in: number;
        last_error: string;
      }>(
        `select attempts, round(extract(epoch from next_attempt_at - now()))::int as due_in, last_error
         from private.arcade_data_events where id = $1`,
        [id],
      );
      assert.deepEqual(scheduled, {
        attempts: 1,
        due_in: 60,
        last_error: "status_500",
      });

      // Seven days after its first attempt (0129: not after it was written),
      // the next failure is final. The owner was emailed at the first
      // failure today; a day later they are emailed again.
      await tx.query(
        "update private.arcade_data_events set created_at = now() - interval '7 days', first_attempted_at = now() - interval '7 days', next_attempt_at = now() - interval '1 second' where id = $1",
        [id],
      );
      await tx.query(
        "update public.arcade_apps set data_events_mailed_at = now() - interval '25 hours' where id = $1",
        [game.app],
      );
      await act(tx, "backend");
      const [again] = await tx.query<{ lease_token: string }>(
        "select * from private.claim_arcade_data_events(10)",
      );
      const [failed] = await tx.query<{ outcome: Record<string, unknown> }>(
        "select private.complete_arcade_data_event($1, $2, false, 'timeout') as outcome",
        [id, again.lease_token],
      );
      assert.deepEqual(failed.outcome, {
        state: "failed",
        app_id: game.app,
        first_failure_today: true,
      });

      // The owner sees the count, not the players.
      await act(tx, "authenticated", game.owner);
      const [view] = await tx.query<{
        view: { data_events: Record<string, unknown> };
      }>("select public.arcade_owner_view($1) as view", [game.app]);
      assert.deepEqual(view.view.data_events, {
        pending: 0,
        failed: 1,
        oldest_pending_at: null,
        held: 0,
      });

      // A second failure the same day is not the first.
      const two = await grantedPlayer(tx, game.slug, "Outra Pessoa");
      await act(tx, "authenticated", two.player);
      await tx.query("select public.revoke_arcade_grant($1)", [game.app]);
      await asSuperuser(tx);
      await tx.query(
        "update private.arcade_data_events set created_at = now() - interval '8 days' where subject = $1",
        [two.subject],
      );
      await act(tx, "backend");
      const [lease] = await tx.query<{ event_id: string; lease_token: string }>(
        "select * from private.claim_arcade_data_events(10)",
      );
      const [second] = await tx.query<{ outcome: Record<string, unknown> }>(
        "select private.complete_arcade_data_event($1, $2, false, 'timeout') as outcome",
        [lease.event_id, lease.lease_token],
      );
      assert.equal(second.outcome.first_failure_today, false);

      // Delivered is final.
      const three = await grantedPlayer(tx, game.slug, "Terceira");
      await act(tx, "authenticated", three.player);
      await tx.query("select public.forget_arcade_grant($1)", [game.app]);
      await act(tx, "backend");
      const [delivery] = await tx.query<{
        event_id: string;
        lease_token: string;
      }>("select * from private.claim_arcade_data_events(10)");
      const [delivered] = await tx.query<{ outcome: Record<string, unknown> }>(
        "select private.complete_arcade_data_event($1, $2, true, null) as outcome",
        [delivery.event_id, delivery.lease_token],
      );
      assert.equal(delivered.outcome.state, "delivered");
      assert.equal(
        (await tx.query("select * from private.claim_arcade_data_events(10)"))
          .length,
        0,
      );
    });
  },
);

test(
  "a developer app with an Arcade app is deleted only after removal",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const one = await grantedPlayer(tx, game.slug);
      await act(tx, "authenticated", game.owner);
      assert.equal(
        await refusal(tx, "delete from public.developer_apps where id = $1", [
          game.app,
        ]),
        "42501 remove_from_arcade_first",
      );
      const [removed] = await tx.query<{
        status: string;
        removed_reason: string;
      }>("select * from public.remove_arcade_app($1)", [game.app]);
      assert.deepEqual(
        [removed.status, removed.removed_reason],
        ["removed", "owner"],
      );
      const deleted = await tx.query(
        "delete from public.developer_apps where id = $1 returning id",
        [game.app],
      );
      assert.equal(deleted.length, 1);
      // The evidence stays; the grant stays the player's to revoke or forget.
      await asSuperuser(tx);
      const [evidence] = await tx.query<{
        developer_app_id: string | null;
        status: string;
        listings: number;
        releases: number;
      }>(
        `select a.developer_app_id, a.status,
              (select count(*)::int from public.arcade_listings l where l.app_id = a.id) as listings,
              (select count(*)::int from public.arcade_releases r where r.app_id = a.id) as releases
         from public.arcade_apps a where a.id = $1`,
        [game.app],
      );
      assert.deepEqual(evidence, {
        developer_app_id: null,
        status: "removed",
        listings: 1,
        releases: 1,
      });
      assert.equal(
        (
          await tx.query(
            "select 1 from public.arcade_grants where profile_id = $1",
            [one.player],
          )
        ).length,
        1,
      );
      // Removed: nobody launches it, and the owner changes nothing.
      await act(tx, "authenticated", one.player);
      assert.equal(
        await refusal(
          tx,
          "select public.launch_arcade_app('live', $1, 'desktop', 'en')",
          [game.slug],
        ),
        "42501 not_playable",
      );
      await act(tx, "authenticated", game.owner);
      assert.equal(
        await refusal(tx, "select * from public.submit_arcade_listing($1)", [
          game.app,
        ]),
        "P0002 app_not_found",
      );
    });
  },
);

test(
  "deleting a developer's account removes their game and tells its players' games",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const one = await grantedPlayer(tx, game.slug);
      await deleteAccount(tx, game.owner);
      const [app] = await tx.query<{
        status: string;
        removed_reason: string;
        profile_id: string | null;
        developer_app_id: string | null;
      }>(
        "select status, removed_reason, profile_id, developer_app_id from public.arcade_apps where id = $1",
        [game.app],
      );
      assert.deepEqual(app, {
        status: "removed",
        removed_reason: "account_deleted",
        profile_id: null,
        developer_app_id: null,
      });
      const [slug] = await tx.query<{ app_id: string }>(
        "select app_id from private.arcade_retired_slugs where slug = $1",
        [game.slug],
      );
      assert.equal(slug.app_id, game.app);
      // Its origin now belongs to nobody.
      const [origin] = await tx.query<{
        app_id: string;
        profile_id: string | null;
      }>(
        "select app_id, profile_id from private.arcade_origins where origin = 'https://pixel-quest.example.com'",
      );
      assert.deepEqual(origin, { app_id: game.app, profile_id: null });
      assert.equal(
        (
          await tx.query(
            "select 1 from public.arcade_grants where app_id = $1",
            [game.app],
          )
        ).length,
        0,
      );
      assert.deepEqual(
        (await dataEvents(tx, game.app)).map((e) => [e.subject, e.event]),
        [[one.subject, "grant_revoked"]],
      );
      // The listing's images went with the account's other media.
      assert.equal(
        (
          await tx.query(
            "select 1 from public.arcade_app_media where app_id = $1",
            [game.app],
          )
        ).length,
        0,
      );
    });
  },
);

test(
  "one player's events reach the game one at a time, in the order they happened",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietQueue(tx);
      const game = await liveGame(tx);
      const one = await grantedPlayer(tx, game.slug);
      const two = await grantedPlayer(tx, game.slug, "Outra Pessoa");
      // A rename, then Esquecer, within the same minute.
      await act(tx, "authenticated", one.player);
      await tx.query("select public.set_arcade_nickname($1, 'Outro Nome')", [
        game.app,
      ]);
      await tx.query("select public.forget_arcade_grant($1)", [game.app]);

      const claimed = async () => {
        await act(tx, "backend");
        const leases = await tx.query<{
          event_id: string;
          lease_token: string;
        }>("select * from private.claim_arcade_data_events(10)");
        await asSuperuser(tx);
        const events = await tx.query<{
          id: string;
          subject: string;
          event: string;
        }>(
          "select id::text, subject::text, event from private.arcade_data_events where id = any($1::uuid[]) order by created_at",
          [leases.map((lease) => lease.event_id)],
        );
        return events.map((event) => ({
          ...event,
          token: leases.find((lease) => lease.event_id === event.id)!
            .lease_token,
        }));
      };

      // Both are due; only the rename is leased.
      const first = await claimed();
      assert.deepEqual(
        first.map((event) => [event.subject, event.event]),
        [[one.subject, "nickname_changed"]],
      );
      // While it is out, the forget waits, on every replica.
      assert.deepEqual(await claimed(), []);

      // It fails: the forget still waits for its retry, a later event of
      // another player does not.
      await act(tx, "backend");
      await tx.query(
        "select private.complete_arcade_data_event($1, $2, false, 'http_500')",
        [first[0].id, first[0].token],
      );
      await act(tx, "authenticated", two.player);
      await tx.query("select public.revoke_arcade_grant($1)", [game.app]);
      const other = await claimed();
      assert.deepEqual(
        other.map((event) => [event.subject, event.event]),
        [[two.subject, "grant_revoked"]],
      );

      // The retry is delivered, and only then the forget.
      await tx.query(
        "update private.arcade_data_events set next_attempt_at = now() - interval '1 second' where id = $1",
        [first[0].id],
      );
      const retried = await claimed();
      assert.deepEqual(
        retried.map((event) => event.event),
        ["nickname_changed"],
      );
      await act(tx, "backend");
      await tx.query(
        "select private.complete_arcade_data_event($1, $2, true, null)",
        [retried[0].id, retried[0].token],
      );
      assert.deepEqual(
        (await claimed()).map((event) => [event.subject, event.event]),
        [[one.subject, "grant_forgotten"]],
      );
    });
  },
);

test("a consent that renames counts as a rename", skip, async () => {
  await withRollback(async (tx) => {
    const game = await liveGame(tx);
    const one = await grantedPlayer(tx, game.slug);
    await act(tx, "authenticated", one.player);
    for (let i = 0; i < 10; i += 1)
      await tx.query("select public.set_arcade_nickname($1, $2)", [
        game.app,
        `Nome ${i}`,
      ]);
    const record = await launch(tx, one.player, "live", game.slug);
    const CONSENT_AS = `select public.grant_arcade_scopes($1, array['identify'], $2, '2026-10-13', '${"a".repeat(64)}')`;
    // The eleventh rename of the day, through the consent, is refused.
    assert.equal(
      (
        await refusal(tx, CONSENT_AS, [record.instance_id, "Pela Consent"])
      )?.slice(0, 5),
      "53400",
    );
    // Consenting again under the nickname held is no rename.
    assert.equal(
      await refusal(tx, CONSENT_AS, [record.instance_id, "Nome 9"]),
      null,
    );
    assert.equal(
      (await dataEvents(tx, game.app)).filter(
        (event) => event.event === "nickname_changed",
      ).length,
      10,
    );
  });
});

/**
 * The owner's own grant on a game with no events URL yet (a draft release
 * names one, but only a live or approved release's counts): a test play,
 * consent, then a revoke, which writes one event. Answers the game.
 */
async function heldEvent(tx: Tx) {
  const game = await draftGame(tx);
  await check(tx, game.owner, game.app, game.release, "manual");
  const record = await launch(tx, game.owner, "test", game.release);
  await consent(tx, record.instance_id);
  await tx.query("select public.revoke_arcade_grant($1)", [game.app]);
  await asSuperuser(tx);
  return game;
}

/** What the worker leases now, of this app's events. */
async function leasedOf(tx: Tx, app: string) {
  await act(tx, "backend");
  const leases = await tx.query<{ event_id: string; lease_token: string }>(
    "select * from private.claim_arcade_data_events(10)",
  );
  await asSuperuser(tx);
  const mine = await tx.query<{ id: string }>(
    "select id::text from private.arcade_data_events where id = any($1::uuid[]) and app_id = $2",
    [leases.map((lease) => lease.event_id), app],
  );
  return leases.filter((lease) =>
    mine.some((row) => row.id === lease.event_id),
  );
}

test(
  "an event of a game with no events URL waits unleased, and gets its week once a URL exists",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietQueue(tx);
      const game = await heldEvent(tx);
      const ownerView = async () => {
        await act(tx, "authenticated", game.owner);
        const [row] = await tx.query<{
          view: { data_events: Record<string, unknown> };
        }>("select public.arcade_owner_view($1) as view", [game.app]);
        return row.view.data_events;
      };

      // Held: never leased, never attempted, nobody emailed, however long it
      // waits. Still pending, as v1 has always counted it, and `held` says
      // it waits for a URL.
      assert.deepEqual(await leasedOf(tx, game.app), []);
      const waiting = await ownerView();
      assert.deepEqual(
        [waiting.pending, waiting.failed, waiting.held],
        [1, 0, 1],
      );
      assert.ok(waiting.oldest_pending_at, "the held event is the oldest");
      await asSuperuser(tx);
      await tx.query(
        "update private.arcade_data_events set created_at = now() - interval '10 days', next_attempt_at = now() - interval '10 days' where app_id = $1",
        [game.app],
      );
      assert.deepEqual(await leasedOf(tx, game.app), []);
      const [waited] = await tx.query<{
        attempts: number;
        first_attempted_at: string | null;
        mailed: string | null;
      }>(
        `select e.attempts, e.first_attempted_at, a.data_events_mailed_at as mailed
           from private.arcade_data_events e join public.arcade_apps a on a.id = e.app_id
          where e.app_id = $1`,
        [game.app],
      );
      assert.deepEqual(waited, {
        attempts: 0,
        first_attempted_at: null,
        mailed: null,
      });

      // A release naming a URL is approved: the event is due, and leased.
      await approve(tx, game.release);
      const due = await ownerView();
      assert.equal(due.pending, 1);
      assert.equal(due.held, 0);
      assert.ok(due.oldest_pending_at);
      const [lease] = await leasedOf(tx, game.app);
      assert.ok(lease, "leased once a URL exists");
      const [stamped] = await tx.query<{ first: boolean }>(
        "select first_attempted_at = now() as first from private.arcade_data_events where id = $1",
        [lease.event_id],
      );
      assert.equal(stamped.first, true);

      // Ten days held is not ten days of retries: the first failure is a
      // retry, not final. It is the app's first failure, so the owner is
      // told, once, as for any first failure (5.5).
      await act(tx, "backend");
      const [failed] = await tx.query<{ outcome: Record<string, unknown> }>(
        "select private.complete_arcade_data_event($1, $2, false, 'http_500') as outcome",
        [lease.event_id, lease.lease_token],
      );
      assert.deepEqual(failed.outcome, {
        state: "retry",
        app_id: game.app,
        first_failure_today: true,
      });
    });
  },
);

test(
  "an event already retrying before 0129 keeps its week; one never attempted starts its own",
  skip,
  async () => {
    await withRollback(async (tx) => {
      await quietQueue(tx);
      const game = await liveGame(tx, {
        url: `https://${freshSlug("week")}.example.com/play/`,
      });
      const retrying = await grantedPlayer(tx, game.slug, "Primeira");
      const fresh = await grantedPlayer(tx, game.slug, "Segunda");
      for (const who of [retrying, fresh]) {
        await act(tx, "authenticated", who.player);
        await tx.query("select public.revoke_arcade_grant($1)", [game.app]);
      }
      // Both written eight days ago; the first was attempted twice by the
      // previous build, which stamped no first attempt.
      await asSuperuser(tx);
      await tx.query(
        `update private.arcade_data_events
            set created_at = now() - interval '8 days',
                next_attempt_at = now() - interval '1 second',
                attempts = case when subject = $2 then 2 else 0 end,
                first_attempted_at = null
          where app_id = $1`,
        [game.app, retrying.subject],
      );
      const leases = await leasedOf(tx, game.app);
      assert.equal(leases.length, 2);
      const stamped = await tx.query<{
        subject: string;
        from_written: boolean;
      }>(
        `select subject::text, first_attempted_at = created_at as from_written
           from private.arcade_data_events where app_id = $1 order by subject`,
        [game.app],
      );
      assert.deepEqual(
        Object.fromEntries(
          stamped.map((row) => [row.subject, row.from_written]),
        ),
        { [retrying.subject]: true, [fresh.subject]: false },
      );
      // So the one that was retrying fails now, past its seven days, and the
      // other retries.
      await act(tx, "backend");
      const outcomes: Record<string, unknown> = {};
      for (const lease of leases) {
        const [row] = await tx.query<{ outcome: { state: string } }>(
          "select private.complete_arcade_data_event($1, $2, false, 'http_500') as outcome",
          [lease.event_id, lease.lease_token],
        );
        await asSuperuser(tx);
        const [{ subject }] = await tx.query<{ subject: string }>(
          "select subject::text from private.arcade_data_events where id = $1",
          [lease.event_id],
        );
        outcomes[subject] = row.outcome.state;
        await act(tx, "backend");
      }
      assert.deepEqual(outcomes, {
        [retrying.subject]: "failed",
        [fresh.subject]: "retry",
      });
    });
  },
);

test(
  "the prune drops a held event 30 days after its first attempt or its writing, and keeps a younger one, or one with a URL",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const held = await heldEvent(tx);
      // Three more held events: the owner consents again and renames.
      for (const nickname of ["Outro Nome", "Mais Um Nome", "Nome Final"]) {
        const record = await launch(tx, held.owner, "test", held.release);
        await consent(tx, record.instance_id, nickname);
      }
      await asSuperuser(tx);
      const events = await tx.query<{ id: string }>(
        "select id::text from private.arcade_data_events where app_id = $1 order by created_at, id",
        [held.app],
      );
      assert.equal(events.length, 4);
      const [old, young, triedLongAgo, triedLately] = events.map(
        (event) => event.id,
      );
      await tx.query(
        "update private.arcade_data_events set created_at = now() - interval '31 days' where id = $1",
        [old],
      );
      await tx.query(
        "update private.arcade_data_events set created_at = now() - interval '29 days' where id = $1",
        [young],
      );
      // Two attempted while a URL existed and held again since it went: the
      // 30 days run from the first attempt, so the one attempted 31 days ago
      // goes (its seven days are long over) and the one attempted 29 days
      // ago stays, though both were written 40 days ago.
      for (const [id, days, attempts] of [
        [triedLongAgo, 31, 3],
        [triedLately, 29, 1],
      ] as const)
        await tx.query(
          `update private.arcade_data_events
              set created_at = now() - interval '40 days',
                  first_attempted_at = now() - make_interval(days => $2::int),
                  attempts = $3, last_error = 'http_500'
            where id = $1`,
          [id, days, attempts],
        );
      // An event of a game with a URL is never dropped unattempted.
      const live = await liveGame(tx, {
        url: `https://${freshSlug("held")}.example.com/play/`,
      });
      const player = await person(tx, 30);
      const played = await launch(tx, player, "live", live.slug);
      await consent(tx, played.instance_id);
      await tx.query("select public.revoke_arcade_grant($1)", [live.app]);
      await asSuperuser(tx);
      await tx.query(
        "update private.arcade_data_events set created_at = now() - interval '31 days' where app_id = $1",
        [live.app],
      );

      await act(tx, "backend");
      await tx.query("select private.prune_arcade()");
      await asSuperuser(tx);
      const left = await tx.query<{ id: string }>(
        "select id::text from private.arcade_data_events where app_id = any($1::uuid[]) order by app_id",
        [[held.app, live.app]],
      );
      assert.equal(left.length, 3);
      for (const kept of [young, triedLately])
        assert.ok(
          left.some((row) => row.id === kept),
          kept,
        );
      for (const gone of [old, triedLongAgo])
        assert.equal(
          left.some((row) => row.id === gone),
          false,
          gone,
        );
    });
  },
);
