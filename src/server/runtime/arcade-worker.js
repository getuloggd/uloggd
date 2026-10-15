/* Plain Node launcher, copied without bundling into the standalone deployment. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { createRequire } = require("node:module");
const path = require("node:path");
const { postgresConnection } = require("../db/postgres-tls.js");
const { internalFetcher } = require("./internal-origin.js");

/**
 * Arcade's background work, started by the launcher on every replica
 * (docs/architecture/arcade.md 9.6):
 *
 * - every 60 s, the URL re-checks that are due, claimed with
 *   `private.claim_arcade_rechecks(4)`, each posted to this replica's
 *   `POST /api/arcade/recheck` (at the address `internal-origin.js` finds,
 *   which is not always the loopback), which runs the check and completes it;
 * - then the report holds that are due, settled in the database by
 *   `private.settle_arcade_report_holds(10)` (0132), which hides each game
 *   its reports still hold. A try-lock in the function makes any other
 *   replica's call at the same moment answer nothing, and rows another
 *   transaction holds are skipped until the next minute, so it never waits
 *   and is safe on every replica. Its failures are its own, as the draw's;
 * - then the data events to deliver to developers, claimed with
 *   `private.claim_arcade_data_events(10)` and posted to
 *   `/api/arcade/deliver-event`, which signs and sends them;
 * - hourly, `private.prune_arcade()`;
 * - hourly too, after the prune, `private.sample_arcade_rereviews()`, the
 *   weekly re-review draw. Every replica asks; the database makes it once a
 *   week: a try-lock and the week's ledger row, in the draw's own
 *   transaction, so the replica that loses the race, or asks later in the
 *   week, gets null back. Its failures are its own: they never hold up the
 *   claims or the prune, and a draw that failed waits for the next hour.
 *
 * Every claim carries a token and a lease in PostgreSQL, so N replicas
 * running this at once share the work without knowing about each other, and
 * a claim lost with a dying replica is claimed again when its lease ends.
 * The worker only claims and hands over; the routes hold the logic and the
 * completion, and the URL a check fetches always comes from the claimed row.
 *
 * It needs `DATABASE_URL` and `ARCADE_DISPATCH_SECRET`; data events also
 * need `ARCADE_ID_KEYS`, without which the route cannot sign them, so they
 * are left unclaimed rather than leased and failed.
 */
