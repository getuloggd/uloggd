import type { Client, Pool } from "pg";

/**
 * uloggd's community signals, rebuilt where they live and copied to where
 * they are ranked.
 *
 * The main database is canonical: `private.rebuild_game_community_stats()`
 * computes ratings, counts, popularity and trending from what people did
 * here (db/migrations/0110_game_community_stats.sql). The catalog database
 * holds a read copy of the few columns search and discovery sort by, in
 * `catalog.community_signals`, so a ranking query never crosses databases.
 * Rows for games nobody touches any more are removed from the copy.
 */
export async function rebuildCommunitySignals(
  main: Client | Pool,
  catalog: Pool,
) {
  const started = Date.now();
  const {
    rows: [{ written }],
  } = await main.query<{ written: number }>(
    "select private.rebuild_game_community_stats() as written",
  );
  // The median times to finish, from the same libraries (0151).
  const {
    rows: [{ timed }],
  } = await main.query<{ timed: number }>(
    "select private.rebuild_game_completion_times() as timed",
  );
  const { rows } = await main.query<{
    igdb_id: number;
    rating_count: number;
    weighted_rating: number | null;
    review_count: number;
    library_count: number;
    wishlist_count: number;
    popularity_score: number;
    trending_score: number;
  }>(
    `select igdb_id,rating_count,weighted_rating,review_count,library_count,wishlist_count,
       popularity_score,trending_score from public.game_community_stats`,
  );
  const client = await catalog.connect();
  try {
    await client.query("begin");
    for (let index = 0; index < rows.length; index += 5000) {
      await client.query(
        `insert into catalog.community_signals(game_id,rating_count,weighted_rating,review_count,library_count,
           wishlist_count,popularity_score,trending_score,computed_at)
         select igdb_id,rating_count,weighted_rating,review_count,library_count,wishlist_count,
           popularity_score,trending_score,now()
         from jsonb_to_recordset($1::jsonb) as s(igdb_id bigint,rating_count integer,weighted_rating integer,
           review_count integer,library_count integer,wishlist_count integer,popularity_score integer,trending_score integer)
         on conflict(game_id) do update set rating_count=excluded.rating_count,weighted_rating=excluded.weighted_rating,
           review_count=excluded.review_count,library_count=excluded.library_count,wishlist_count=excluded.wishlist_count,
           popularity_score=excluded.popularity_score,trending_score=excluded.trending_score,computed_at=excluded.computed_at`,
        [JSON.stringify(rows.slice(index, index + 5000))],
      );
    }
    const removed = await client.query(
      "delete from catalog.community_signals where not (game_id = any($1::bigint[]))",
      [rows.map((row) => row.igdb_id)],
    );
    await client.query("commit");
    return {
      rebuilt: Number(written),
      timed: Number(timed),
      projected: rows.length,
      removed: removed.rowCount ?? 0,
      durationMs: Date.now() - started,
    };
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
