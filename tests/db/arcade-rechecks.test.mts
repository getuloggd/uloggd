import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, withRollback, type Tx } from "./harness.mts";
import {
  act,
  arcadeSettings,
  asSuperuser,
  checkResult,
  liveGame,
  refusal,
} from "./arcade-fixtures.mts";
import { staffCheck, staffMember } from "./arcade-staff-fixtures.mts";

/**
 * Re-checks (db/migrations/0127_arcade.sql, arcade.md 3.3 and 10.3): the
 * worker claims due apps; two invariant failures an hour apart hide a game, a
 * pass re-lists it, and a provider change together with a new TLS key hides
 * it until a re-review.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

type Recheck = {
  passed: boolean;
  app_id: string;
  slug: string;
  status_before: string;
  status_after: string;
  hidden_reason: string | null;
  restored_notified: boolean;
  origin_claimed: boolean;
  check_id: string;
};

/** One worker round for this app: claim, complete with `result`. */
async function recheck(
  tx: Tx,
  app: string,
  result = checkResult(),
): Promise<Recheck> {
  await asSuperuser(tx);
  await tx.query(
    "update public.arcade_apps set next_check_at = now() - interval '1 minute' where id = $1",
    [app],
  );
  await act(tx, "backend");
  const claimed = await tx.query<{ check_id: string; check_token: string }>(
    "select * from private.claim_arcade_rechecks(50)",
  );
  const [mine] = await Promise.all(
    claimed.map(async (row) => {
      const [target] = await tx.query<{ app_id: string; url: string }>(
        "select * from private.arcade_check_target($1, $2)",
        [row.check_id, row.check_token],
      );
      return { ...row, ...target };
    }),
  ).then((rows) => rows.filter((row) => row.app_id === app));
  assert.ok(mine, "the app was not claimed for a re-check");
  const [done] = await tx.query<{ answer: Record<string, unknown> }>(
    "select private.complete_arcade_url_check($1, $2, $3::jsonb) as answer",
    [mine.check_id, mine.check_token, JSON.stringify(result)],
  );
  await asSuperuser(tx);
  return {
    ...(done.answer as Omit<Recheck, "check_id">),
    check_id: mine.check_id,
  };
}

async function appState(tx: Tx, app: string) {
  await asSuperuser(tx);
  const [row] = await tx.query<{
    status: string;
    hidden_reason: string | null;
    first_failure_at: string | null;
    rereview_requested_at: string | null;
    next_check_at: string;
  }>(
    "select status, hidden_reason, first_failure_at, rereview_requested_at, next_check_at from public.arcade_apps where id = $1",
    [app],
  );
  return row;
}

test(
  "the worker claims due apps once, and schedules the next check a day on",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const answer = await recheck(tx, game.app);
      assert.equal(answer.passed, true);
      assert.equal(answer.status_after, "listed");
      const [check] = await tx.query<{
        kind: string;
        url: string;
        requested_by: string | null;
      }>(
        "select kind, url, requested_by from public.arcade_url_checks where id = $1",
        [answer.check_id],
      );
      assert.deepEqual(check, {
        kind: "scheduled",
        url: "https://pixel-quest.example.com/play/",
        requested_by: null,
      });
      const [next] = await tx.query<{ hours: number }>(
        "select extract(epoch from next_check_at - now()) / 3600 as hours from public.arcade_apps where id = $1",
        [game.app],
      );
      assert.ok(
        next.hours >= 21 && next.hours <= 27,
        `next check in ${next.hours} h`,
      );
      // Not due: not claimed.
      await act(tx, "backend");
      const again = await tx.query<{ check_id: string }>(
        "select * from private.claim_arcade_rechecks(50)",
      );
      await asSuperuser(tx);
      const ids = again.map((row) => row.check_id);
      const [ofThisApp] = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.arcade_url_checks where id = any($1::uuid[]) and app_id = $2",
        [ids, game.app],
      );
      assert.equal(ofThisApp.n, 0);
      // A report within the hour labels the check.
      await tx.query(
        "update public.arcade_apps set report_check_at = now() where id = $1",
        [game.app],
      );
      const reported = await recheck(tx, game.app);
      const [kind] = await tx.query<{ kind: string }>(
        "select kind from public.arcade_url_checks where id = $1",
        [reported.check_id],
      );
      assert.equal(kind.kind, "report");
    });
  },
);

