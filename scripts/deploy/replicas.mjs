/**
 * node scripts/deploy/replicas.mjs <command>
 *
 * Production as a list of identical Square Cloud applications behind one
 * domain (docs/operations/horizontal-scaling.md). The list is configuration:
 * SQUARE_APPLICATION_IDS (or the older single SQUARE_APPLICATION_ID), in a
 * stable order. Nothing here, and nothing in the application, depends on how
 * many there are or what they are called.
 *
 *   plan                 each replica's name, cluster and own address
 *   env-check            the replicas' environments against the schema
 *                        (production-env.mjs) and each other: missing,
 *                        malformed or different variables, by hash; never a
 *                        value. Exits 1 on drift.
 *   env-export <id> <f>  one replica's environment to a local file (0600),
 *                        for seeding the canonical secret; prints nothing
 *   migrations           whether the product database has every migration
 *                        of this checkout's db/migrations, from the ledger
 *                        the replicas report; exits 1 when one is missing
 *   deploy <archive>     the same check, then a rolling deploy of one
 *                        artifact to every replica
 *   status               every replica's health and build (version drift)
 *
 * Square Cloud API (https://docs.squarecloud.app/en/api-reference):
 *   GET  /v2/apps/{id}           name, cluster, domain
 *   GET  /v2/apps/{id}/envs      the environment
 *   POST /v2/apps/{id}/envs      merge variables ({"envs": {...}})
 *   POST /v2/apps/{id}/commit    upload the artifact
 *   POST /v2/apps/{id}/restart   restart (env changes apply on restart)
 *
 * Needs SQUARE_TOKEN. Optional ULOGGD_RUNTIME_ENV: the canonical runtime
 * environment as dotenv text, merged into every replica before its deploy
 * (never deleting anything). Prints names, statuses and hashes, never
 * values.
 */
import { createHash } from "node:crypto";
import { openAsBlob } from "node:fs";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { PRODUCTION_ENV } from "./production-env.mjs";
import {
  compareEnvironments,
  migrationLock,
  replicaIds,
  replicaReady,
  versionDrift,
} from "./replica-plan.mjs";

const API = "https://api.squarecloud.app/v2/apps";
const token = process.env.SQUARE_TOKEN;
const command = process.argv[2];

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

