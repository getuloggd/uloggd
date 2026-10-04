import "server-only";
import { catalogPool } from "@/server/db/catalog-pool";
/** This receives only server-built IGDB public query keys and responses. */
export async function durableIgdbQuery<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T[]>,
): Promise<T[]> {
  const pool = catalogPool();
  const now = Date.now();
  const { rows } = await pool.query<{ payload: T[] }>(
    "select payload from catalog.query_answers where cache_key=$1 and fetched_at>$2",
    [key, now - ttlMs],
  );
  if (rows.length) return rows[0].payload;
  const value = await load();
  const json = JSON.stringify(value);
  if (Buffer.byteLength(json) <= 4 * 1024 ** 2)
    await pool.query(
      "insert into catalog.query_answers(cache_key,payload,fetched_at) select $1,$2::jsonb,$3 where pg_database_size(current_database())<8589934592 on conflict(cache_key) do update set payload=excluded.payload,fetched_at=excluded.fetched_at",
      [key, json, now],
    );
  return value;
}
