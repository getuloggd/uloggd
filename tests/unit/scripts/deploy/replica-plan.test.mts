import assert from "node:assert/strict";
import test from "node:test";
import {
  compareEnvironments,
  migrationLock,
  replicaIds,
  replicaReady,
  versionDrift,
} from "../../../../scripts/deploy/replica-plan.mjs";
import { PRODUCTION_ENV } from "../../../../scripts/deploy/production-env.mjs";

/**
 * The deploy treats production as a list of identical replicas. These rules
 * hold for one replica as for ten, and none of them may reveal a value.
 */
const ids = [
  "aaaaaaaa11",
  "bbbbbbbb22",
  "cccccccc33",
  "dddddddd44",
  "eeeeeeee55",
];

test("the replica list keeps its order, drops duplicates, and accepts any separator", () => {
  assert.deepEqual(replicaIds({ SQUARE_APPLICATION_IDS: ids[0] }), [ids[0]]);
  assert.deepEqual(
    replicaIds({
      SQUARE_APPLICATION_IDS: `${ids[1]}\n${ids[0]}, ${ids[2]} ${ids[1]}\n`,
    }),
    [ids[1], ids[0], ids[2]],
  );
  assert.deepEqual(replicaIds({ SQUARE_APPLICATION_IDS: ids.join(",") }), ids);
});

test("the single application id still works, and the list wins over it", () => {
  assert.deepEqual(replicaIds({ SQUARE_APPLICATION_ID: ids[0] }), [ids[0]]);
  assert.deepEqual(
    replicaIds({
      SQUARE_APPLICATION_ID: ids[0],
      SQUARE_APPLICATION_IDS: ids[1],
    }),
    [ids[1]],
  );
  assert.deepEqual(replicaIds({ SQUARE_APPLICATION_IDS: "  " }), []);
  assert.deepEqual(replicaIds({}), []);
});

test("an id that is not one is refused without echoing it whole", () => {
  assert.throws(
    () => replicaIds({ SQUARE_APPLICATION_IDS: "https://secret.example/abc" }),
    (error: Error) => !error.message.includes("secret.example/abc"),
  );
});

function completeEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const spec of PRODUCTION_ENV.filter(
    (v) => v.phase === "runtime" && v.required,
  )) {
    if (spec.name === "REDIS_URL")
      env[spec.name] = "rediss://user:hunter2-secret@redis.internal:6380";
    else if (spec.name.endsWith("DATABASE_URL"))
      env[spec.name] = "postgresql://user:hunter2-secret@db.internal/uloggd";
    else if (spec.name.endsWith("_URL") || spec.name.endsWith("_ENDPOINT"))
      env[spec.name] = "https://uloggd.example";
    else if (spec.name === "AUTH_FROM_EMAIL")
      env[spec.name] = "auth@uloggd.example";
    else env[spec.name] = `value-of-${spec.name}-hunter2-secret-padding-32`;
  }
  return env;
}

test("identical replicas show no drift, for any number of them", () => {
  for (const count of [1, 2, 3, 5, 10]) {
    const replicas = Array.from({ length: count }, (_, i) => ({
      name: `replica-${i}`,
      env: {
        ...completeEnv(),
        ULOGGD_INSTANCE_ID: `replica-${i}`,
        ULOGGD_SQUARE_CLUSTER: `cluster-${i % 2}`,
      },
    }));
    assert.deepEqual(
      compareEnvironments(replicas).problems,
      [],
      `${count} replicas`,
    );
  }
});

test("missing, different and malformed variables are named, values never", () => {
  const a = completeEnv();
  const b = {
    ...completeEnv(),
    DATABASE_URL: "postgresql://user:other-hunter2@db.internal/x",
  };
  const c: Record<string, string> = {
    ...completeEnv(),
    BETTER_AUTH_URL: "not a url",
  };
  delete c.REDIS_URL;
  const { problems, summary } = compareEnvironments([
    { name: "first", env: a },
    { name: "second", env: b },
    { name: "third", env: c },
  ]);
  assert.ok(problems.some((p) => p.startsWith("DATABASE_URL: differs")));
  assert.ok(problems.includes("REDIS_URL: missing on third (required)"));
  assert.ok(problems.some((p) => p.startsWith("BETTER_AUTH_URL: differs")));
  const printed = JSON.stringify({ problems, summary });
  assert.ok(!printed.includes("hunter2"), "a secret value was reported");
  assert.ok(!printed.includes("db.internal"));
  assert.ok(!printed.includes("not a url"));
});

