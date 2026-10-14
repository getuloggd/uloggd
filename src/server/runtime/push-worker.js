/* Plain Node launcher, copied without bundling into the standalone deployment. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { createRequire } = require("node:module");
const path = require("node:path");
const { postgresConnection } = require("../db/postgres-tls.js");
const { internalFetcher } = require("./internal-origin.js");

/** One bounded pool in the launcher; jobs survive process exits in PostgreSQL. */
function startPushWorker({
  port,
  env = process.env,
  fetcher = fetch,
  pool: suppliedPool,
} = {}) {
  if (
    !env.DATABASE_URL ||
    !env.PUSH_DISPATCH_SECRET ||
    !env.VAPID_PUBLIC_KEY ||
    !env.VAPID_PRIVATE_KEY
  )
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
  pool.on("error", () => {});
  const send = internalFetcher({ port, env, fetcher });
  let stopped = false;
  let timer;
  let running;
  let lastPruned = 0;
  let failures = 0;
  const pending = new Set();

  async function deliver(job) {
    const controller = new AbortController();
    pending.add(controller);
    const timeout = setTimeout(() => controller.abort(), 75_000);
    timeout.unref();
    let errorCode;
    try {
      const response = await send("/api/push/dispatch", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-push-secret": env.PUSH_DISPATCH_SECRET,
        },
        body: JSON.stringify({
          notification_id: job.notification_id,
          lease_token: job.lease_token,
        }),
        signal: controller.signal,
      });
      await response.body?.cancel();
      if (response.status === 204) {
        await pool.query(
          "select private.complete_push_job($1::uuid,$2::uuid)",
          [job.notification_id, job.lease_token],
        );
        return;
      }
      errorCode =
        response.status === 503 ? "service_unavailable" : "delivery_failed";
    } catch {
      errorCode = controller.signal.aborted
        ? "request_timeout"
        : "delivery_failed";
    } finally {
      clearTimeout(timeout);
      pending.delete(controller);
    }
    // If even this write fails, lease expiry makes the job claimable again.
    await pool.query(
      "select private.fail_push_job($1::uuid,$2::uuid,$3::text)",
      [job.notification_id, job.lease_token, errorCode],
    );
  }

  async function tick() {
    try {
      if (Date.now() - lastPruned > 60_000) {
        await pool.query("select private.prune_push_jobs()");
        lastPruned = Date.now();
      }
      const { rows } = await pool.query(
        "select * from private.claim_push_jobs(2)",
      );
      const results = await Promise.allSettled(rows.map(deliver));
      if (results.some((result) => result.status === "rejected"))
        throw new Error("delivery persistence unavailable");
      failures = 0;
    } catch {
      failures = Math.min(failures + 1, 5);
      if (failures === 1)
        console.warn("[push] delivery paused; durable jobs will be retried");
    } finally {
      running = undefined;
      if (!stopped) {
        timer = setTimeout(
          () => {
            running = tick();
          },
          Math.min(60_000, 5_000 * 2 ** failures),
        );
        timer.unref();
      }
    }
  }
  // Let the web workers become ready before attempting the first delivery.
  timer = setTimeout(() => {
    running = tick();
  }, 5_000);
  timer.unref();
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

module.exports = { startPushWorker };
