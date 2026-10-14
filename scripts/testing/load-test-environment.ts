import { generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config, parse } from "dotenv";
import {
  GUARDED_CONNECTION_VARIABLES,
  TEST_DATABASE_FLAG,
  TEST_DATABASE_REFUSAL,
  assertTestEnvironment,
  productionHostsFrom,
  withheldCredentials,
} from "./test-database-guard";

/**
 * Loads the environment a test run will actually see, then refuses it if any
 * connection could reach production. Call it before anything opens a
 * connection: the DB suite preloads it, Playwright runs it from its config,
 * and the fixtures and test scripts call it themselves.
 *
 * Order matters because dotenv never overrides a variable already set:
 * the shell wins, then `.env.test.local` (local test URLs, or an empty value to
 * switch a connection off), then `.env.local`. Loading the files here, before
 * any test file does it for itself, is what makes the check see the final
 * values; a later `config({ path: ".env.local" })` cannot change them.
 *
 * Provider credentials (`WITHHELD_CREDENTIALS`) are settled between the two
 * files: one the shell and `.env.test.local` leave unset is set here, empty
 * or inert, so neither `.env.local` nor Next's own loading (which also never
 * overrides, empty values included) can bring production's in. Children
 * inherit the result, so the E2E server and Playwright's workers see it too.
 */
export function loadTestEnvironment(options: { requireFlag?: boolean } = {}) {
  config({ path: ".env.test.local", quiet: true });

  const production = [
    ".env.production",
    ".env.production.local",
    ".env.local",
  ].flatMap((file) => (existsSync(file) ? [parse(readFileSync(file))] : []));

  let credentials: ReturnType<typeof withheldCredentials>;
  try {
    credentials = withheldCredentials(process.env, production);
  } catch (error) {
    throw new Error(
      `${(error as Error).message}\n` +
        `Give the test run its own credential in .env.test.local, or an empty value to leave the service off, ` +
        `and never export production values into a test run. See docs/operations/test-database-guard.md.`,
    );
  }
  Object.assign(process.env, credentials.values);
  if (credentials.withheld.length)
    console.warn(
      `Test environment: production credentials withheld (${credentials.withheld.join(", ")}); ` +
        `a test value in .env.test.local is used instead when set.`,
    );

  config({ path: ".env.local", quiet: true });

  const productionHosts = productionHostsFrom(
    production.flatMap((values) =>
      GUARDED_CONNECTION_VARIABLES.map((name) => values[name]),
    ),
  );

  try {
    if (options.requireFlag && process.env[TEST_DATABASE_FLAG] !== "1")
      throw new Error(
        `${TEST_DATABASE_REFUSAL} ${TEST_DATABASE_FLAG}=1 is not set.`,
      );
    assertTestEnvironment(process.env, productionHosts);
  } catch (error) {
    throw new Error(
      `${(error as Error).message}\n` +
        `Point every connection at a local test database (export the URLs or put them in .env.test.local, ` +
        `with an empty value for any connection the run does not need) and set ${TEST_DATABASE_FLAG}=1. ` +
        `See docs/operations/test-database-guard.md.`,
    );
  }
}

/** The two fixture origins (scripts/testing/arcade-fixture-server.ts). */
export const ARCADE_E2E_FIXTURE_ORIGINS = [
  "http://arcade-fixture.localhost:3201",
  "http://arcade-evil.localhost:3202",
] as const;

/**
 * Where `npm run e2e:serve` leaves the dispatch secret of the server it
 * started, for a Playwright run in another terminal that reuses that server.
 * The system's temporary directory, never the repository; removed when the
 * server stops.
 */
export const ARCADE_E2E_SHARED_FILE = join(tmpdir(), "uloggd-e2e-arcade.json");

/**
 * The Arcade variables of an E2E run (arcade.md 9.7), on top of what
 * `loadTestEnvironment` settled. The test guard withholds the production
 * `ARCADE_ID_KEYS` and `ARCADE_DISPATCH_SECRET` (empty), so a run gets
 * throwaway ones: a P-256 key made in memory and a random secret, for that
 * run only. A non-empty value the shell or `.env.test.local` set is kept, and
 * so are the values a parent process already chose, which is how Playwright's
 * workers and the server it starts end up with the same ones.
 *
 * `ARCADE_E2E_ORIGINS` and `ARCADE_E2E_HEARTBEAT_SECONDS` are set here too.
 * None of this is honoured unless `ULOGGD_E2E=1`, which production refuses.
 *
 * `share: "write"` (the serve script) records the dispatch secret in
 * `ARCADE_E2E_SHARED_FILE`; `share: "read"` (Playwright) takes it from there
 * when it has none, so specs that call the worker routes agree with a server
 * started separately. The signing key never leaves the server's process.
 */
export function arcadeE2EEnvironment(
  env: Record<string, string | undefined>,
  options: { share?: "read" | "write"; sharedFile?: string } = {},
): Record<string, string> {
  const given = (name: string) => env[name]?.trim() || undefined;
  const sharedFile = options.sharedFile ?? ARCADE_E2E_SHARED_FILE;
  let shared: { ARCADE_DISPATCH_SECRET?: string } = {};
  if (options.share === "read" && existsSync(sharedFile))
    try {
      shared = JSON.parse(readFileSync(sharedFile, "utf8"));
    } catch {
      shared = {};
    }
  const values = {
    ARCADE_ID_KEYS: given("ARCADE_ID_KEYS") ?? ephemeralSigningKeys(),
    ARCADE_DISPATCH_SECRET:
      given("ARCADE_DISPATCH_SECRET") ??
      (typeof shared.ARCADE_DISPATCH_SECRET === "string" &&
      shared.ARCADE_DISPATCH_SECRET.length >= 32
        ? shared.ARCADE_DISPATCH_SECRET
        : randomBytes(32).toString("base64url")),
    ARCADE_E2E_ORIGINS:
      given("ARCADE_E2E_ORIGINS") ?? ARCADE_E2E_FIXTURE_ORIGINS.join(","),
    // Short enough that the kill spec sees a close well inside its minute.
    ARCADE_E2E_HEARTBEAT_SECONDS: given("ARCADE_E2E_HEARTBEAT_SECONDS") ?? "5",
  };
  if (options.share === "write") {
    writeFileSync(
      sharedFile,
      JSON.stringify({ ARCADE_DISPATCH_SECRET: values.ARCADE_DISPATCH_SECRET }),
      { mode: 0o600 },
    );
  }
  return values;
}

/** Forgets the shared secret, when the server that owned it stops. */
export function forgetArcadeE2EShare(sharedFile = ARCADE_E2E_SHARED_FILE) {
  rmSync(sharedFile, { force: true });
}

/** One throwaway signing key, in the shape `ARCADE_ID_KEYS` takes. */
function ephemeralSigningKeys() {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const { d, x, y } = privateKey.export({ format: "jwk" });
  const now = new Date();
  const kid = `arc-${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-e2e`;
  return JSON.stringify([{ kid, d, x, y, state: "sign" }]);
}
