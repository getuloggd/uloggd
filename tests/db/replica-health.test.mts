import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { hasDatabase, withRollback } from "./harness.mts";

/**
 * The replica health's product database schema probe (PRODUCT_SCHEMA in
 * src/server/health/health-probes.ts), which holds a rolling deploy at its
 * first replica when the build went out before `db:apply`. Run as the site
 * runs it, in a child process (see the probe), against the local test
 * database, where every migration is applied: it must answer true there, or
 * every deploy would stop. Each sentinel must also name an object its own
 * migration creates and no earlier one does, or its presence would prove
 * nothing about that migration.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/db/fixtures/replica-health-probe.mts",
);

type Sentinel = { migration: string } & (
  { function: string } | { table: string }
);
type Probe = { answers: unknown[]; sentinels: Sentinel[] };

async function probe(times: number, database: "on" | "off" = "on") {
  const { stdout } = await run(
    process.execPath,
    ["--import", "tsx", "--conditions=react-server", "--no-warnings", PROBE],
    {
      env: {
        ...process.env,
        REPLICA_HEALTH_PROBE_TIMES: String(times),
        REPLICA_HEALTH_PROBE_DATABASE: database,
      },
      timeout: 90_000,
    },
  );
  return JSON.parse(stdout.trim().split("\n").pop()!) as Probe;
}

test(
  "the replica health sees every migration this build needs, as uloggd_backend, and no database as no schema",
  { skip },
  async () => {
    // Twice, so the answer it keeps is the same answer.
    const { answers, sentinels } = await probe(2);
    assert.deepEqual(answers, [true, true]);
    assert.ok(sentinels.length > 0);
    // Without a database it throws, which the route counts as false and the
    // replica as down; the deploy then says the database does not answer.
    const none = await probe(1, "off");
    assert.equal(
      typeof (none.answers[0] as { error?: string })?.error,
      "string",
    );
  },
);

test(
  "the migration ledger reaches uloggd_backend as versions alone, and holds every db/migrations file",
  { skip },
  async () => {
    const files = (await readdir(path.join(process.cwd(), "db/migrations")))
      .filter((name) => /^\d+_.+\.sql$/.test(name))
      .map((name) => name.split("_", 1)[0]);
    await withRollback(async (tx) => {
      await tx.query("set local role uloggd_backend");
      const [row] = await tx.query<{ versions: string[] }>(
        "select private.applied_migrations() as versions",
      );
      assert.ok(Array.isArray(row?.versions));
      for (const version of files)
        assert.ok(row.versions.includes(version), `ledger has ${version}`);
      assert.deepEqual(row.versions, [...row.versions].sort());
      // The function hands out versions, not the ledger itself.
      await assert.rejects(
        tx.query("select name from uloggd_migrations.schema_migrations"),
        /permission denied/,
      );
    });
    await withRollback(async (tx) => {
      for (const role of ["uloggd_anon", "uloggd_authenticated"]) {
        const [row] = await tx.query<{ allowed: boolean }>(
          "select has_function_privilege($1, 'private.applied_migrations()', 'execute') as allowed",
          [role],
        );
        assert.equal(row?.allowed, false, role);
      }
    });
  },
);

test(
  "each sentinel resolves as uloggd_backend, and is created by its own migration and none before it",
  { skip },
  async () => {
    const { sentinels } = await probe(0);
    const directory = path.join(process.cwd(), "db/migrations");
    const files = (await readdir(directory))
      .filter((name) => /^\d{4}_.+\.sql$/.test(name))
      .sort();
    const seen = new Set<string>();
    for (const sentinel of sentinels) {
      assert.match(sentinel.migration, /^\d{4}$/);
      assert.ok(!seen.has(sentinel.migration), "one object per migration");
      seen.add(sentinel.migration);
      const own = files.find((name) =>
        name.startsWith(`${sentinel.migration}_`),
      );
      assert.ok(own, `db/migrations has ${sentinel.migration}`);
      const name =
        "function" in sentinel
          ? sentinel.function.slice(0, sentinel.function.indexOf("("))
          : sentinel.table;
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const creates =
        "function" in sentinel
          ? new RegExp(
              `create\\s+(or\\s+replace\\s+)?function\\s+${escaped}\\s*\\(`,
              "i",
            )
          : new RegExp(
              `create\\s+table\\s+(if\\s+not\\s+exists\\s+)?${escaped}\\b`,
              "i",
            );
      const source = await readFile(path.join(directory, own), "utf8");
      assert.match(source, creates, `${own} creates ${name}`);
      for (const earlier of files.filter((file) => file < own))
        assert.doesNotMatch(
          await readFile(path.join(directory, earlier), "utf8"),
          creates,
          `${earlier} already creates ${name}, so it proves nothing about ${sentinel.migration}`,
        );
    }
    // One at a time, as the role the probe asks as, so a failure names it.
    await withRollback(async (tx) => {
      await tx.query("set local role uloggd_backend");
      for (const sentinel of sentinels) {
        const [row] = await tx.query<{ present: boolean }>(
          "function" in sentinel
            ? "select to_regprocedure($1) is not null as present"
            : "select to_regclass($1) is not null as present",
          ["function" in sentinel ? sentinel.function : sentinel.table],
        );
        assert.equal(
          row?.present,
          true,
          `${sentinel.migration}: ${"function" in sentinel ? sentinel.function : sentinel.table}`,
        );
      }
    });
  },
);
