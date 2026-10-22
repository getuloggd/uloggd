import "../../scripts/testing/require-test-database";
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { Client, Pool } from "pg";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";
import {
  readMigrations,
  applyMigrations,
} from "../../scripts/db/migration-runner";

/**
 * The catalogue's name searches (companies in the search tab, its count, the
 * publisher filter, and the lookup tables' own search) against a real
 * PostgreSQL: a `%`, `_` or `\` in the term means itself, while the fold
 * still finds a name whatever its case and accents, and the exact name still
 * ranks before a prefix before the rest. Runs only against a local database
 * (CATALOG_TEST_DATABASE_URL, from the guarded test environment).
 */
const url = process.env.CATALOG_TEST_DATABASE_URL;
const BASE = 940_000_000;
const PROBE = path.join(
  process.cwd(),
  "tests/db/fixtures/company-search-probe.mts",
);
const run = promisify(execFile);

type Step =
  | { count: string; cap: number }
  | { search: string; role?: "any" | "publisher" | "developer" }
  | { named: string; limit: number }
  | { entities: string; kind: string };
type Row = { id: number; name: string };
type Searched = { rows: (Row & { rank: number })[]; total: number };

/** The readers, run as the site runs them (see the probe). */
async function readers(steps: Step[]): Promise<unknown[]> {
  const { stdout } = await run(
    process.execPath,
    ["--import", "tsx", "--conditions=react-server", "--no-warnings", PROBE],
    {
      env: {
        ...process.env,
        CATALOG_DATABASE_URL: url ?? "",
        ULOGGD_E2E: "0",
        COMPANY_SEARCH_PROBE_STEPS: JSON.stringify(steps),
      },
      timeout: 90_000,
    },
  );
  const answers = JSON.parse(stdout.trim().split("\n").pop()!) as unknown[];
  for (const answer of answers)
    assert(
      !(answer && typeof answer === "object" && "error" in answer),
      `a read failed: ${JSON.stringify(answer)}`,
    );
  return answers;
}

const company = (
  n: number,
  name: string,
  credits: { published?: number[]; developed?: number[] } = {},
) => ({
  id: BASE + n,
  name,
  slug: `fixture-company-search-${n}`,
  published: credits.published ?? [1],
  developed: credits.developed ?? [],
  updated_at: 1,
});

const COMPANIES = [
  company(1, "Axb"),
  company(2, "A_B Games"),
  company(3, "100% Orange Juice"),
  company(4, "1000 Paper Cranes Studio"),
  company(5, "Back\\Slash Works"),
  company(6, "Émile Électronique"),
  company(7, "_RK"),
  company(8, "_RK Prefix Co"),
  // More credits than the prefix above, so it would sort before it if the
  // prefix rank read the `_` in "_rk" as a wildcard ("ark ...").
  company(9, "Ark Studio _RK", { published: [1, 2, 3, 4, 5, 6] }),
];
const ENGINES = [
  { id: BASE + 1, name: "Under_Engine" },
  { id: BASE + 2, name: "Underxengine" },
  { id: BASE + 3, name: "Motor Élan" },
];

const ours = (rows: Row[]) =>
  rows
    .filter((row) => row.id > BASE && row.id < BASE + 1000)
    .map((row) => row.name);

async function cleanup(pool: Pool) {
  await pool.query(
    "delete from catalog.companies where id > $1 and id < $1 + 1000",
    [BASE],
  );
  await pool.query(
    "delete from catalog.entities where kind = 'game_engines' and id > $1 and id < $1 + 1000",
    [BASE],
  );
}

async function withCatalog(body: () => Promise<void>) {
  assert(["localhost", "127.0.0.1"].includes(new URL(url!).hostname));
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await applyMigrations(client, await readMigrations("db/catalog"));
  } finally {
    await client.end();
  }
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await cleanup(pool);
    const repo = new PostgresCatalogRepository(pool);
    const companies = await repo.upsertCompanies(COMPANIES);
    assert.equal(companies.written, COMPANIES.length);
    const engines = await repo.upsertEntities("game_engines", ENGINES);
    assert.equal(engines.written, ENGINES.length);
    await body();
  } finally {
    await cleanup(pool);
    await pool.end();
  }
}

