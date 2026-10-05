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

type Row = { id: number; name: string; type: number; tier: number };

/**
 * One relevance expectation. Every check is on positions, not membership:
 * `top` lists patterns that must hold for each of the first N results, in
 * order of the array; `first` is the first result; `within` requires a
 * pattern somewhere in the first N; `canonicalTop` requires the first N to
 * be main games, remakes or remasters; `clean` forbids non-exact tier 0 and
 * tier 1 (obscure partial matches) from the first ten.
 */
type Expectation = {
  query: string;
  first?: RegExp;
  top?: { n: number; pattern: RegExp };
  within?: { n: number; pattern: RegExp }[];
  canonicalTop?: number;
  clean?: boolean;
  not?: { n: number; pattern: RegExp };
};

// Complete games: main, remake, remaster and expanded. IGDB files some
// originals as "expanded" (Final Fantasy VII, id 427, is the 1997 game with
// 1,634 ratings; Mario Kart 8 Deluxe is another), so they count as canonical.
// Bundles, mods, packs, DLC, ports and updates do not.
const CANONICAL = new Set([0, 8, 9, 10]);

const corpus: Expectation[] = [
  {
    query: "mario",
    top: { n: 5, pattern: /Mario/ },
    canonicalTop: 3,
    clean: true,
  },
  {
    query: "zelda",
    top: { n: 5, pattern: /The Legend of Zelda/ },
    canonicalTop: 3,
    clean: true,
  },
  {
    query: "zelda breath",
    first: /^The Legend of Zelda: Breath of the Wild$/,
    not: { n: 5, pattern: /^Breath of the NES$/ },
  },
  {
    query: "witchr",
    first: /^The Witcher/,
    within: [{ n: 5, pattern: /^The Witcher( 3: Wild Hunt)?$/ }],
    not: { n: 3, pattern: /^WitchRider$/ },
  },
  {
    query: "pokemon",
    top: { n: 5, pattern: /^Pok[eé]mon/ },
    canonicalTop: 3,
    clean: true,
  },
  {
    query: "pokémon",
    top: { n: 5, pattern: /^Pok[eé]mon/ },
    canonicalTop: 3,
    clean: true,
  },
  {
    query: "portal",
    first: /^Portal$/,
    within: [{ n: 3, pattern: /^Portal 2$/ }],
    canonicalTop: 2,
  },
  {
    query: "halo",
    top: { n: 5, pattern: /^Halo/ },
    canonicalTop: 3,
    clean: true,
  },
  {
    query: "minecraft",
    first: /^Minecraft/,
    top: { n: 3, pattern: /^Minecraft/ },
  },
  {
    query: "resident",
    top: { n: 5, pattern: /^Resident Evil/ },
    canonicalTop: 5,
    clean: true,
  },
  {
    query: "gta san",
    first: /^Grand Theft Auto: San Andreas$/,
  },
  {
    query: "final fantasi",
    top: { n: 5, pattern: /^Final Fantasy/ },
    canonicalTop: 3,
  },
  { query: "the", canonicalTop: 3, clean: true },
  { query: "game", canonicalTop: 3, clean: true },
];

async function describe(ids: number[]) {
  const { rows } = await pool.query<{
    id: string;
    name: string;
    type: number;
    tier: number;
  }>(
    "select id, name, coalesce(category,0) as type, catalog_relevance_tier as tier from catalog.games where id = any($1::bigint[])",
    [ids],
  );
  const byId = new Map(rows.map((row) => [Number(row.id), row]));
  return ids.map((id) => {
    const row = byId.get(id)!;
    return { id, name: row.name, type: row.type, tier: row.tier } as Row;
  });
}

const folded = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

function judge(item: Expectation, rows: Row[]) {
  const problems: string[] = [];
  const names = rows.map((row) => row.name);
  if (item.first && !item.first.test(names[0] ?? ""))
    problems.push(`first is "${names[0] ?? "nothing"}"`);
  if (item.top)
    rows.slice(0, item.top.n).forEach((row, index) => {
      if (!item.top!.pattern.test(row.name))
        problems.push(
          `#${index + 1} "${row.name}" breaks ${item.top!.pattern}`,
        );
    });
  for (const want of item.within ?? [])
    if (!names.slice(0, want.n).some((name) => want.pattern.test(name)))
      problems.push(`${want.pattern} not in top ${want.n}`);
  if (
    item.not &&
    names.slice(0, item.not.n).some((n) => item.not!.pattern.test(n))
  )
    problems.push(`${item.not.pattern} in top ${item.not.n}`);
  if (item.canonicalTop)
    rows.slice(0, item.canonicalTop).forEach((row, index) => {
      if (!CANONICAL.has(row.type))
        problems.push(`#${index + 1} "${row.name}" is type ${row.type}`);
    });
  if (item.clean) {
    const polluted = rows
      .slice(0, 10)
      .filter((row) => row.tier < 2 && folded(row.name) !== folded(item.query));
    if (polluted.length)
      problems.push(`${polluted.length} obscure partial rows in top 10`);
  }
  return problems;
}

try {
  const search = new PostgresSearchProvider(pool);
  // An obscure (tier 1) and a noise (tier 0) title must each stay findable
  // by its whole, exact name: one no other game shares.
  const unique = async (tier: number) =>
    (
      await pool.query<{ name: string }>(
        `select name from catalog.games g where catalog_relevance_tier = $1 and deleted_at is null
           and length(name) between 8 and 40 and name ~ '^[A-Za-z][A-Za-z0-9 :]+$'
           and (select count(*) from catalog.games o where catalog.fold(o.name) = catalog.fold(g.name)) = 1
         order by id limit 1`,
        [tier],
      )
    ).rows[0]?.name;
  const cases = [...corpus];
  for (const tier of [1, 0]) {
    const name = await unique(tier);
    if (name)
      cases.push({
        query: name,
        within: [
          {
            n: 3,
            pattern: new RegExp(
              `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
            ),
          },
        ],
      });
  }

  const quality = [];
  const latency = [];
  let failures = 0;
  for (const item of cases) {
    const rows = await describe(
      (await search.search(item.query, 12)).map((row) => row.id),
    );
    const problems = judge(item, rows);
    if (problems.length) failures++;
    quality.push({
      query: item.query,
      top5: rows
        .slice(0, 5)
        .map((row) => `${row.name} [t${row.tier} type ${row.type}]`),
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
