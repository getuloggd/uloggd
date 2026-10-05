/**
 * npm run catalog:search:diagnose -- [--label=after] [queries...]
 *
 * Private diagnostics for search relevance, never a public surface: for each
 * query, the top ten exactly as the site ranks them and every part of each
 * score: the match class, the exact and partial text scores, prefix and
 * compact prefix coverage, word and typo similarity, how many typed words
 * the title holds, the alias signals, the sequence numbers (match, missing,
 * conflict), catalogue relevance and its contribution, uloggd popularity and
 * the final score. If a result is in the wrong place the columns say why.
 * Written to
 * .migration-artifacts/catalog/search-diagnostics-<label>.{json,md}.
 */
import nextEnv from "@next/env";
import { Pool } from "pg";
import { mkdir, writeFile } from "node:fs/promises";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { PostgresSearchProvider } from "../../src/integrations/catalog-postgres/search-provider";

nextEnv.loadEnvConfig(process.cwd(), true);
const argument = (name: string) =>
  process.argv.find((value) => value.startsWith(`--${name}=`))?.split("=")[1];
const label = argument("label") ?? "run";
const queries = process.argv
  .slice(2)
  .filter((value) => !value.startsWith("--"));
const corpus = queries.length
  ? queries
  : [
      "mario",
      "zelda",
      "zelda breath",
      "witchr",
      "pokemon",
      "portal",
      "resident",
      "game",
      "the",
    ];

const pool = new Pool({
  ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
  max: 2,
  connectionTimeoutMillis: 10000,
  keepAlive: true,
});
pool.on("error", () => console.warn("[diagnostics] idle connection lost"));

const TYPES: Record<number, string> = {
  0: "main",
  1: "dlc",
  2: "expansion",
  3: "bundle",
  4: "standalone",
  5: "mod",
  6: "episode",
  7: "season",
  8: "remake",
  9: "remaster",
  10: "expanded",
  11: "port",
  12: "fork",
  13: "pack",
  14: "update",
};

try {
  const search = new PostgresSearchProvider(pool);
  const report: Record<string, unknown[]> = {};
  let markdown = `# Search diagnostics: ${label}\n\n${new Date().toISOString()}\n`;
  for (const query of corpus) {
    const explained = await search.explain(query, 10);
    const ids = explained.map((row) => row.id);
    const { rows } = await pool.query(
      `select g.id, g.name, coalesce(g.category,0) as type, g.catalog_relevance_tier as tier,
         coalesce(s.popularity_score,0) as uloggd_popularity,
         g.cover_image_id is not null as cover
       from catalog.games g
       left join catalog.community_signals s on s.game_id=g.id
       where g.id = any($1::bigint[])`,
      [ids],
    );
    const byId = new Map(rows.map((row) => [Number(row.id), row]));
    const round = (value: number | null | undefined, places = 1) =>
      value === null || value === undefined
        ? null
        : Math.round(value * 10 ** places) / 10 ** places;
    const top = ids.map((id, index) => {
      const row = byId.get(id)!;
      const why = explained[index];
      return {
        position: index + 1,
        name: row.name,
        type: TYPES[row.type] ?? String(row.type),
        tier: row.tier,
        cover: row.cover,
        match: why.match,
        text: round(why.textScore),
        exact: round(why.exactScore),
        partial: round(why.partialScore),
        prefix: round(why.namePrefix, 2),
        compactPrefix: round(why.compactPrefix, 2),
        words: why.nameWords,
        nameSimilarity: round(why.nameSimilarity, 2),
        tokenCoverage: round(why.tokenCoverage, 2),
        leadSimilarity: round(why.leadSimilarity, 2),
        alias: {
          prefix: round(why.aliasPrefix, 2),
          words: why.aliasWords,
          similarity: round(why.aliasSimilarity, 2),
        },
        sequence: why.sequence,
        sequenceScore: why.sequenceScore,
        closeness: round(why.closeness, 2),
        catalogScore: round(why.catalog),
        catalogContribution: round(why.catalogContribution),
        uloggdPopularity: Number(row.uloggd_popularity),
        uloggdContribution: round(why.uloggd),
        finalScore: round(why.finalScore),
      };
    });
    report[query] = top;
    markdown += `\n## ${query}\n\n| # | name | type | tier | match | text | exact | partial | prefix | compact | words | name sim | tokens | lead sim | alias p/w/sim | sequence | close | catalog | +catalog | uloggd | final |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n`;
    const cell = (value: unknown) =>
      value === null || value === undefined || value === false
        ? "-"
        : value === true
          ? "yes"
          : String(value);
    for (const row of top)
      markdown += `| ${row.position} | ${row.name.replace(/\|/g, "/")} | ${row.type} | ${row.tier} | ${row.match} | ${cell(row.text)} | ${cell(row.exact)} | ${cell(row.partial)} | ${cell(row.prefix)} | ${cell(row.compactPrefix)} | ${cell(row.words)} | ${cell(row.nameSimilarity)} | ${cell(row.tokenCoverage)} | ${cell(row.leadSimilarity)} | ${cell(row.alias.prefix)}/${cell(row.alias.words)}/${cell(row.alias.similarity)} | ${row.sequence ? `${row.sequence} ${row.sequenceScore > 0 ? "+" : ""}${row.sequenceScore}` : "-"} | ${cell(row.closeness)} | ${cell(row.catalogScore)} | ${cell(row.catalogContribution)} | ${cell(row.uloggdContribution)} | ${cell(row.finalScore)} |\n`;
  }
  await mkdir(".migration-artifacts/catalog", { recursive: true });
  await writeFile(
    `.migration-artifacts/catalog/search-diagnostics-${label}.json`,
    JSON.stringify(report, null, 2),
  );
  await writeFile(
    `.migration-artifacts/catalog/search-diagnostics-${label}.md`,
    markdown,
  );
  console.log(markdown);
} finally {
  await pool.end();
}