test(
  "two invariant failures an hour apart hide the game; a pass lists it again",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const failing = checkResult({ framing: false });
      const first = await recheck(tx, game.app, failing);
      assert.equal(first.passed, false);
      assert.equal(
        (await appState(tx, game.app)).status,
        "listed",
        "one failure hid the game",
      );
      assert.ok((await appState(tx, game.app)).first_failure_at);
      // A second failure within the hour still does not.
      await recheck(tx, game.app, checkResult({ entry: false, status: 302 }));
      assert.equal((await appState(tx, game.app)).status, "listed");
      // An hour after the first, it does.
      await tx.query(
        "update public.arcade_apps set first_failure_at = now() - interval '61 minutes' where id = $1",
        [game.app],
      );
      const hidden = await recheck(tx, game.app, checkResult({ proof: false }));
      assert.deepEqual(
        [hidden.status_before, hidden.status_after],
        ["listed", "hidden"],
      );
      // The answer carries why, for the email that tells the developer.
      assert.equal(hidden.hidden_reason, "invariant");
      assert.equal((await appState(tx, game.app)).hidden_reason, "invariant");
      // Hidden: no launch, no frame.
      const player = (
        await tx.query<{ id: string }>(
          "select id from public.profiles where id <> $1 limit 1",
          [game.owner],
        )
      )[0].id;
      await act(tx, "authenticated", player);
      assert.equal(
        (
          await tx.query(
            "select * from public.arcade_frame_policy('live', $1)",
            [game.slug],
          )
        ).length,
        0,
      );
      // A pass lists it again and forgets the failures.
      const relisted = await recheck(tx, game.app);
      assert.deepEqual(
        [relisted.status_before, relisted.status_after],
        ["hidden", "listed"],
      );
      assert.equal(relisted.hidden_reason, null);
      // The developer was told it is back, so the email may say so too.
      assert.equal(relisted.restored_notified, true);
      const state = await appState(tx, game.app);
      assert.equal(state.hidden_reason, null);
      assert.equal(state.first_failure_at, null);
      const events = await tx.query<{ kind: string }>(
        "select kind from public.arcade_app_events where app_id = $1 and kind in ('auto_hidden', 'relisted') order by id",
        [game.app],
      );
      assert.deepEqual(
        events.map((e) => e.kind),
        ["auto_hidden", "relisted"],
      );
    });
  },
);

test(
  "a new provider with a new key hides the game until a re-review; either alone is a signal",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      // A new certificate on the same provider: nothing.
      await recheck(tx, game.app, checkResult({ spki: "spki-two" }));
      assert.equal((await appState(tx, game.app)).status, "listed");
      // The same key behind a new provider: nothing.
      await recheck(tx, game.app, checkResult({ provider: "otherhost.net" }));
      assert.equal((await appState(tx, game.app)).status, "listed");
      // Both: hidden, and a re-review asked for.
      const moved = await recheck(
        tx,
        game.app,
        checkResult({ provider: "otherhost.net", spki: "spki-two" }),
      );
      assert.deepEqual(
        [moved.status_before, moved.status_after],
        ["listed", "hidden"],
      );
      assert.equal(moved.hidden_reason, "provider_change");
      const state = await appState(tx, game.app);
      assert.equal(state.hidden_reason, "provider_change");
      assert.ok(state.rereview_requested_at);
      // A passing check does not list it again: only a re-review does (0128).
      const stillHidden = await recheck(
        tx,
        game.app,
        checkResult({ provider: "otherhost.net", spki: "spki-two" }),
      );
      assert.equal(stillHidden.status_after, "hidden");
      assert.equal(stillHidden.hidden_reason, "provider_change");
      const back = await recheck(tx, game.app);
      assert.equal(back.status_after, "hidden");
      assert.equal(
        (await appState(tx, game.app)).hidden_reason,
        "provider_change",
      );
      const [changed] = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.arcade_app_events where app_id = $1 and kind = 'provider_changed'",
        [game.app],
      );
      assert.ok(changed.n >= 1);
    });
  },
);

test(
  "a check of a release that is not live changes nothing about the game",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      await act(tx, "authenticated", game.owner);
      const [draft] = await tx.query<{ id: string }>(
        "select id from public.save_arcade_release($1, null, $2::jsonb)",
        [
          game.app,
          JSON.stringify({
            entry_url: "https://pixel-quest.example.com/next/",
            capabilities: [],
            scopes: [],
            orientation: "any",
            platforms: ["desktop"],
            third_parties: [],
            data_events_url: null,
            notes: "",
          }),
        ],
      );
      for (let i = 0; i < 3; i += 1) {
        const [begun] = await tx.query<{
          check_id: string;
          check_token: string;
        }>("select * from public.begin_arcade_url_check($1, $2, 'manual')", [
          game.app,
          draft.id,
        ]);
        await act(tx, "backend");
        await tx.query(
          "select private.complete_arcade_url_check($1, $2, $3::jsonb)",
          [
            begun.check_id,
            begun.check_token,
            JSON.stringify(checkResult({ framing: false })),
          ],
        );
        await asSuperuser(tx);
        await tx.query(
          "update public.arcade_apps set first_failure_at = now() - interval '2 hours' where id = $1",
          [game.app],
        );
        await act(tx, "authenticated", game.owner);
      }
      assert.equal((await appState(tx, game.app)).status, "listed");
      // And the backend's other functions refuse a malformed result.
      await act(tx, "authenticated", game.owner);
      const [begun] = await tx.query<{ check_id: string; check_token: string }>(
        "select * from public.begin_arcade_url_check($1, $2, 'manual')",
        [game.app, draft.id],
      );
      await act(tx, "backend");
      assert.equal(
        await refusal(
          tx,
          "select private.complete_arcade_url_check($1, $2, '[]'::jsonb)",
          [begun.check_id, begun.check_token],
        ),
        "22023 fields_invalid",
      );
    });
  },
);

