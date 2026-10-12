import { existsSync, readFileSync } from "node:fs";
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
