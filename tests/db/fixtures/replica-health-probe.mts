import "../../../scripts/testing/require-test-database";

/**
 * Runs the replica health's product database schema probe as the site runs
 * it: through the API pool, as `uloggd_backend`, against the local test
 * database. Run in a child process by `tests/db/replica-health.test.mts`,
 * because the probe carries the `server-only` marker, which needs the
 * react-server condition.
 *
 * REPLICA_HEALTH_PROBE_TIMES says how many times to ask; the answers are
 * printed as one JSON line, with the sentinel list the probe asks about. An
 * ask that throws answers its error's name and message. With
 * REPLICA_HEALTH_PROBE_DATABASE=off the product database is switched off
 * here, after the guard loaded the test environment, which would otherwise
 * fill it again from .env.test.local.
 */
if (process.env.REPLICA_HEALTH_PROBE_DATABASE === "off")
  process.env.DATABASE_URL = "";

const { databaseSchemaAnswers, PRODUCT_SCHEMA } =
  await import("@/server/health/health-probes");

const answers: unknown[] = [];
for (let at = 0; at < Number(process.env.REPLICA_HEALTH_PROBE_TIMES ?? 1); at++)
  try {
    answers.push(await databaseSchemaAnswers());
  } catch (error) {
    answers.push({
      error: (error as Error).name,
      message: (error as Error).message,
    });
  }
console.log(JSON.stringify({ answers, sentinels: PRODUCT_SCHEMA }));
// The API pool keeps the process alive.
process.exit(0);
