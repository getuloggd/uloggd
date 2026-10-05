import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import {
  TEST_DATABASE_REFUSAL,
  assertTestEnvironment,
  checkTestConnection,
  productionHostsFrom,
} from "../../../../scripts/testing/test-database-guard";

/**
 * No automated test may reach production by accident. `.env.local` holds the
 * production connection strings and most test entry points load it, so the
 * guard decides from what the run will actually connect to.
 */
const local = "postgresql://uloggd_test@127.0.0.1:5549/legacy_fixture";
const production =
  "postgresql://squarecloud:secret@square-cloud-db-0000.squareweb.app:7049/uloggd_final_20261004";

test("a local test database with the flag is allowed", () => {
  for (const url of [
    local,
    "postgresql://uloggd_test@localhost:5549/uloggd_catalog_test",
    "postgres://u@127.0.0.1/uloggd_catalog_rehearsal",
    "redis://127.0.0.1:6399",
  ])
    assert.deepEqual(checkTestConnection(url, { flag: "1" }), { ok: true });
});

test("without the flag even a local test database is refused", () => {
  for (const flag of [undefined, "", "0", "true", "yes"])
    assert.equal(checkTestConnection(local, { flag }).ok, false);
  assert.throws(
    () => assertTestEnvironment({ DIRECT_URL: local }),
    new RegExp(TEST_DATABASE_REFUSAL.replace(/\./g, "\\.")),
  );
});

test("production is refused, and the flag does not change that", () => {
  for (const url of [
    production,
    "postgresql://u@db.lzzpjkgwccymwfyurwui.supabase.co:5432/postgres",
    "postgresql://u@aws-1-sa-east-1.pooler.supabase.com:5432/postgres",
    "postgresql://u@db.uloggd.com:5432/uloggd_test",
    "rediss://default:pw@square-cloud-db-1111.squareweb.app:7049",
    // A production database name on a tunnel to localhost.
    "postgresql://u@127.0.0.1:5432/uloggd_final_20261004",
  ])
    for (const flag of [undefined, "1"])
      assert.equal(checkTestConnection(url, { flag }).ok, false, url);
});

test("a host the production configuration uses is refused with the flag", () => {
  const hosts = productionHostsFrom([
    "postgresql://u@db.internal.example:5432/app",
    "postgresql://u@127.0.0.1:5549/legacy_fixture",
    undefined,
  ]);
  assert.deepEqual([...hosts], ["db.internal.example"]);
  assert.equal(
    checkTestConnection("postgresql://u@db.internal.example/app_test", {
      flag: "1",
      productionHosts: hosts,
    }).ok,
    false,
  );
});

test("ambiguous connections are refused", () => {
  for (const url of [
    "not a url",
    "postgresql:///legacy_fixture",
    // A remote host, however test-like its database name.
    "postgresql://u@db.example.net:5432/uloggd_test",
    // Local, but nothing says the database is for tests.
    "postgresql://u@127.0.0.1:5432/uloggd",
    "postgresql://u@127.0.0.1:5432/app",
    "postgresql://u@127.0.0.1:5432/",
    "mysql://u@127.0.0.1/test",
  ])
    assert.equal(checkTestConnection(url, { flag: "1" }).ok, false, url);
});

test("every guarded variable is checked and a refusal never prints a password", () => {
  assert.doesNotThrow(() =>
    assertTestEnvironment({
      ULOGGD_ALLOW_TEST_DATABASE: "1",
      DIRECT_URL: local,
      DATABASE_URL: local,
      SOURCE_DATABASE_URL: "",
    }),
  );
  for (const name of [
    "DATABASE_URL",
    "CATALOG_DATABASE_URL",
    "SOURCE_DATABASE_URL",
    "REDIS_URL",
  ]) {
    let message = "";
    try {
      assertTestEnvironment({
        ULOGGD_ALLOW_TEST_DATABASE: "1",
        DIRECT_URL: local,
        [name]: production,
      });
    } catch (error) {
      message = (error as Error).message;
    }
    assert.match(message, new RegExp(`^Refusing to run .* ${name}:`));
    assert.doesNotMatch(message, /secret|squarecloud:/);
  }
});

test("every entry point that can write runs the guard first", async () => {
  const pkg = JSON.parse(await readFile("package.json", "utf8"));
  assert.match(
    pkg.scripts["test:db"],
    /--import \.\/scripts\/testing\/require-test-database\.ts/,
  );
  // A database test file run on its own is guarded too, by its first line.
  const files = (await readdir("tests/db")).filter((name) =>
    name.endsWith(".test.mts"),
  );
  assert.ok(files.length > 0);
  for (const name of files) {
    const source = await readFile(`tests/db/${name}`, "utf8");
    assert.ok(
      source.startsWith(
        'import "../../scripts/testing/require-test-database";',
      ),
      `${name} must import the test database guard first`,
    );
  }
  for (const [file, call] of [
    ["playwright.config.ts", "loadTestEnvironment()"],
    ["tests/e2e/fixtures/account.ts", "loadTestEnvironment()"],
    ["tests/db/harness.mts", "loadTestEnvironment({ requireFlag: true })"],
    [
      "tests/helpers/real-redis.mts",
      "loadTestEnvironment({ requireFlag: true })",
    ],
    [
      "scripts/e2e/remove-e2e-accounts.ts",
      "loadTestEnvironment({ requireFlag: true })",
    ],
  ]) {
    const source = await readFile(file, "utf8");
    const guard = source.indexOf(call);
    assert.ok(guard >= 0, `${file} must call ${call}`);
    const env = source.indexOf('config({ path: ".env.local"');
    if (env >= 0)
      assert.ok(guard < env, `${file} must run the guard before .env.local`);
  }
});
