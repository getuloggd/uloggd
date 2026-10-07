/**
 * npm run qirvox:bench:load -- postgresql://user@127.0.0.1:5549/qirvox_bench
 *
 * Loads the snapshot written by `qirvox:export` into a local catalogue
 * database (schema from `catalog:migrate`), so today's PostgreSQL search and
 * Qirvox are measured on the same machine and the same rows. Refuses any host
 * that is not this machine, and replaces what the target holds.
 *
 * Payloads are reduced to id, name and slug: search only returns them.
 */
import { Client } from "pg";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

const url = process.argv[2] ?? process.env.QIRVOX_BENCH_DATABASE_URL;
if (!url) throw new Error("pass the local benchmark database URL");
const host = new URL(url).hostname;
if (!["127.0.0.1", "localhost", "::1"].includes(host))
  throw new Error("the benchmark database must be on this machine");

const client = new Client({ connectionString: url });
await client.connect();

async function* lines(path: string) {
  for await (const line of createInterface({ input: createReadStream(path) }))
    if (line) yield JSON.parse(line);
}

async function batches<T>(
  source: AsyncIterable<T>,
  size: number,
  run: (rows: T[]) => Promise<void>,
) {
  let batch: T[] = [];
  for await (const row of source) {
    batch.push(row);
    if (batch.length === size) {
      await run(batch);
      batch = [];
    }
  }
  if (batch.length) await run(batch);
}

await client.query("begin");
await client.query("truncate catalog.community_signals, catalog.games");
let games = 0;
await batches(lines(".qirvox/games.ndjson"), 2000, async (rows) => {
  await client.query(
    `insert into catalog.games (id,name,slug,aliases,aliases_folded,category,status,
       first_release_date,cover_image_id,catalog_relevance_tier,catalog_relevance_score,
       deleted_at,parent_game_id,version_parent_id,search_text,payload)
     select r.id::bigint,r.name,r.slug,r.aliases,r.aliases_folded,r.category,r.status,
       r.first_release_date::bigint,r.cover_image_id,r.tier,r.relevance,
       case when r.deleted then now() end,r.parent_game_id::bigint,r.version_parent_id::bigint,
       r.search_text,jsonb_build_object('id',r.id::bigint,'name',r.name,'slug',r.slug)
     from jsonb_to_recordset($1::jsonb) as r(id text,name text,slug text,aliases text[],
       aliases_folded text[],category integer,status integer,first_release_date text,
       cover_image_id text,tier smallint,relevance real,deleted boolean,
       parent_game_id text,version_parent_id text,search_text text)`,
    [JSON.stringify(rows)],
  );
  games += rows.length;
  process.stdout.write(`\rgames ${games}`);
});
let signals = 0;
await batches(lines(".qirvox/community-signals.ndjson"), 2000, async (rows) => {
  await client.query(
    `insert into catalog.community_signals (game_id,rating_count,weighted_rating,review_count,
       library_count,wishlist_count,popularity_score,trending_score)
     select r.game_id::bigint,r.rating_count,r.weighted_rating,r.review_count,r.library_count,
       r.wishlist_count,r.popularity_score,r.trending_score
     from jsonb_to_recordset($1::jsonb) as r(game_id text,rating_count integer,
       weighted_rating integer,review_count integer,library_count integer,
       wishlist_count integer,popularity_score integer,trending_score integer)`,
    [JSON.stringify(rows)],
  );
  signals += rows.length;
});
await client.query("commit");
await client.query("analyze catalog.games");
await client.query("analyze catalog.community_signals");
console.log(`\nloaded ${games} games and ${signals} community signals`);
await client.end();
