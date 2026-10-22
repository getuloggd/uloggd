import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import pg from "pg";
import {
  GUARDED_CONNECTION_VARIABLES,
  INERT_CREDENTIAL,
  TEST_AUTH_SECRET,
  TEST_CREDENTIAL_REFUSAL,
  TEST_DATABASE_REFUSAL,
  WITHHELD_CREDENTIALS,
  assertTestEnvironment,
  checkTestConnection,
  productionHostsFrom,
  withheldCredentials,
} from "../../../../scripts/testing/test-database-guard";
import { PRODUCTION_ENV } from "../../../../scripts/deploy/production-env.mjs";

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

/**
 * pg takes its host from a `host` query parameter before the URL's own, and
 * libpq tools read `hostaddr` and `service` too: judging the URL's hostname
 * alone let `...@127.0.0.1:5549/legacy_fixture?host=remote.example.net` pass,
 * and npm run test:db would have written to the remote host.
 */
const redirected = [
  `${local}?host=remote.example.net`,
  `${local}?hostaddr=203.0.113.7`,
  // Spellings pg ignores are refused all the same.
  `${local}?HOST=remote.example.net`,
  `${local}?HostAddr=203.0.113.7`,
  // A socket path, encoded or not, is not a loopback host.
  `${local}?host=%2Fvar%2Frun%2Fpostgresql`,
  `${local}?host=/tmp`,
  "postgresql://u@%2Fvar%2Frun%2Fpostgresql/legacy_fixture",
  // Empty, a list, or one loopback among others.
  `${local}?host=`,
  `${local}?host=127.0.0.1,remote.example.net`,
  `${local}?host=localhost&host=remote.example.net`,
  `${local}?host=remote.example.net&host=localhost`,
  // A host the guard cannot see, in pg_service.conf.
  `${local}?service=uloggd`,
];

test("a host the client takes from the query string is judged too", () => {
  for (const url of redirected)
    assert.equal(checkTestConnection(url, { flag: "1" }).ok, false, url);
  const remote = checkTestConnection(`${local}?host=remote.example.net`, {
    flag: "1",
  });
  assert.equal(remote.ok, false);
  assert.match(!remote.ok ? remote.reason : "", /host=remote\.example\.net/);

  // Production named only in a parameter is production, flag or not, and the
  // refusal names it without the password, wherever that was written.
  for (const flag of [undefined, "1"])
    for (const parameter of ["host", "hostaddr"]) {
      const verdict = checkTestConnection(
        `postgresql://u:hunter2@127.0.0.1:5549/legacy_fixture?${parameter}=square-cloud-db-0000.squareweb.app&password=hunter2`,
        { flag },
      );
      assert.equal(verdict.ok, false);
      const reason = !verdict.ok ? verdict.reason : "";
      assert.match(reason, /production host/);
      assert.doesNotMatch(reason, /hunter2/);
    }

  // So is a host the production configuration names in a parameter.
  const hosts = productionHostsFrom([
    "postgresql://u@127.0.0.1:5432/app?host=db.internal.example",
  ]);
  assert.deepEqual([...hosts], ["db.internal.example"]);
  assert.equal(
    checkTestConnection(`${local}?hostaddr=db.internal.example`, {
      flag: "1",
      productionHosts: hosts,
    }).ok,
    false,
  );

  // A parameter that stays on this machine changes nothing.
  for (const url of [
    `${local}?host=127.0.0.1`,
    `${local}?host=localhost`,
    `${local}?host=::1`,
    `${local}?hostaddr=127.0.0.1`,
    `${local}?application_name=tests`,
  ])
    assert.deepEqual(
      checkTestConnection(url, { flag: "1" }),
      { ok: true },
      url,
    );
});

