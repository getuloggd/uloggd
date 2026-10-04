/*
 * The catalog jobs, run by the launcher every five minutes: drain the IGDB
 * webhook inbox, then whatever is due (reconciliation, community stats, embed
 * checks). One lightweight, resumable child; Redis leases coordinate deploys.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const { spawn } = require("node:child_process");
const path = require("node:path");
function startCatalogWorker({ env = process.env } = {}) {
  if (
    !env.CATALOG_DATABASE_URL ||
    !env.REDIS_URL ||
    env.CATALOG_SYNC_DISABLED === "1"
  )
    return { stop: () => {} };
  const standalone = path.resolve(__dirname, "../../../.next/standalone");
  let stopped = false;
  let child;
  let timeout;
  let timer;
  function run() {
    if (stopped || child) return;
    child = spawn(
      process.execPath,
      [
        "--max-old-space-size=128",
        path.join(standalone, "src/server/runtime/catalog-sync.mjs"),
        "--worker",
      ],
      {
        cwd: standalone,
        env,
        stdio: ["ignore", "inherit", "inherit"],
        windowsHide: true,
      },
    );
    timeout = setTimeout(() => child?.kill("SIGTERM"), 10 * 60_000);
    timeout.unref();
    const finish = () => {
      clearTimeout(timeout);
      child = undefined;
      if (!stopped) {
        timer = setTimeout(run, 5 * 60_000);
        timer.unref();
      }
    };
    child.once("error", () =>
      console.warn("[catalog] sync could not start; will retry"),
    );
    child.once("close", finish);
  }
  timer = setTimeout(run, 60_000);
  timer.unref();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(timeout);
      child?.kill("SIGTERM");
    },
  };
}
module.exports = { startCatalogWorker };
