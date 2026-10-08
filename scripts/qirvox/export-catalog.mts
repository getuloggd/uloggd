/**
 * npm run qirvox:export
 *
 * A snapshot of what search reads from the catalogue, for benchmarking Qirvox
 * against today's PostgreSQL search on the same data without either one
 * touching the source during a measurement. Reads the catalogue that
 * CATALOG_DATABASE_URL points at inside a READ ONLY transaction (the server
 * refuses any write), pages by id, and writes NDJSON to .qirvox/ (ignored by
 * git). Only the search columns: no payloads, nothing about people.
 *
 * With --full, also the filter columns and each game's payload (the public
 * IGDB document the app renders), so a local copy can run filtered pages and
 * hydration as production does: about a gigabyte.
 *
 * Never prints the connection string or any credential.
 */
import nextEnv from "@next/env";
import { Client } from "pg";
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { once } from "node:events";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";

nextEnv.loadEnvConfig(process.cwd(), true);
const OUT = ".qirvox";
const full = process.argv.includes("--full");
const PAGE = full ? 5_000 : 20_000;

const client = new Client({
  ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
  connectionTimeoutMillis: 15_000,
  statement_timeout: 120_000,
});

async function write(stream: NodeJS.WritableStream, line: string) {
  if (!stream.write(line)) await once(stream, "drain");
}

try {
  await client.connect();
  await client.query("set default_transaction_read_only = on");
  await client.query("begin isolation level repeatable read read only");
  await mkdir(OUT, { recursive: true });

  const games = createWriteStream(`${OUT}/games.ndjson`);
  let after = 0;
  let total = 0;
  for (;;) {
    const { rows } = await client.query(
      `select id::text,name,slug,aliases,aliases_folded,category,status,
         first_release_date::text,cover_image_id,catalog_relevance_tier as tier,
         catalog_relevance_score as relevance,deleted_at is not null as deleted,
         parent_game_id::text,version_parent_id::text,search_text${
           full
             ? `,genre_ids,platform_ids,theme_ids,mode_ids,perspective_ids,company_ids,
         engine_ids,collection_ids,franchise_ids,detail_complete,payload`
             : ""
         }
       from catalog.games g where g.id>$1 order by g.id limit $2`,
      [after, PAGE],
    );
    if (!rows.length) break;
    for (const row of rows) await write(games, JSON.stringify(row) + "\n");
    after = Number(rows.at(-1).id);
    total += rows.length;
    process.stdout.write(`\rgames ${total}`);
  }
  games.end();
  await once(games, "finish");

  const signals = createWriteStream(`${OUT}/community-signals.ndjson`);
  const { rows } = await client.query(
    `select game_id::text,rating_count,weighted_rating,review_count,library_count,
       wishlist_count,popularity_score,trending_score from catalog.community_signals`,
  );
  for (const row of rows) await write(signals, JSON.stringify(row) + "\n");
  signals.end();
  await once(signals, "finish");
  await client.query("commit");
  console.log(
    `\nwrote ${total} games and ${rows.length} community signals to ${OUT}/`,
  );
} catch (error) {
  // The message only: a driver error can carry the connection string.
  console.error("export failed:", (error as Error).message.split("\n")[0]);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
