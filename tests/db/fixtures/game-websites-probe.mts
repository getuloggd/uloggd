import "../../../scripts/testing/require-test-database";

/**
 * Runs the catalogue's website readers, the refresh queue and the replica
 * health's catalogue schema probe as the site does: through the catalogue
 * pool, as `uloggd_catalog`, with the environment the parent chose
 * (catalogue on or off, the end-to-end harness on or off). Run in a child
 * process by `tests/db/catalog-websites.test.mts`, because these modules
 * carry the `server-only` marker, which needs the react-server condition.
 *
 * GAME_WEBSITES_PROBE_STEPS is a JSON list of reads; the answers are printed,
 * in order, as one JSON line. A read that throws answers its error's name and
 * message. GAME_WEBSITES_PROBE_CATALOGUE=off empties CATALOG_DATABASE_URL
 * here, after the guard loaded the test environment, which would otherwise
 * fill it again from .env.test.local.
 */
type Step =
  | { game: number }
  | { hosts: string[] }
  | { refresh: number }
  | { schema: true };

if (process.env.GAME_WEBSITES_PROBE_CATALOGUE === "off")
  process.env.CATALOG_DATABASE_URL = "";

const { readGameWebsites, readOfficialGamesByHost } =
  await import("@/features/catalog/server/game-websites");
const { queueGameRefresh } =
  await import("@/features/catalog/server/persistent-catalog");
const { catalogSchemaAnswers } = await import("@/server/health/health-probes");

const steps: Step[] = JSON.parse(process.env.GAME_WEBSITES_PROBE_STEPS ?? "[]");
const answers: unknown[] = [];
for (const step of steps) {
  try {
    if ("game" in step) answers.push(await readGameWebsites(step.game));
    else if ("hosts" in step)
      answers.push(await readOfficialGamesByHost(step.hosts));
    else if ("schema" in step) answers.push(await catalogSchemaAnswers());
    else answers.push((await queueGameRefresh(step.refresh)) ?? null);
  } catch (error) {
    answers.push({
      error: (error as Error).name,
      message: (error as Error).message,
    });
  }
}
console.log(JSON.stringify(answers));
// The catalogue pool and the search state keep the process alive.
process.exit(0);