test("a malformed value the same everywhere is reported as malformed", () => {
  const env = { ...completeEnv(), BETTER_AUTH_URL: "not a url" };
  assert.deepEqual(compareEnvironments([{ name: "only", env }]).problems, [
    "BETTER_AUTH_URL: not in the expected format on only",
  ]);
});

test("a variable on only some replicas is drift even when optional", () => {
  const { problems } = compareEnvironments([
    { name: "first", env: { ...completeEnv(), STEAM_API_KEY: "k" } },
    { name: "second", env: completeEnv() },
  ]);
  assert.deepEqual(problems, ["STEAM_API_KEY: missing on second"]);
});

test("a quoted database URL is accepted, as the application accepts it", () => {
  const env = {
    ...completeEnv(),
    DATABASE_URL: '"postgresql://u:p@db.internal/x"',
  };
  assert.deepEqual(compareEnvironments([{ name: "only", env }]).problems, []);
});

test("instance metadata may differ; behaviour switches are shown, secrets are not", () => {
  const { summary } = compareEnvironments([
    {
      name: "a",
      env: {
        ...completeEnv(),
        SEARCH_ENGINE: "qirvox",
        ULOGGD_INSTANCE_ID: "a",
      },
    },
    {
      name: "b",
      env: {
        ...completeEnv(),
        SEARCH_ENGINE: "qirvox",
        ULOGGD_INSTANCE_ID: "b",
      },
    },
  ]);
  assert.equal(summary.SEARCH_ENGINE, "configured: qirvox");
  assert.equal(summary.REDIS_URL, "configured");
  assert.equal(summary.ULOGGD_INSTANCE_ID, undefined);
});

test("a rolling deploy moves on only when the replica serves the new build", () => {
  const commit = "c0ffee".padEnd(40, "0");
  assert.equal(replicaReady(null, commit).ready, false);
  assert.equal(
    replicaReady({ status: "down", build: { commit } }, commit).ready,
    false,
  );
  assert.equal(
    replicaReady({ status: "up", build: { commit: "old" } }, commit).ready,
    false,
  );
  assert.equal(
    replicaReady({ status: "up", build: { commit } }, commit).ready,
    true,
  );
  assert.equal(
    replicaReady({ status: "degraded", build: { commit } }, commit).ready,
    true,
  );
  assert.equal(
    replicaReady({ status: "UP", build: { commit } }, commit).ready,
    false,
  );
});

test("a replica whose catalogue lacks this build's migration holds the deploy, and says why", () => {
  const commit = "c0ffee".padEnd(40, "0");
  const behind = replicaReady(
    {
      status: "down",
      checks: { database: true, catalog: true, catalogSchema: false },
      build: { commit },
    },
    commit,
  );
  assert.equal(behind.ready, false);
  assert.match(behind.reason, /catalog:migrate/);
  // The product database silent: a connection, not the catalogue's migration.
  assert.equal(
    replicaReady(
      {
        status: "down",
        checks: { database: false, catalog: true, catalogSchema: true },
        build: { commit },
      },
      commit,
    ).reason,
    "down: the database does not answer",
  );
  // Down with no checks to read says no more than that.
  assert.equal(
    replicaReady({ status: "down", build: { commit } }, commit).reason,
    "down",
  );
  // An unreachable catalogue fails both probes: that is no migration to run.
  const unreachable = replicaReady(
    {
      status: "down",
      checks: { database: true, catalog: false, catalogSchema: false },
      build: { commit },
    },
    commit,
  );
  assert.equal(unreachable.ready, false);
  assert.doesNotMatch(unreachable.reason, /catalog:migrate/);
  assert.equal(unreachable.reason, "down: the catalogue does not answer");
  // A build before the schema check reports no catalogSchema at all.
  assert.equal(
    replicaReady(
      { status: "up", checks: { database: true }, build: { commit } },
      commit,
    ).ready,
    true,
  );
});