function startArcadeWorker({
  port,
  env = process.env,
  fetcher = fetch,
  pool: suppliedPool,
  startDelayMs = 5_000,
  intervalMs = 60_000,
  now = Date.now,
} = {}) {
  if (!env.DATABASE_URL || !env.ARCADE_DISPATCH_SECRET)
    return { stop: async () => {} };
  const { Pool } = suppliedPool
    ? {}
    : createRequire(
        path.resolve(__dirname, "../../../.next/standalone/server.js"),
      )("pg");
  const pool =
    suppliedPool ??
    new Pool({
      ...postgresConnection(env),
      max: 1,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
      onConnect: async (client) => {
        await client.query(
          "set role uloggd_backend; set time zone 'UTC'; set statement_timeout='8s'; set lock_timeout='8s'",
        );
      },
    });
  pool.on?.("error", () => {});
  const send = internalFetcher({ port, env, fetcher });
  let stopped = false;
  let timer;
  let running;
  let lastPruned = -Infinity;
  let lastSampled = -Infinity;
  let failures = 0;
  let refusals = 0;
  let samplingFailures = 0;
  let holdFailures = 0;
  const pending = new Set();
  const PRUNE_EVERY_MS = 60 * 60_000;
  const SAMPLE_EVERY_MS = 60 * 60_000;

  /** One claimed job to this replica's route. The status, or 0 if none. */
  async function post(route, id, token) {
    // Claimed while stop() ran: the web workers are going away, so the claim
    // is left to its lease rather than posted where nothing will finish it.
    if (stopped) return 0;
    const controller = new AbortController();
    pending.add(controller);
    // A check fetches up to ten resources at 5 s each, a few at a time.
    const timeout = setTimeout(() => controller.abort(), 75_000);
    timeout.unref?.();
    try {
      const response = await send(`/api/arcade/${route}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-arcade-secret": env.ARCADE_DISPATCH_SECRET,
        },
        body: JSON.stringify({ id, token }),
        signal: controller.signal,
      });
      await response.body?.cancel?.();
      return response.status;
    } catch {
      return 0;
    } finally {
      clearTimeout(timeout);
      pending.delete(controller);
    }
  }

  /**
   * The weekly re-review draw, asked for at most hourly. It catches its own
   * errors, so a draw that fails (the function missing before its
   * migration, a lock or statement timeout) leaves the claims, the prune and
   * the shared failure count alone. The hour starts again whatever the
   * outcome: the week has days to run, and a failure retried every minute
   * would cost the database an error, or up to a statement timeout, each
   * time.
   */
  async function sample() {
    try {
      const { rows } = await pool.query(
        "select private.sample_arcade_rereviews() as value",
      );
      samplingFailures = 0;
      // Null: another replica holds the draw, or this week was drawn.
      const week = rows[0]?.value;
      if (week)
        console.info(
          `[arcade] re-reviews for the week of ${week.week}: ${week.quarterly} quarterly, ${week.sampled} sampled`,
        );
    } catch {
      samplingFailures = Math.min(samplingFailures + 1, 5);
      if (samplingFailures === 1)
        console.warn("[arcade] re-review sampling failed; it will be retried");
    } finally {
      lastSampled = now();
    }
  }

  /**
   * The report holds that are due, every tick. It catches its own errors, as
   * the draw does, so a failure (the function missing before 0132, a
   * timeout) leaves the data events, the prune, the draw and the shared
   * failure count alone, and is said once per run of failures. Unlike the
   * draw it is asked again on the next tick: a hold is due within minutes
   * of its reports, and the function costs one try-lock when nothing is due.
   *
   * The games it hid keep their cached frame policy and play state in Redis
   * for at most the keys' 30 s: this process has no Redis client, and the
   * routes that forget a game's keys do so for a change they made
   * themselves. Its count is logged, never a game.
   */
  async function settleHolds() {
    try {
      const { rows } = await pool.query(
        "select * from private.settle_arcade_report_holds(10)",
      );
      holdFailures = 0;
      if (rows.length)
        console.info(`[arcade] report holds hid ${rows.length} game(s)`);
    } catch {
      holdFailures = Math.min(holdFailures + 1, 5);
      if (holdFailures === 1)
        console.warn("[arcade] report holds paused; they will be retried");
    }
  }

  async function tick() {
    try {
      const statuses = [];
      const { rows: checks } = await pool.query(
        "select * from private.claim_arcade_rechecks(4)",
      );
      statuses.push(
        ...(await Promise.all(
          checks.map((row) => post("recheck", row.check_id, row.check_token)),
        )),
      );
      // Stopped mid-tick: claim nothing more, prune nothing, and do not count
      // the posts stop() aborted as refusals. The finally below does not
      // schedule another tick.
      if (stopped) return;
      await settleHolds();
      if (stopped) return;
      if (env.ARCADE_ID_KEYS) {
        const { rows: events } = await pool.query(
          "select * from private.claim_arcade_data_events(10)",
        );
        statuses.push(
          ...(await Promise.all(
            events.map((row) =>
              post("deliver-event", row.event_id, row.lease_token),
            ),
          )),
        );
        if (stopped) return;
      }
      // 204 done, 202 retry scheduled, 409 lease already lost: all settled.
      // Anything else leaves the claim to expire and be taken again.
      if (statuses.some((status) => ![204, 202, 409].includes(status))) {
        refusals = Math.min(refusals + 1, 5);
        if (refusals === 1)
          console.warn(
            "[arcade] a route did not finish a claimed job; it will be retried",
          );
      } else refusals = 0;
      if (now() - lastPruned >= PRUNE_EVERY_MS) {
        await pool.query("select private.prune_arcade()");
        lastPruned = now();
      }
      failures = 0;
      if (stopped) return;
      if (now() - lastSampled >= SAMPLE_EVERY_MS) await sample();
    } catch {
      failures = Math.min(failures + 1, 5);
      if (failures === 1)
        console.warn("[arcade] background work paused; claims will be retried");
    } finally {
      running = undefined;
      if (!stopped) {
        timer = setTimeout(() => {
          running = tick();
        }, intervalMs);
        timer.unref?.();
      }
    }
  }
  // Let the web workers become ready before the first claim.
  timer = setTimeout(() => {
    running = tick();
  }, startDelayMs);
  timer.unref?.();
  return {
    stop: async () => {
      stopped = true;
      clearTimeout(timer);
      for (const controller of pending) controller.abort();
      await running;
      await pool.end();
    },
  };
}

module.exports = { startArcadeWorker };