test(
  "a scheduled check and a staff check move the game's updated_at alike: only with its status",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const staff = await staffMember(tx);
      // The developer reads updated_at, so its time must not tell a check
      // staff ran from one the schedule ran: each kind goes through the same
      // four checks, each starting from a day-old updated_at.
      const failing = checkResult({ framing: false });
      const runs = {
        scheduled: (result: ReturnType<typeof checkResult>) =>
          recheck(tx, game.app, result),
        staff: (result: ReturnType<typeof checkResult>) =>
          staffCheck(tx, staff, game.app, game.release, "staff", result),
      };
      const seen: Record<string, [string, string, boolean][]> = {};
      for (const [kind, run] of Object.entries(runs)) {
        seen[kind] = [];
        const step = async (
          result: ReturnType<typeof checkResult>,
          firstFailureAgo: string | null = null,
        ) => {
          await asSuperuser(tx);
          await tx.query(
            `update public.arcade_apps
                set updated_at = now() - interval '1 day',
                    first_failure_at = coalesce(now() - $2::interval, first_failure_at)
              where id = $1`,
            [game.app, firstFailureAgo],
          );
          await run(result);
          await asSuperuser(tx);
          const [row] = await tx.query<{
            status: string;
            hidden_reason: string;
            moved: boolean;
          }>(
            "select status, coalesce(hidden_reason, '') as hidden_reason, updated_at = now() as moved from public.arcade_apps where id = $1",
            [game.app],
          );
          seen[kind].push([row.status, row.hidden_reason, row.moved]);
        };
        // A pass, and a first failure: the status stays, and so does the time.
        await step(checkResult());
        await step(failing);
        // A failure an hour after the first hides the game, and a pass lists
        // it again: the status changed, which the developer is told anyway.
        await step(failing, "61 minutes");
        await step(checkResult());
      }
      assert.deepEqual(seen.scheduled, [
        ["listed", "", false],
        ["listed", "", false],
        ["hidden", "invariant", true],
        ["listed", "", true],
      ]);
      assert.deepEqual(seen.staff, seen.scheduled);
    });
  },
);

test(
  "a re-check records its host's registrable domain and network facts, and an old result changes neither the game nor its origin's domain",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx);
      const origin = "https://pixel-quest.example.com";
      // The previous build's checker: no domain, no facts, the game as it was.
      const old = await recheck(tx, game.app);
      assert.equal(old.status_after, "listed");
      const read = async (id: string) => {
        await asSuperuser(tx);
        const [row] = await tx.query<{
          registrable_domain: string | null;
          asns: string[] | null;
        }>(
          `select registrable_domain,
                  array(select a ->> 'asn' from jsonb_array_elements(network_facts -> 'addresses') a) as asns
             from public.arcade_url_checks where id = $1`,
          [id],
        );
        return row;
      };
      assert.deepEqual(await read(old.check_id), {
        registrable_domain: null,
        asns: [],
      });

      // With lookups on, this build's checker says what it found, and the
      // claimed origin keeps the registrable domain.
      await arcadeSettings(tx, { network_lookups: true });
      const base = checkResult();
      const found = await recheck(tx, game.app, {
        ...base,
        network: {
          ...base.network,
          registrable_domain: "example.com",
          facts: {
            domain: { registrar: "Example Registrar, Inc." },
            addresses: [{ address: "203.0.113.7", asn: 64500 }],
          },
        },
      } as ReturnType<typeof checkResult>);
      assert.equal(found.status_after, "listed");
      assert.deepEqual(await read(found.check_id), {
        registrable_domain: "example.com",
        asns: ["64500"],
      });
      const [{ domain }] = await tx.query<{ domain: string }>(
        "select registrable_domain as domain from private.arcade_origin_domains where origin = $1",
        [origin],
      );
      assert.equal(domain, "example.com");
      // A later result without it leaves the origin's domain as it was.
      await recheck(tx, game.app);
      const [{ still }] = await tx.query<{ still: string }>(
        "select registrable_domain as still from private.arcade_origin_domains where origin = $1",
        [origin],
      );
      assert.equal(still, "example.com");
    });
  },
);