test(
  "a % _ or \\ in a company or lookup search means itself, and the fold still finds a name",
  { skip: !url },
  () =>
    withCatalog(async () => {
      const queries = ["_", "a_b", "%", "100%", "\\", "k\\s"];
      const answers = await readers([
        ...queries.map((search) => ({ search })),
        ...queries.map((named) => ({ named, limit: 30 })),
        ...queries.map((count) => ({ count, cap: 1000 })),
        { entities: "_", kind: "game_engines" },
        { entities: "r_e", kind: "game_engines" },
        { entities: "ÉLAN", kind: "game_engines" },
        // Fullwidth forms the fold turns into "_" and "%".
        { named: "＿", limit: 30 },
        { search: "％" },
      ]);
      const searched = answers.slice(0, 6) as Searched[];
      const named = answers.slice(6, 12) as Row[][];
      const counted = answers.slice(12, 18) as number[];
      const [underscore, inside, accented, fullwidthLine] = answers.slice(
        18,
        22,
      ) as Row[][];
      const fullwidthPercent = answers[22] as Searched;

      const expected: Record<string, string[]> = {
        _: ["_RK", "_RK Prefix Co", "A_B Games", "Ark Studio _RK"],
        a_b: ["A_B Games"],
        "%": ["100% Orange Juice"],
        "100%": ["100% Orange Juice"],
        "\\": ["Back\\Slash Works"],
        "k\\s": ["Back\\Slash Works"],
      };
      queries.forEach((query, index) => {
        const want = expected[query].toSorted();
        const listed = searched[index].rows;
        assert.deepEqual(
          ours(listed).toSorted(),
          want,
          `the search tab for ${JSON.stringify(query)}`,
        );
        assert.equal(searched[index].total, listed.length);
        assert.equal(
          counted[index],
          listed.length,
          `the tab's count for ${JSON.stringify(query)}`,
        );
        assert.deepEqual(
          ours(named[index]).toSorted(),
          want,
          `the publisher filter for ${JSON.stringify(query)}`,
        );
        // The publisher filter has no trigram match for a misspelt name, so
        // whatever else the test database holds, nothing it lists lacks the
        // term as typed.
        for (const row of named[index])
          assert(
            row.name.toLowerCase().includes(query.toLowerCase()),
            `${row.name} named for ${JSON.stringify(query)}`,
          );
      });

      assert.deepEqual(ours(underscore), ["Under_Engine"]);
      for (const row of underscore) assert(row.name.includes("_"));
      assert.deepEqual(ours(inside), ["Under_Engine"]);
      assert.deepEqual(ours(accented), ["Motor Élan"]);

      // The escape runs after the fold, so a fullwidth "＿" or "％" folds
      // into a literal "_" or "%", never into a wildcard.
      assert.deepEqual(ours(fullwidthLine).toSorted(), expected._.toSorted());
      assert.deepEqual(ours(fullwidthPercent.rows), expected["%"]);
    }),
);

test(
  "the escaped term keeps exact before prefix before the rest, and folds case and accents",
  { skip: !url },
  () =>
    withCatalog(async () => {
      const [ranked, named, exact, prefix, inside, shouted] = (await readers([
        { search: "_rk" },
        { named: "_rk", limit: 30 },
        { search: "ÉMILE ÉLECTRONIQUE" },
        { search: "emile" },
        { search: "electroniqu" },
        { named: "EMILE", limit: 30 },
      ])) as [Searched, Row[], Searched, Searched, Searched, Row[]];
      const rankOf = (answer: Searched) =>
        answer.rows
          .filter((row) => ours([row]).length)
          .map((row) => [row.name, row.rank]);

      // "Ark Studio _RK" holds "_rk" but does not start with it: read as a
      // wildcard, `like '_rk%'` called it a prefix and its credits put it
      // before the real one, and `like '%_rk%'` listed "Back\Slash Works".
      assert.deepEqual(rankOf(ranked), [
        ["_RK", 0],
        ["_RK Prefix Co", 1],
        ["Ark Studio _RK", 2],
      ]);
      assert.deepEqual(ours(named), ["_RK", "_RK Prefix Co", "Ark Studio _RK"]);

      assert.deepEqual(rankOf(exact), [["Émile Électronique", 0]]);
      assert.deepEqual(rankOf(prefix), [["Émile Électronique", 1]]);
      assert.deepEqual(rankOf(inside), [["Émile Électronique", 2]]);
      assert.deepEqual(ours(shouted), ["Émile Électronique"]);
    }),
);
