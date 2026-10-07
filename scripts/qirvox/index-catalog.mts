/**
 * npm run qirvox:index [-- --from-snapshot]
 *
 * The indexer: the catalogue as Qirvox documents (.qirvox/documents.ndjson),
 * through the game adapter. From the database CATALOG_DATABASE_URL points
 * at, read in a READ ONLY transaction, or with --from-snapshot from the
 * files `qirvox:export` wrote. Qirvox builds its index from the output
 * (qirvox build, or Engine.fromDocuments in Node), so deleting an index
 * loses nothing: running this again restores it.
 */
import nextEnv from "@next/env";
import { Client } from "pg";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { gameDocument, type CatalogGameRow } from "./game-documents.mts";

const OUT = ".qirvox/documents.ndjson";
const fromSnapshot = process.argv.includes("--from-snapshot");

async function* lines(path: string) {
  for await (const line of createInterface({ input: createReadStream(path) }))
    if (line) yield JSON.parse(line);
}

async function* fromDatabase(): AsyncGenerator<
  [CatalogGameRow[], Map<string, number>]
> {
  nextEnv.loadEnvConfig(process.cwd(), true);
  const client = new Client({
    ...postgresConnection(process.env, "CATALOG_DATABASE_URL"),
    connectionTimeoutMillis: 15_000,
  });
  await client.connect();
  try {
    await client.query("set default_transaction_read_only = on");
    await client.query("begin isolation level repeatable read read only");
    const signals = new Map<string, number>();
    for (const row of (
      await client.query(
        "select game_id::text as id, popularity_score from catalog.community_signals",
      )
    ).rows)
      signals.set(row.id, row.popularity_score);
    let after = 0;
    for (;;) {
      const { rows } = await client.query<CatalogGameRow>(
        `select g.id::text as id,g.name,g.aliases,g.catalog_relevance_tier as tier,
           g.catalog_relevance_score as relevance,g.cover_image_id,
           g.deleted_at is not null as deleted
         from catalog.games g where g.id>$1 order by g.id limit 20000`,
        [after],
      );
      if (!rows.length) break;
      yield [rows, signals];
      after = Number(rows.at(-1)!.id);
    }
    await client.query("commit");
  } catch (error) {
    // The message only: a driver error can carry the connection string.
    throw new Error((error as Error).message.split("\n")[0]);
  } finally {
    await client.end().catch(() => {});
  }
}

async function* fromFiles(): AsyncGenerator<
  [CatalogGameRow[], Map<string, number>]
> {
  const signals = new Map<string, number>();
  for await (const row of lines(".qirvox/community-signals.ndjson"))
    signals.set(row.game_id, row.popularity_score);
  let batch: CatalogGameRow[] = [];
  for await (const row of lines(".qirvox/games.ndjson")) {
    batch.push(row);
    if (batch.length === 20000) {
      yield [batch, signals];
      batch = [];
    }
  }
  if (batch.length) yield [batch, signals];
}

const started = performance.now();
await mkdir(".qirvox", { recursive: true });
const out = createWriteStream(OUT);
let written = 0;
let skipped = 0;
for await (const [rows, signals] of fromSnapshot
  ? fromFiles()
  : fromDatabase()) {
  for (const row of rows) {
    const document = gameDocument(row, signals.get(row.id) ?? 0);
    if (!document) {
      skipped++;
      continue;
    }
    if (!out.write(JSON.stringify(document) + "\n")) await once(out, "drain");
    written++;
  }
}
out.end();
await once(out, "finish");
console.log(
  `${written} documents (${skipped} skipped) to ${OUT} in ${((performance.now() - started) / 1000).toFixed(1)}s`,
);
