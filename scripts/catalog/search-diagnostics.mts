/**
 * npm run catalog:search:diagnose -- [--label=after] [queries...]
 *
 * Private diagnostics for search relevance, never a public surface: for each
 * query, the top ten exactly as the site ranks them, with the game type, the
 * relevance tier and score, uloggd popularity, how the text matched and the
 * final score when the provider exposes one. Written to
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
  const hasScore = (
    await pool.query(
      "select count(*)::int as n from information_schema.columns where table_schema='catalog' and table_name='games' and column_name='catalog_relevance_score'",
    )
  ).rows[0].n;
  const search = new PostgresSearchProvider(pool);
  const report: Record<string, unknown[]> = {};
  let markdown = `# Search diagnostics: ${label}\n\n${new Date().toISOString()}\n`;
  for (const query of corpus) {
    const explained =
      "explain" in search && typeof search.explain === "function"
        ? await (
            search.explain as (
              q: string,
              n: number,
            ) => Promise<
              {
                id: number;
                finalScore: number;
                textScore: number;
                match: string;
              }[]
            >
          )(query, 10)
        : null;
    const ids = explained
      ? explained.map((row) => row.id)
      : (await search.search(query, 10)).map((row) => row.id);
    const { rows } = await pool.query(
      `with q as (select catalog.fold($2::text) as term)
       select g.id, g.name, coalesce(g.category,0) as type, g.catalog_relevance_tier as tier,
         ${hasScore ? "round(g.catalog_relevance_score::numeric,1)" : "null"} as catalog_score,
         coalesce(s.popularity_score,0) as uloggd_popularity,
         g.cover_image_id is not null as cover,
         case when catalog.fold(g.name)=q.term then 'exact canonical'
              when g.aliases_folded @> array[q.term] then 'exact alias'
              when catalog.fold(g.name) like q.term||'%' then 'canonical prefix'
              when exists(select 1 from unnest(g.aliases_folded) a where a like q.term||'%') then 'alias prefix'
              when to_tsvector('simple',catalog.fold(g.name)) @@ websearch_to_tsquery('simple',q.term) then 'canonical words'
              when g.search_vector @@ websearch_to_tsquery('simple',q.term) then 'alias words'
              else 'fuzzy' end as match
       from catalog.games g cross join q
       left join catalog.community_signals s on s.game_id=g.id
       where g.id = any($1::bigint[])`,
      [ids, query],
    );
    const byId = new Map(rows.map((row) => [Number(row.id), row]));
    const top = ids.map((id, index) => {
      const row = byId.get(id)!;
      const extra = explained?.[index];
      return {
        position: index + 1,
        name: row.name,
        type: TYPES[row.type] ?? String(row.type),
        tier: row.tier,
        catalogScore:
          row.catalog_score === null ? null : Number(row.catalog_score),
        uloggdPopularity: Number(row.uloggd_popularity),
        cover: row.cover,
        match: extra?.match ?? row.match,
        finalScore: extra ? Math.round(extra.finalScore * 10) / 10 : null,
      };
    });
    report[query] = top;
    markdown += `\n## ${query}\n\n| # | name | type | tier | catalog score | uloggd pop | match | final |\n|---|---|---|---|---|---|---|---|\n`;
    for (const row of top)
      markdown += `| ${row.position} | ${row.name.replace(/\|/g, "/")} | ${row.type} | ${row.tier} | ${row.catalogScore ?? "-"} | ${row.uloggdPopularity} | ${row.match} | ${row.finalScore ?? "-"} |\n`;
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
