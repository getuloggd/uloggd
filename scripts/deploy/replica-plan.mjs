/**
 * The deploy's decisions about replicas, kept free of I/O so they are tested
 * for 1, 2, 3 and N replicas alike (tests/unit/scripts/deploy). Nothing here
 * knows how many replicas there are or what they are called.
 */
import { createHash } from "node:crypto";
import { INSTANCE_VARIABLES, PRODUCTION_ENV } from "./production-env.mjs";

/**
 * The replicas to deploy, in the order given: SQUARE_APPLICATION_IDS (one
 * id per line, or separated by commas or spaces), else the single
 * SQUARE_APPLICATION_ID the workflow used before. Duplicates are dropped,
 * the first occurrence keeping its place, so the order is stable from one
 * deploy to the next.
 */
export function replicaIds(env) {
  const list = (env.SQUARE_APPLICATION_IDS ?? "").trim()
    ? env.SQUARE_APPLICATION_IDS
    : (env.SQUARE_APPLICATION_ID ?? "");
  const ids = [];
  for (const id of list.split(/[\s,]+/).map((part) => part.trim()))
    if (id && !ids.includes(id)) ids.push(id);
  for (const id of ids)
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(id))
      throw new Error(
        `not a Square Cloud application id: ${id.slice(0, 8)}...`,
      );
  return ids;
}

const hash = (value) =>
  createHash("sha256").update(value).digest("hex").slice(0, 12);

/**
 * Compares the replicas' environments without revealing any value: what is
 * required and missing, what fails its format, and what differs between
 * replicas (by hash). Instance metadata is expected to differ and is left
 * out. Returns problems as plain sentences, and a per-variable summary that
 * says only "configured", "missing" or "differs".
 */
export function compareEnvironments(replicas) {
  /** @type {string[]} */
  const problems = [];
  /** @type {Record<string, string>} */
  const summary = {};
  const names = new Set(
    PRODUCTION_ENV.filter((v) => v.phase === "runtime").map((v) => v.name),
  );
  for (const replica of replicas)
    for (const name of Object.keys(replica.env)) names.add(name);
  for (const name of [...names].sort()) {
    if (INSTANCE_VARIABLES.includes(name)) continue;
    const spec = PRODUCTION_ENV.find((v) => v.name === name);
    const present = replicas.filter(
      (r) => typeof r.env[name] === "string" && r.env[name] !== "",
    );
    const missing = replicas.filter((r) => !present.includes(r));
    if (spec?.phase === "build" && !present.length) continue;
    if (missing.length && (spec?.required || present.length)) {
      problems.push(
        `${name}: missing on ${missing.map((r) => r.name).join(", ")}${spec?.required ? " (required)" : ""}`,
      );
      summary[name] = "missing";
      continue;
    }
    if (!present.length) continue;
    const hashes = new Set(present.map((r) => hash(r.env[name])));
    if (hashes.size > 1) {
      problems.push(`${name}: differs between replicas`);
      summary[name] = "differs";
      continue;
    }
    const bad = spec?.format
      ? present.filter((r) => !spec.format(r.env[name]))
      : [];
    if (bad.length) {
      problems.push(
        `${name}: not in the expected format on ${bad.map((r) => r.name).join(", ")}`,
      );
      summary[name] = "invalid";
      continue;
    }
    // Behaviour switches are worth seeing; anything else only "configured".
    summary[name] = SHOWN.has(name)
      ? `configured: ${present[0].env[name]}`
      : "configured";
  }
  return { problems, summary };
}

const SHOWN = new Set([
  "SEARCH_ENGINE",
  "SEARCH_SHADOW_SAMPLE",
  "CATALOG_SYNC_DISABLED",
  "ULOGGD_MAINTENANCE",
  "WEB_CONCURRENCY",
]);

/**
 * Why a replica reports down, as far as its checks say. A database that
 * answers but lacks what the build needs is named with its migration
 * command, since the cure is a migration rather than waiting; one that does
 * not answer fails its schema probe too, and that is a connection to look
 * at, not a migration to run. The product database comes first, as its
 * migrations do. A build older than a check reports no such key, which
 * names nothing.
 */
function downReason(checks) {
  const databaseBehind =
    checks?.database === true && checks?.databaseSchema === false;
  const catalogueBehind =
    checks?.catalog === true && checks?.catalogSchema === false;
  if (databaseBehind && catalogueBehind)
    return "down: the database and the catalogue lack migrations this build needs (db:apply, catalog:migrate)";
  if (databaseBehind)
    return "down: the database lacks a migration this build needs (db:apply)";
  if (checks?.database === false) return "down: the database does not answer";
  if (catalogueBehind)
    return "down: the catalogue lacks a migration this build needs (catalog:migrate)";
  if (checks?.catalog === false) return "down: the catalogue does not answer";
  return "down";
}

/**
 * Whether a replica's /api/health/replica answer lets a rolling deploy move
 * on: it serves (up, or degraded while Qirvox warms or Redis is out) and it
 * runs the commit just deployed. A replica down because a database lacks
 * what its build needs says which (downReason): once `db:apply` or
 * `catalog:migrate` has run, the next answer is healthy and the deploy goes
 * on.
 */
export function replicaReady(health, commit) {
  if (!health || typeof health !== "object")
    return { ready: false, reason: "no answer" };
  if (health.status === "down")
    return { ready: false, reason: downReason(health.checks) };
  if (health.status !== "up" && health.status !== "degraded")
    return { ready: false, reason: "unknown status" };
  if (commit && health.build?.commit !== commit)
    return {
      ready: false,
      reason: `still on ${String(health.build?.commit ?? "an unknown build").slice(0, 8)}`,
    };
  return { ready: true, reason: health.status };
}

/**
 * The migration lock: which of the commit's db/migrations versions the
 * product database lacks, from the ledger a replica still serving reports
 * (`migrations` in /api/health/replica). The replicas share one database, so
 * the first that reports a ledger speaks for all of them. None reports one
 * (every replica down, or a build older than the lock) and the lock cannot
 * check: the deploy goes on, and the first replica's `databaseSchema` still
 * holds it there.
 */
export function migrationLock(needed, answers) {
  const ledger = answers.find((answer) =>
    Array.isArray(answer?.migrations),
  )?.migrations;
  if (!ledger) return { checked: false, missing: [] };
  const applied = new Set(ledger.map(String));
  return {
    checked: true,
    missing: needed.filter((version) => !applied.has(version)),
  };
}

/** Whether every replica reports the same build: version drift, by commit. */
export function versionDrift(reports) {
  const commits = new Map();
  for (const report of reports) {
    const commit = report.commit ?? "unknown";
    commits.set(commit, [...(commits.get(commit) ?? []), report.name]);
  }
  return commits.size > 1
    ? [...commits].map(
        ([commit, names]) => `${commit.slice(0, 8)}: ${names.join(", ")}`,
      )
    : [];
}