async function api(path, { method = "GET", body, timeout = 60_000 } = {}) {
  if (!token) fail("SQUARE_TOKEN is not set");
  const response = await fetch(`${API}/${path}`, {
    method,
    redirect: "error",
    headers: {
      Authorization: token,
      ...(body && !(body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
    },
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.status !== "success")
    throw Object.assign(
      new Error(
        `Square ${method} ${path.replace(/^[^/]+/, "<app>")} failed (HTTP ${response.status}${result?.code ? ` ${result.code}` : ""})`,
      ),
      { code: result?.code },
    );
  return result.response;
}

// A token without the envs scopes can still deploy; it only cannot read or
// write the replicas' environments. That is reported, not fatal, so a token
// issued before replicas existed does not stop every deploy.
let envAccess = true;
function noEnvScope(error) {
  if (error?.code !== "MISSING_SCOPE") return false;
  if (envAccess)
    console.log(
      "::warning::SQUARE_TOKEN lacks the envs:read/envs:write scopes: environment drift is not checked and instance metadata (ULOGGD_INSTANCE_ID, ULOGGD_SQUARE_CLUSTER) is not written. Issue a token with those scopes.",
    );
  envAccess = false;
  return true;
}

async function replicas() {
  const ids = replicaIds(process.env);
  if (!ids.length)
    fail("no replicas: set SQUARE_APPLICATION_IDS (or SQUARE_APPLICATION_ID)");
  const list = [];
  for (const id of ids) {
    const info = await api(encodeURIComponent(id));
    list.push({
      id,
      name: info.name ?? id.slice(0, 8),
      cluster: info.cluster ?? null,
      domain: info.domain ?? null,
    });
  }
  return list;
}

const shortId = (id) => `${id.slice(0, 6)}...`;

function parseDotenv(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const match =
      /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    let value = match[2];
    if (/^".*"$/s.test(value)) value = JSON.parse(value);
    else if (/^'.*'$/s.test(value)) value = value.slice(1, -1);
    env[match[1]] = value;
  }
  return env;
}

async function health(replica) {
  if (!replica.domain) return null;
  try {
    const response = await fetch(
      `https://${replica.domain}/api/health/replica`,
      {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      },
    );
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * The product migrations this commit carries: db/migrations of the checkout
 * this script runs from, by version, as the migration runner numbers them.
 */
async function migrationVersions() {
  const names = await readdir(new URL("../../db/migrations/", import.meta.url));
  return names
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .map((name) => name.split("_", 1)[0])
    .sort();
}

/**
 * Migrations come first: before anything is uploaded, the replicas still
 * serving report the product database's ledger, and a commit with a
 * migration it lacks stops here with every replica untouched.
 */
async function checkMigrations(list) {
  const needed = await migrationVersions().catch(() =>
    fail("db/migrations cannot be read next to this script"),
  );
  const lock = migrationLock(needed, await Promise.all(list.map(health)));
  if (!lock.checked) {
    console.log(
      "::warning::migrations not checked: no replica reports the migration ledger (every replica down, or a build older than the lock). The first replica's databaseSchema check still holds the deploy.",
    );
    return;
  }
  if (lock.missing.length)
    fail(
      `the product database lacks ${lock.missing.length === 1 ? "migration" : "migrations"} ${lock.missing.join(", ")} of this commit: run db:apply first. No replica was touched.`,
    );
  console.log(`migrations: all ${needed.length} of this commit are applied`);
}

async function plan() {
  const list = await replicas();
  console.log(`${list.length} replica(s), in deploy order:`);
  for (const [i, r] of list.entries())
    console.log(
      `  ${i + 1}. ${r.name} (${shortId(r.id)}) cluster=${r.cluster ?? "?"} address=${r.domain ?? "none"}`,
    );
  return list;
}

async function envCheck(list) {
  const loaded = [];
  for (const replica of list)
    loaded.push({
      name: replica.name,
      env: await api(`${encodeURIComponent(replica.id)}/envs`),
    });
  const { problems, summary } = compareEnvironments(loaded);
  console.log(`environment of ${loaded.length} replica(s):`);
  for (const [name, state] of Object.entries(summary))
    console.log(`  ${name} = ${state}`);
  const unknown = Object.keys(summary).filter(
    (name) => !PRODUCTION_ENV.some((v) => v.name === name),
  );
  if (unknown.length)
    console.log(
      `not in the schema (scripts/deploy/production-env.mjs): ${unknown.join(", ")}`,
    );
  for (const spec of PRODUCTION_ENV.filter((v) => v.note && summary[v.name]))
    console.log(`  note: ${spec.name}: ${spec.note}`);
  if (problems.length) fail(`environment drift:\n  ${problems.join("\n  ")}`);
  console.log("no drift");
}

async function deploy(archive) {
  if (!archive) fail("usage: replicas.mjs deploy <archive>");
  const size = (await stat(archive)).size;
  if (size >= 100 * 1024 * 1024)
    fail("the archive exceeds the 100 MiB API limit");
  const sha = createHash("sha256")
    .update(await readFile(archive))
    .digest("hex");
  // The commit every replica must report once deployed: the workflow's, or
  // ULOGGD_EXPECTED_COMMIT when redeploying an older artifact by hand.
  const commit =
    process.env.ULOGGD_EXPECTED_COMMIT || process.env.GITHUB_SHA || null;
  console.log(
    `artifact ${sha} (${(size / 1048576).toFixed(1)} MiB), commit ${commit ?? "unknown"}: the same file for every replica`,
  );

  const list = await plan();
  for (const replica of list)
    if (!replica.domain)
      fail(`${replica.name} has no address to check its health on`);
  await checkMigrations(list);

  let canonical = null;
  if (process.env.ULOGGD_RUNTIME_ENV?.trim()) {
    canonical = parseDotenv(process.env.ULOGGD_RUNTIME_ENV);
    const missing = PRODUCTION_ENV.filter(
      (v) => v.phase === "runtime" && v.required && !canonical[v.name],
    ).map((v) => v.name);
    if (missing.length)
      fail(
        `the canonical environment lacks required variables: ${missing.join(", ")}`,
      );
    for (const name of Object.keys(canonical))
      if (PRODUCTION_ENV.find((v) => v.name === name)?.phase === "instance")
        delete canonical[name];
    console.log(
      `canonical environment: ${Object.keys(canonical).length} variables, merged into each replica before its deploy`,
    );
  } else {
    // Without a canonical environment the replicas must already agree.
    await envCheck(list).catch((error) => {
      if (!noEnvScope(error)) throw error;
    });
  }

  const done = [];
  for (const replica of list) {
    const label = `${replica.name} (${shortId(replica.id)})`;
    console.log(`\n== ${label}`);
    try {
      if (envAccess)
        await api(`${encodeURIComponent(replica.id)}/envs`, {
          method: "POST",
          body: {
            envs: {
              ...(canonical ?? {}),
              ULOGGD_INSTANCE_ID: replica.name
                .replace(/[^\w.-]/g, "-")
                .slice(0, 64),
              ...(replica.cluster
                ? { ULOGGD_SQUARE_CLUSTER: replica.cluster }
                : {}),
            },
          },
        }).then(
          () => console.log("environment merged (instance metadata set)"),
          (error) => {
            // A canonical environment that cannot be applied is fatal.
            if (canonical || !noEnvScope(error)) throw error;
          },
        );
      const form = new FormData();
      form.set(
        "file",
        await openAsBlob(archive, { type: "application/octet-stream" }),
        "uloggd-standalone.zip",
      );
      await api(`${encodeURIComponent(replica.id)}/commit`, {
        method: "POST",
        body: form,
        timeout: 300_000,
      });
      console.log("artifact committed");
      await api(`${encodeURIComponent(replica.id)}/restart`, {
        method: "POST",
        timeout: 180_000,
      });
      console.log("restart requested");
    } catch (error) {
      fail(
        `${label}: ${error.message}. Deployed: ${done.join(", ") || "none"}; not touched: ${
          list
            .slice(done.length + 1)
            .map((r) => r.name)
            .join(", ") || "none"
        }.`,
      );
    }

    // The replica's own address, so the answer is its own and not whichever
    // replica the shared domain picks.
    const deadline = Date.now() + 15 * 60_000;
    let last = "no answer";
    for (;;) {
      const answer = await health(replica);
      const verdict = replicaReady(answer, commit);
      if (verdict.ready) {
        console.log(
          `healthy: ${verdict.reason}, search ${answer.checks?.search?.engine}/${answer.checks?.search?.index ?? "-"}, build ${String(answer.build?.commit).slice(0, 8)}`,
        );
        break;
      }
      if (verdict.reason !== last) console.log(`waiting: ${verdict.reason}`);
      last = verdict.reason;
      if (Date.now() > deadline)
        fail(
          `${label} did not become healthy on ${String(commit).slice(0, 8)} within 15 minutes (${last}). Deployed: ${done.join(", ") || "none"}; ${label} is restarted but not verified; not touched: ${
            list
              .slice(done.length + 1)
              .map((r) => r.name)
              .join(", ") || "none"
          }.`,
        );
      await new Promise((resolve) => setTimeout(resolve, 10_000));
    }
    done.push(replica.name);
  }

  await status(list, commit);
}

async function status(list, expected = null) {
  list ??= await replicas();
  const reports = [];
  for (const replica of list) {
    const answer = await health(replica);
    reports.push({ name: replica.name, commit: answer?.build?.commit ?? null });
    console.log(
      `${replica.name}: ${answer?.status ?? "no answer"}, build ${String(answer?.build?.commit ?? "?").slice(0, 8)}, search ${answer?.checks?.search?.engine ?? "?"}/${answer?.checks?.search?.index ?? "-"}, clips ${answer?.checks?.clips ?? "-"}, cluster ${answer?.instance?.cluster ?? "?"}`,
    );
  }
  const silent = reports.filter((r) => !r.commit).map((r) => r.name);
  if (silent.length)
    fail(
      `no build reported by: ${silent.join(", ")} (down, or older than /api/health/replica)`,
    );
  const drift = versionDrift(reports);
  if (drift.length) fail(`replicas run different builds: ${drift.join("; ")}`);
  if (expected && reports.some((r) => r.commit !== expected))
    fail(`not every replica runs ${expected.slice(0, 8)}`);
  console.log(
    `every replica runs ${String(reports[0]?.commit ?? "?").slice(0, 8)}`,
  );
}

if (command === "plan") await plan();
else if (command === "env-check") await envCheck(await replicas());
else if (command === "migrations") await checkMigrations(await replicas());
else if (command === "env-export") {
  const [id, file] = process.argv.slice(3);
  if (!id || !file) fail("usage: replicas.mjs env-export <app id> <file>");
  const env = await api(`${encodeURIComponent(id)}/envs`);
  const lines = Object.entries(env)
    .filter(
      ([name]) =>
        PRODUCTION_ENV.find((v) => v.name === name)?.phase !== "instance",
    )
    .map(([name, value]) => `${name}=${JSON.stringify(value)}`);
  await writeFile(file, lines.join("\n") + "\n", { mode: 0o600 });
  console.log(
    `${lines.length} variables written to ${file} (values not printed)`,
  );
} else if (command === "deploy") await deploy(process.argv[3]);
else if (command === "status") await status();
else
  fail(
    "usage: replicas.mjs plan | env-check | env-export <id> <file> | migrations | deploy <archive> | status",
  );
