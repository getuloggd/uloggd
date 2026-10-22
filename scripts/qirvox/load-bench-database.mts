/**
 * npm run qirvox:bench:load -- postgresql://user@127.0.0.1:5549/qirvox_bench
 *
 * Loads the snapshot written by `qirvox:export` into a local catalogue
 * database (schema from `catalog:migrate`), so today's PostgreSQL search and
 * Qirvox are measured on the same machine and the same rows. Refuses any host
 * that is not this machine, and replaces what the target holds.
 *
 * From a --full export, the filter columns and real payloads too (what a
 * filtered page and hydration read); otherwise payloads are reduced to id,
 * name and slug.
 */
import { Client } from "pg";
import { loopbackPostgres } from "../../src/server/db/postgres-tls.js";
import { readNdjson } from "./ndjson.mts";

const url = process.argv[2] ?? process.env.QIRVOX_BENCH_DATABASE_URL;
if (!url) throw new Error("pass the local benchmark database URL");
// Every host pg could take from the URL, a `host` parameter included.
if (!loopbackPostgres(new URL(url)))
  throw new Error("the benchmark database must be on this machine");

const client = new Client({ connectionString: url });
await client.connect();

const lines = readNdjson;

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
await batches(lines(".qirvox/games.ndjson"), 500, async (rows) => {
  await client.query(
    `insert into catalog.games (id,name,slug,aliases,aliases_folded,category,status,
       first_release_date,cover_image_id,catalog_relevance_tier,catalog_relevance_score,
       deleted_at,parent_game_id,version_parent_id,search_text,payload,
       genre_ids,platform_ids,theme_ids,mode_ids,perspective_ids,company_ids,
       engine_ids,collection_ids,franchise_ids,detail_complete)
     select r.id::bigint,r.name,r.slug,r.aliases,r.aliases_folded,r.category,r.status,
       r.first_release_date::bigint,r.cover_image_id,r.tier,r.relevance,
       case when r.deleted then now() end,r.parent_game_id::bigint,r.version_parent_id::bigint,
       r.search_text,
       coalesce(r.payload,jsonb_build_object('id',r.id::bigint,'name',r.name,'slug',r.slug)),
       coalesce(r.genre_ids,'{}'),coalesce(r.platform_ids,'{}'),coalesce(r.theme_ids,'{}'),
       coalesce(r.mode_ids,'{}'),coalesce(r.perspective_ids,'{}'),coalesce(r.company_ids,'{}'),
       coalesce(r.engine_ids,'{}'),coalesce(r.collection_ids,'{}'),coalesce(r.franchise_ids,'{}'),
       coalesce(r.detail_complete,false)
     from jsonb_to_recordset($1::jsonb) as r(id text,name text,slug text,aliases text[],
       aliases_folded text[],category integer,status integer,first_release_date text,
       cover_image_id text,tier smallint,relevance real,deleted boolean,
       parent_game_id text,version_parent_id text,search_text text,payload jsonb,
       genre_ids integer[],platform_ids integer[],theme_ids integer[],mode_ids integer[],
       perspective_ids integer[],company_ids integer[],engine_ids integer[],
       collection_ids integer[],franchise_ids integer[],detail_complete boolean)`,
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
