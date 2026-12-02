import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config } from "dotenv";
import { loadTestEnvironment } from "../../../../scripts/testing/load-test-environment";
import {
  GUARDED_CONNECTION_VARIABLES,
  INERT_CREDENTIAL,
  TEST_DATABASE_FLAG,
  WITHHELD_CREDENTIALS,
} from "../../../../scripts/testing/test-database-guard";

// CommonJS whose names only its default export carries under ESM.
const { loadEnvConfig } = createRequire(import.meta.url)(
  "@next/env",
) as typeof import("@next/env");

/**
 * The loader end to end, in a throwaway directory with its own env files.
 *
 * e2e uploads once reached the production bucket: the database guard held,
 * and the bucket credentials came in from `.env.local` beside it. What
 * matters is the value a run finally sees, after every loader that comes
 * later (a test's own dotenv call, Next's env loading, a child process), so
 * that is what is checked. The values here are made up.
 */
const production = {
  SQUARE_BLOB_ACCESS_KEY_ID: "production-blob-key",
  SQUARE_BLOB_SECRET_ACCESS_KEY: "production-blob-secret",
  SQUARE_BLOB_BUCKET: "public",
  VAPID_PRIVATE_KEY: "production-vapid-private",
  PUSH_DISPATCH_SECRET: "production-push-secret",
  STEAM_API_KEY: "production-steam-key",
  RESEND_API_KEY: "production-resend-key",
  TWITCH_CLIENT_ID: "production-twitch-id",
  TWITCH_CLIENT_SECRET: "production-twitch-secret",
  DATABASE_URL: "postgresql://app:pw@db.example.com:5432/uloggd_final_1",
};
const testDatabase = {
  [TEST_DATABASE_FLAG]: "1",
  DATABASE_URL: "postgresql://uloggd_test@127.0.0.1:5549/legacy_fixture",
};

const startingDirectory = process.cwd();
// Nothing from the shell running the suite may decide these cases.
const shell = { ...process.env };
for (const name of [
  ...Object.keys(WITHHELD_CREDENTIALS),
  ...GUARDED_CONNECTION_VARIABLES,
  ...Object.keys(production),
  TEST_DATABASE_FLAG,
  "__NEXT_PROCESSED_ENV",
  // NODE_ENV=test would make Next skip `.env.local`, and the case pass empty.
  "NODE_ENV",
])
  delete shell[name];

let directory = "";
let notices: string[] = [];
let warn: ReturnType<typeof mock.method>;

function envFile(name: string, values: Record<string, string>) {
  writeFileSync(
    join(directory, name),
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n"),
  );
}

beforeEach(() => {
  for (const name of Object.keys(process.env))
    if (!(name in shell)) delete process.env[name];
  Object.assign(process.env, shell);
  directory = mkdtempSync(join(tmpdir(), "uloggd-test-env-"));
  process.chdir(directory);
  notices = [];
  warn = mock.method(console, "warn", (line: string) => notices.push(line));
});

afterEach(() => {
  warn.mock.restore();
  process.chdir(startingDirectory);
  rmSync(directory, { recursive: true, force: true });
});

test("a credential only .env.local holds never reaches the run", () => {
  envFile(".env.local", production);
  envFile(".env.test.local", testDatabase);

  loadTestEnvironment({ requireFlag: true });

  const seen = () => ({
    blobKey: process.env.SQUARE_BLOB_ACCESS_KEY_ID,
    blobSecret: process.env.SQUARE_BLOB_SECRET_ACCESS_KEY,
    vapid: process.env.VAPID_PRIVATE_KEY,
    push: process.env.PUSH_DISPATCH_SECRET,
    steam: process.env.STEAM_API_KEY,
    resend: process.env.RESEND_API_KEY,
    twitch: process.env.TWITCH_CLIENT_SECRET,
  });
  const expected = {
    blobKey: "",
    blobSecret: "",
    vapid: "",
    push: "",
    steam: "",
    resend: INERT_CREDENTIAL,
    twitch: INERT_CREDENTIAL,
  };
  assert.deepEqual(seen(), expected);
  // Only credentials: the rest of the configuration still loads.
  assert.equal(process.env.SQUARE_BLOB_BUCKET, "public");
  assert.equal(process.env.TWITCH_CLIENT_ID, "production-twitch-id");

  // What comes later cannot bring them back: a test file's own dotenv call,
  // Next's loading (Playwright's config and every Next server), a child.
  config({ path: ".env.local", quiet: true });
  assert.deepEqual(seen(), expected);
  loadEnvConfig(directory, true, { info() {}, error() {} }, true);
  assert.deepEqual(seen(), expected);
  const child = spawnSync(
    process.execPath,
    [
      "-e",
      "process.stdout.write(JSON.stringify([process.env.SQUARE_BLOB_ACCESS_KEY_ID, process.env.RESEND_API_KEY]))",
    ],
    { encoding: "utf8" },
  );
  assert.deepEqual(JSON.parse(child.stdout), ["", INERT_CREDENTIAL]);

  // One line that names what was withheld, never a value.
  assert.equal(notices.length, 1);
  for (const name of ["SQUARE_BLOB_ACCESS_KEY_ID", "RESEND_API_KEY"])
    assert.match(notices[0], new RegExp(name));
  assert.doesNotMatch(notices[0], /production-/);
});

test("a value from .env.test.local is the one the run sees", () => {
  envFile(".env.local", production);
  envFile(".env.test.local", {
    ...testDatabase,
    SQUARE_BLOB_ACCESS_KEY_ID: "test-blob-key",
    SQUARE_BLOB_SECRET_ACCESS_KEY: "test-blob-secret",
    // Empty switches a service off explicitly.
    STEAM_API_KEY: "",
  });

  loadTestEnvironment({ requireFlag: true });

  assert.equal(process.env.SQUARE_BLOB_ACCESS_KEY_ID, "test-blob-key");
  assert.equal(process.env.SQUARE_BLOB_SECRET_ACCESS_KEY, "test-blob-secret");
  assert.equal(process.env.STEAM_API_KEY, "");
  assert.equal(process.env.VAPID_PRIVATE_KEY, "");
  assert.equal(notices.length, 1);
  assert.doesNotMatch(notices[0], /SQUARE_BLOB|STEAM_API_KEY/);
});

test("the production value copied into .env.test.local is refused", () => {
  envFile(".env.local", production);
  envFile(".env.test.local", {
    ...testDatabase,
    SQUARE_BLOB_ACCESS_KEY_ID: "production-blob-key",
  });
  assert.throws(
    () => loadTestEnvironment({ requireFlag: true }),
    (error: Error) =>
      /^Refusing to run tests with a production credential\. SQUARE_BLOB_ACCESS_KEY_ID /.test(
        error.message,
      ) && !error.message.includes("production-blob-key"),
  );
});

test("the production value exported into the shell is refused", () => {
  envFile(".env.local", production);
  envFile(".env.test.local", testDatabase);
  process.env.RESEND_API_KEY = "production-resend-key";
  assert.throws(
    () => loadTestEnvironment({ requireFlag: true }),
    (error: Error) =>
      /production credential\. RESEND_API_KEY /.test(error.message) &&
      !error.message.includes("production-resend-key"),
  );
});

test("with no env files at all nothing is withheld and nothing is said", () => {
  loadTestEnvironment();
  assert.equal(process.env.SQUARE_BLOB_ACCESS_KEY_ID, "");
  assert.equal(process.env.RESEND_API_KEY, INERT_CREDENTIAL);
  assert.deepEqual(notices, []);
});
