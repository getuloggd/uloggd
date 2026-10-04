/**
 * npm run catalog:benchmark
 *
 * Search quality first, then speed, against the catalog database the
 * environment points at. Quality: each query in the corpus names what must
 * appear at the top; the report shows the actual top results beside the
 * expectation and fails the run if one is missed. Speed: client p50/p95/p99
 * (includes the network between this machine and the database) and the
 * server-side execution time from EXPLAIN ANALYZE, which does not.
 *
 * Also times the reads a page makes: game cards by id, a company by slug,
 * a series, the home shelves and the embed registry.
 */
import nextEnv from "@next/env";
import { Pool } from "pg";
import { mkdir, writeFile } from "node:fs/promises";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { PostgresSearchProvider } from "../../src/integrations/catalog-postgres/search-provider";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";

nextEnv.loadEnvConfig(process.cwd(), true);
const pool = new Pool({
  ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
  max: 2,
  connectionTimeoutMillis: 10000,
});
const runs =
  Number(process.argv.find((v) => v.startsWith("--runs="))?.split("=")[1]) ||
  20;

const percentile = (values: number[], percent: number) =>
  +values
    .toSorted((a, b) => a - b)
    [Math.min(values.length - 1, Math.floor(values.length * percent))].toFixed(
      1,
    );

type Expectation = {
  query: string;
  /** Each regex must match one of the first `within` names. */
  expect: RegExp[];
  within: number;
  /** No result in the first ten may be tier 0 (noise). */
  noNoiseInTop10?: boolean;
  /** The first result must match this. */
  first?: RegExp;
};

const corpus: Expectation[] = [
  {
    query: "portal",
    first: /^Portal$/,
    // IGDB has three games named exactly "Portal"; exact matches come first.
    expect: [/^Portal$/, /^Portal 2$/],
    within: 5,
  },
  { query: "witchr", expect: [/^The Witcher/], within: 3 },
  {
    query: "final fantasi",
    first: /^Final Fantasy/,
    expect: [/^Final Fantasy/],
    within: 1,
  },
  {
    query: "pokemon",
    first: /^Pok[eé]mon/,
    expect: [/^Pok[eé]mon/],
    within: 1,
  },
  {
    query: "pokémon",
    first: /^Pok[eé]mon/,
    expect: [/^Pok[eé]mon/],
    within: 1,
  },
  {
    query: "zelda breath",
    first: /Breath of the Wild/,
    expect: [/The Legend of Zelda: Breath of the Wild/],
    within: 3,
  },
  { query: "gta san", expect: [/Grand Theft Auto: San Andreas/], within: 3 },
  {
    query: "resident",
    first: /^Resident Evil/,
    expect: [/^Resident Evil/],
    within: 1,
    noNoiseInTop10: true,
  },
  {
    query: "minecraft",
    first: /^Minecraft$/,
    expect: [/^Minecraft$/],
    within: 1,
  },
  { query: "mario", expect: [/Mario/], within: 1, noNoiseInTop10: true },
  { query: "halo", expect: [/^Halo/], within: 3, noNoiseInTop10: true },
  { query: "the", expect: [/./], within: 10, noNoiseInTop10: true },
  { query: "game", expect: [/./], within: 10, noNoiseInTop10: true },
  { query: "test", expect: [/./], within: 10, noNoiseInTop10: true },
];

async function tiers(ids: number[]) {
  const { rows } = await pool.query<{ id: string; tier: number }>(
    "select id, catalog_relevance_tier as tier from catalog.games where id = any($1::bigint[])",
    [ids],
  );
  return new Map(rows.map((row) => [Number(row.id), row.tier]));
}