test("a replica whose product database lacks this build's migration holds the deploy, and says why", () => {
  const commit = "c0ffee".padEnd(40, "0");
  const healthy = {
    database: true,
    databaseSchema: true,
    catalog: true,
    catalogSchema: true,
  };
  const down = (checks: Record<string, unknown>) =>
    replicaReady({ status: "down", checks, build: { commit } }, commit);

  const behind = down({ ...healthy, databaseSchema: false });
  assert.equal(behind.ready, false);
  assert.equal(
    behind.reason,
    "down: the database lacks a migration this build needs (db:apply)",
  );
  // An unreachable database fails both of its probes: that is no migration
  // to run, and the operator is not sent to a production command for it.
  const unreachable = down({
    ...healthy,
    database: false,
    databaseSchema: false,
  });
  assert.equal(unreachable.ready, false);
  assert.doesNotMatch(unreachable.reason, /db:apply/);
  assert.equal(unreachable.reason, "down: the database does not answer");
  // Both databases behind: both commands, the product database's first.
  assert.equal(
    down({ ...healthy, databaseSchema: false, catalogSchema: false }).reason,
    "down: the database and the catalogue lack migrations this build needs (db:apply, catalog:migrate)",
  );
  // The product database behind and the catalogue silent: the migration is
  // what is named; the catalogue is named once it has run.
  assert.equal(
    down({
      ...healthy,
      databaseSchema: false,
      catalog: false,
      catalogSchema: false,
    }).reason,
    "down: the database lacks a migration this build needs (db:apply)",
  );
  // A replica still on a build before this check reports no databaseSchema:
  // it is judged on what it does report.
  assert.equal(
    replicaReady(
      {
        status: "up",
        checks: { database: true, catalog: true, catalogSchema: true },
        build: { commit },
      },
      commit,
    ).ready,
    true,
  );
  assert.equal(
    down({ database: true, catalog: true, catalogSchema: false }).reason,
    "down: the catalogue lacks a migration this build needs (catalog:migrate)",
  );
});

test("the migration lock names each version of the commit the ledger lacks", () => {
  const needed = ["0152", "0153", "0154"];
  const serving = {
    status: "up",
    migrations: ["0000", "0001", "0100", "0152", "0153"],
  };
  assert.deepEqual(migrationLock(needed, [serving]), {
    checked: true,
    missing: ["0154"],
  });
  assert.deepEqual(
    migrationLock(needed, [
      { ...serving, migrations: [...serving.migrations, "0154"] },
    ]),
    { checked: true, missing: [] },
  );
  // A gap is missing too, not only a version past the last applied one.
  assert.deepEqual(migrationLock(needed, [{ migrations: ["0152", "0154"] }]), {
    checked: true,
    missing: ["0153"],
  });
});

test("the migration lock reads the first replica that reports a ledger, and cannot check without one", () => {
  const needed = ["0153", "0154"];
  // One database behind every replica: a silent or older one is skipped.
  assert.deepEqual(
    migrationLock(needed, [
      null,
      { status: "up", build: { commit: "1111111111" } },
      { status: "up", migrations: null },
      { status: "up", migrations: ["0153"] },
    ]),
    { checked: true, missing: ["0154"] },
  );
  for (const answers of [
    [],
    [null],
    [{ status: "up" }],
    [{ migrations: null }],
  ])
    assert.deepEqual(migrationLock(needed, answers), {
      checked: false,
      missing: [],
    });
  // An empty ledger is an answer, and lacks everything.
  assert.deepEqual(migrationLock(needed, [{ migrations: [] }]), {
    checked: true,
    missing: needed,
  });
});

test("version drift lists which replica runs which build", () => {
  assert.deepEqual(
    versionDrift([
      { name: "a", commit: "1111111111" },
      { name: "b", commit: "1111111111" },
    ]),
    [],
  );
  assert.deepEqual(versionDrift([{ name: "a", commit: "1111111111" }]), []);
  assert.deepEqual(
    versionDrift([
      { name: "a", commit: "1111111111" },
      { name: "b", commit: "2222222222" },
      { name: "c", commit: null },
    ]),
    ["11111111: a", "22222222: b", "unknown: c"],
  );
});

test("the schema names every variable once, with a known phase", () => {
  const names = PRODUCTION_ENV.map((v) => v.name);
  assert.equal(new Set(names).size, names.length);
  for (const spec of PRODUCTION_ENV) {
    assert.ok(["build", "runtime", "instance"].includes(spec.phase), spec.name);
    if (spec.name.startsWith("NEXT_PUBLIC_") && spec.phase === "build")
      assert.equal(spec.secret, false);
    if (spec.phase === "instance")
      assert.equal(spec.required, false, `${spec.name} must stay optional`);
  }
});
