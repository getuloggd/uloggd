import "../../../scripts/testing/require-test-database";

/**
 * Runs the catalogue's name searches as the site runs them: through the
 * catalogue pool, as `uloggd_catalog`. Run in a child process by
 * `tests/db/catalog-company-search.test.mts`, because the readers carry the
 * `server-only` marker, which needs the react-server condition.
 *
 * COMPANY_SEARCH_PROBE_STEPS is a JSON list of reads; the answers are printed,
 * in order, as one JSON line. A read that throws answers its error's name and
 * message.
 */
type Step =
  | { count: string; cap: number }
  | { search: string; role?: "any" | "publisher" | "developer" }
  | { named: string; limit: number }
  | { entities: string; kind: string };

const { countCompanyRows, searchCompanyRows, companiesNamed } =
  await import("@/features/catalog/server/catalog-readers");
const { localEntities } =
  await import("@/features/catalog/server/local-catalog-readers");

const steps: Step[] = JSON.parse(
  process.env.COMPANY_SEARCH_PROBE_STEPS ?? "[]",
);
const answers: unknown[] = [];
for (const step of steps) {
  try {
    if ("count" in step)
      answers.push(await countCompanyRows(step.count, step.cap));
    else if ("search" in step)
      answers.push(
        await searchCompanyRows({
          query: step.search,
          role: step.role ?? "any",
          status: "any",
          sort: "relevance",
          page: 1,
          pageSize: 100,
        }),
      );
    else if ("named" in step)
      answers.push(await companiesNamed(step.named, step.limit));
    else
      answers.push(
        (await localEntities(step.kind, { query: step.entities })).map(
          ({ id, name }) => ({ id, name }),
        ),
      );
  } catch (error) {
    answers.push({
      error: (error as Error).name,
      message: (error as Error).message,
    });
  }
}
console.log(JSON.stringify(answers));
// The catalogue pool keeps the process alive.
process.exit(0);