try {
  const search = new PostgresSearchProvider(pool);
  // An obscure title must stay findable by its exact name: pick a tier-0
  // game with a name no other row shares.
  const obscure = (
    await pool.query<{ name: string; id: string }>(
      `select name, id from catalog.games g where catalog_relevance_tier = 0 and deleted_at is null
         and length(name) between 8 and 40 and name ~ '^[A-Za-z0-9 :]+$'
         and (select count(*) from catalog.games o where catalog.fold(o.name) = catalog.fold(g.name)) = 1
       order by id limit 1`,
    )
  ).rows[0];
  const cases = [...corpus];
  if (obscure)
    cases.push({
      query: obscure.name,
      first: new RegExp(
        `^${obscure.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
      ),
      expect: [],
      within: 1,
    });

  const quality = [];
  const latency = [];
  let failures = 0;
  for (const item of cases) {
    const rows = await search.search(item.query, 12);
    const names = rows.map((row) => row.name);
    const tierOf = await tiers(rows.map((row) => row.id));
    const problems: string[] = [];
    if (item.first && !item.first.test(names[0] ?? ""))
      problems.push(`first is "${names[0] ?? "nothing"}"`);
    for (const pattern of item.expect)
      if (!names.slice(0, item.within).some((name) => pattern.test(name)))
        problems.push(`${pattern} not in top ${item.within}`);
    if (item.noNoiseInTop10) {
      // Noise is allowed only as an exact name match (a game called "Game").
      const exact = (name: string) =>
        name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase() ===
        item.query.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      const noise = rows
        .slice(0, 10)
        .filter((row) => tierOf.get(row.id) === 0 && !exact(row.name));
      if (noise.length) problems.push(`${noise.length} noise rows in top 10`);
    }
    if (problems.length) failures++;
    quality.push({
      query: item.query,
      expected:
        item.first?.source ?? item.expect.map((p) => p.source).join(" & "),
      top5: rows
        .slice(0, 5)
        .map((row) => `${row.name} [t${tierOf.get(row.id)}]`),
      pass: problems.length === 0,
      problems,
    });

    const times: number[] = [];
    for (let index = 0; index < runs; index++) {
      const start = performance.now();
      await search.search(item.query, 12);
      times.push(performance.now() - start);
    }
    const execution: number[] = [];
    const measured = new PostgresSearchProvider(pool, async (sql, values) => {
      const plan = (
        await pool.query("explain (analyze,buffers,format json) " + sql, values)
      ).rows[0]["QUERY PLAN"][0];
      execution.push(plan["Execution Time"]);
    });
    for (let index = 0; index < 5; index++)
      await measured.search(item.query, 12);
    latency.push({
      query: item.query,
      clientP50Ms: percentile(times, 0.5),
      clientP95Ms: percentile(times, 0.95),
      clientP99Ms: percentile(times, 0.99),
      serverP50Ms: percentile(execution, 0.5),
      serverP95Ms: percentile(execution, 0.95),
    });
  }

  // Browse (the catalogue page) with a filter and no query, and with one.
  const browseTimes: number[] = [];
  const baseFilters = {
    query: "",
    genres: [12],
    platforms: [],
    themes: [],
    modes: [],
    engines: [],
    types: [],
    perspectives: [],
    publishers: [],
    publisherRole: "any" as const,
    releaseStatus: "all" as const,
    ratedOnly: false,
    anticipatedOnly: false,
    yearFrom: null,
    yearTo: null,
    ratingMin: null,
    ratingCountMin: null,
    sort: "popular" as const,
    page: 1,
  };
  for (let index = 0; index < runs; index++) {
    const start = performance.now();
    await search.browse(baseFilters);
    browseTimes.push(performance.now() - start);
  }

  // The reads a page makes.
  const repository = new PostgresCatalogRepository(pool);
  const sample = (
    await pool.query<{ id: string }>(
      "select id from catalog.games where catalog_relevance_tier >= 2 order by random() limit 50",
    )
  ).rows.map((row) => Number(row.id));
  const time = async (run: () => Promise<unknown>) => {
    const values: number[] = [];
    for (let index = 0; index < runs; index++) {
      const start = performance.now();
      await run();
      values.push(performance.now() - start);
    }
    return {
      p50Ms: percentile(values, 0.5),
      p95Ms: percentile(values, 0.95),
      p99Ms: percentile(values, 0.99),
    };
  };
  const companySlug = (
    await pool.query<{ slug: string }>(
      "select slug from catalog.companies order by cardinality(published) desc limit 1",
    )
  ).rows[0]?.slug;
  const reads = {
    gamesById50: await time(() => repository.byIds(sample)),
    gameBySlug: await time(() =>
      pool.query(
        "select payload from catalog.games where slug = (select slug from catalog.games where id = $1)",
        [sample[0]],
      ),
    ),
    companyBySlug: companySlug
      ? await time(() =>
          pool.query("select * from catalog.companies where slug = $1", [
            companySlug,
          ]),
        )
      : null,
    companyShelf: companySlug
      ? await time(() =>
          pool.query(
            `select g.payload from catalog.games g left join catalog.community_signals s on s.game_id=g.id
             where g.id = any((select published from catalog.companies where slug=$1)::bigint[]) and g.deleted_at is null
             order by coalesce(s.popularity_score,0) desc, g.catalog_relevance_tier desc limit 10`,
            [companySlug],
          ),
        )
      : null,
    seriesMembers: await time(() =>
      pool.query(
        "select payload from catalog.games where collection_ids && '{3}'::integer[] and coalesce(category,0)=0 and deleted_at is null",
      ),
    ),
    communitySignals: await time(() =>
      pool.query(
        "select * from catalog.community_signals where game_id = any($1::bigint[])",
        [sample],
      ),
    ),
    embeds: await time(() =>
      pool.query(
        "select external_id, game_id, status from catalog.game_embeds where status <> 'removed'",
      ),
    ),
  };

  const sizes = (
    await pool.query(
      `select pg_database_size(current_database())::bigint as database_bytes,
        pg_indexes_size('catalog.games')::bigint as games_index_bytes,
        (select count(*) from catalog.games)::int as games`,
    )
  ).rows[0];
  const report = {
    at: new Date().toISOString(),
    executionPlatform: process.platform,
    note: "client times include network between this machine and the database; server times are EXPLAIN ANALYZE execution",
    ...sizes,
    quality,
    qualityFailures: failures,
    latency,
    browse: {
      p50Ms: percentile(browseTimes, 0.5),
      p95Ms: percentile(browseTimes, 0.95),
      p99Ms: percentile(browseTimes, 0.99),
    },
    reads,
  };
  await mkdir(".migration-artifacts/catalog", { recursive: true });
  await writeFile(
    `.migration-artifacts/catalog/benchmark-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  if (failures) process.exitCode = 1;
} finally {
  await pool.end();
}