test("whatever the guard allows, pg itself connects to this machine", () => {
  // pg's own reading of each URL (the Client parses without connecting),
  // so the guard cannot drift from where a test run really goes.
  const loopback = new Set(["localhost", "127.0.0.1", "::1"]);
  for (const url of [
    local,
    `${local}?host=localhost`,
    `${local}?host=::1`,
    `${local}?hostaddr=127.0.0.1`,
    ...redirected,
  ]) {
    const { host } = new pg.Client({ connectionString: url });
    if (checkTestConnection(url, { flag: "1" }).ok)
      assert.ok(loopback.has(host), `${url} connects to ${host}`);
  }
  assert.equal(
    new pg.Client({ connectionString: redirected[0] }).host,
    "remote.example.net",
    "the case this guards against is real",
  );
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

test("a credential the run does not set is withheld, empty or inert", () => {
  const { values, withheld } = withheldCredentials({}, [
    { SQUARE_BLOB_ACCESS_KEY_ID: "prod-key", RESEND_API_KEY: "prod-mail" },
    { STEAM_API_KEY: "" },
  ]);
  // Every name gets a value, so no later loader can fill one from a file.
  assert.deepEqual(
    Object.keys(values).sort(),
    Object.keys(WITHHELD_CREDENTIALS).sort(),
  );
  assert.equal(values.SQUARE_BLOB_ACCESS_KEY_ID, "");
  assert.equal(values.VAPID_PRIVATE_KEY, "");
  assert.equal(values.RESEND_API_KEY, INERT_CREDENTIAL);
  // Only what production would have supplied is reported, by name.
  assert.deepEqual(withheld, ["SQUARE_BLOB_ACCESS_KEY_ID", "RESEND_API_KEY"]);
});

test("a test value or an empty one set by the run is kept", () => {
  const { values, withheld } = withheldCredentials(
    { SQUARE_BLOB_ACCESS_KEY_ID: "test-key", STEAM_API_KEY: "" },
    [{ SQUARE_BLOB_ACCESS_KEY_ID: "prod-key", STEAM_API_KEY: "prod-steam" }],
  );
  assert.equal("SQUARE_BLOB_ACCESS_KEY_ID" in values, false);
  assert.equal("STEAM_API_KEY" in values, false);
  assert.deepEqual(withheld, []);
});

test("the production value is refused however it was set, and never printed", () => {
  for (const given of ["prod-key", " prod-key "]) {
    let message = "";
    try {
      withheldCredentials({ SQUARE_BLOB_SECRET_ACCESS_KEY: given }, [
        {},
        { SQUARE_BLOB_SECRET_ACCESS_KEY: "prod-key" },
      ]);
    } catch (error) {
      message = (error as Error).message;
    }
    assert.ok(
      message.startsWith(
        `${TEST_CREDENTIAL_REFUSAL} SQUARE_BLOB_SECRET_ACCESS_KEY `,
      ),
      message,
    );
    assert.doesNotMatch(message, /prod-key/);
  }
});

test("Arcade's signing keys and dispatch secret never reach a test run", () => {
  // Keys that sign identity tokens real game servers accept, and the secret
  // that drives the Arcade worker's routes (arcade.md 5.3 and 9.7).
  for (const name of ["ARCADE_ID_KEYS", "ARCADE_DISPATCH_SECRET"]) {
    assert.equal(WITHHELD_CREDENTIALS[name], "", name);
    const { values, withheld } = withheldCredentials({}, [
      { [name]: "production-value" },
    ]);
    assert.equal(values[name], "");
    assert.deepEqual(withheld, [name]);
    assert.throws(
      () =>
        withheldCredentials({ [name]: "production-value" }, [
          { [name]: "production-value" },
        ]),
      (error: Error) =>
        error.message.startsWith(`${TEST_CREDENTIAL_REFUSAL} ${name} `) &&
        !error.message.includes("production-value"),
    );
  }
});

test("a test run signs with its own auth secret, never production's", () => {
  // Production's would let a test run, or an agent writing a spec, mint
  // email verification tokens and two-factor challenges that production
  // accepts, and read TOTP secrets it encrypted. It was once kept here as
  // "signs this server's own cookies"; it does more than that.
  const name = "BETTER_AUTH_SECRET";
  assert.equal(WITHHELD_CREDENTIALS[name], TEST_AUTH_SECRET);
  assert.ok(TEST_AUTH_SECRET.length >= 32, "Better Auth needs 32 characters");
  const { values, withheld } = withheldCredentials({}, [
    { [name]: "production-auth-secret-value-0123456789" },
  ]);
  assert.equal(values[name], TEST_AUTH_SECRET);
  assert.deepEqual(withheld, [name]);
  // A test secret of the run's own, in .env.test.local, is kept.
  assert.deepEqual(
    withheldCredentials({ [name]: "a-test-secret-of-its-own-0123456789" }, [
      { [name]: "production-auth-secret-value-0123456789" },
    ]).values,
    {
      ...Object.fromEntries(
        Object.entries(WITHHELD_CREDENTIALS).filter(([key]) => key !== name),
      ),
    },
  );
  assert.throws(
    () =>
      withheldCredentials(
        { [name]: "production-auth-secret-value-0123456789" },
        [{ [name]: "production-auth-secret-value-0123456789" }],
      ),
    (error: Error) =>
      error.message.startsWith(`${TEST_CREDENTIAL_REFUSAL} ${name} `) &&
      !error.message.includes("production-auth-secret-value"),
  );
});

test("every production secret is withheld, guarded or kept for a stated reason", () => {
  // Kept in a test run, because none writes to or spends from a service:
  const kept: Record<string, string> = {
    DATABASE_CA_CERT:
      "TLS for a connection the guard confines to a test database",
    DATABASE_CLIENT_CERT: "the same",
    DATABASE_CLIENT_KEY: "the same",
    CATALOG_DATABASE_CA_CERT: "the same",
    CATALOG_DATABASE_CLIENT_CERT: "the same",
    CATALOG_DATABASE_CLIENT_KEY: "the same",
    SOURCE_DATABASE_CA_CERT: "the same",
    REDIS_CA_CERT: "the same",
    TURNSTILE_SECRET_KEY: "checking a challenge is free and changes nothing",
    GOOGLE_CLIENT_SECRET:
      "only exchanges a code issued after a person signs in",
    DISCORD_CLIENT_SECRET: "the same",
    IGDB_WEBHOOK_SECRET: "checks incoming webhooks, sends nothing",
  };
  const covered = new Set([
    ...Object.keys(WITHHELD_CREDENTIALS),
    ...GUARDED_CONNECTION_VARIABLES,
    ...Object.keys(kept),
  ]);
  const secrets = PRODUCTION_ENV.filter((variable) => variable.secret).map(
    (variable) => variable.name,
  );
  // A new provider secret needs a decision here before it reaches a test run.
  assert.deepEqual(
    secrets.filter((name) => !covered.has(name)),
    [],
  );
  for (const name of Object.keys(kept))
    assert.ok(
      secrets.includes(name),
      `${name} is no longer a production secret`,
    );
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
    ["tests/e2e/fixtures/arcade.ts", "loadTestEnvironment()"],
    ["tests/e2e/fixtures/contact.ts", "loadTestEnvironment()"],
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
