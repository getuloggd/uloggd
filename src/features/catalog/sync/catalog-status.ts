import type { Pool } from "pg";

/**
 * Everything ops needs to know about the catalogue in one read: what is
 * stored, how big it is and how far from the 8 GiB ceiling, how the relevance
 * tiers fall, where each job stands, the webhook inbox and the embed
 * registry. Counts and timestamps only: no row, no credential.
 */
export const CATALOG_STORAGE_CEILING = 8 * 1024 ** 3;

export async function catalogStatus(db: Pool) {
  const [
    sizes,
    tiers,
    entities,
    objects,
    checkpoints,
    inbox,
    community,
    embeds,
  ] = await Promise.all([
    db.query(`select pg_database_size(current_database())::bigint as database_bytes,
        sum(pg_relation_size(c.oid)) filter (where c.relkind='r')::bigint as table_bytes,
        sum(pg_indexes_size(c.oid)) filter (where c.relkind='r')::bigint as index_bytes,
        sum(coalesce(pg_total_relation_size(nullif(c.reltoastrelid,0)),0)) filter (where c.relkind='r')::bigint as toast_bytes,
        (select count(*) from catalog.games)::int as games,
        (select count(*) from catalog.games where deleted_at is not null)::int as games_tombstoned,
        (select count(*) from catalog.companies)::int as companies,
        (select count(*) from catalog.companies where deleted_at is not null)::int as companies_tombstoned,
        (select count(*) from catalog.external_game_durations)::int as durations
        from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='catalog'`),
    db.query(`select catalog_relevance_tier as tier, count(*)::int as games
        from catalog.games where deleted_at is null group by 1 order by 1`),
    db.query(
      "select kind, count(*)::int as count from catalog.entities group by 1 order by 1",
    ),
    db.query(
      "select kind, count(*)::int as count from catalog.objects group by 1 order by 1",
    ),
    db.query(`select name, status, cursor_id, records_processed, started_at, completed_at, updated_at
        from catalog.sync_checkpoints order by name`),
    db.query(`select count(*) filter (where processed_at is null)::int as pending,
        min(received_at) filter (where processed_at is null) as oldest_pending,
        count(*) filter (where processed_at is null and last_error is not null)::int as failing,
        count(*) filter (where processed_at is null and attempts >= 8)::int as given_up,
        count(*) filter (where processed_at > now() - interval '1 day')::int as processed_24h
        from catalog.webhook_inbox`),
    db.query(`select count(*)::int as games, max(computed_at) as computed_at,
        count(*) filter (where popularity_score > 0)::int as with_popularity,
        count(*) filter (where trending_score > 0)::int as trending
        from catalog.community_signals`),
    db.query(
      "select status, count(*)::int as count from catalog.game_embeds group by 1 order by 1",
    ),
  ]);
  const size = Object.fromEntries(
    Object.entries(sizes.rows[0]).map(([key, value]) => [key, Number(value)]),
  );
  const names = ["noise", "obscure", "normal", "established"];
  return {
    ...size,
    remaining_bytes_until_ceiling:
      CATALOG_STORAGE_CEILING - size.database_bytes,
    relevance_tiers: Object.fromEntries(
      tiers.rows.map((row) => [names[row.tier] ?? String(row.tier), row.games]),
    ),
    entities_by_kind: Object.fromEntries(
      entities.rows.map((row) => [row.kind, row.count]),
    ),
    objects_by_kind: Object.fromEntries(
      objects.rows.map((row) => [row.kind, row.count]),
    ),
    jobs: checkpoints.rows,
    webhook_inbox: inbox.rows[0],
    community_signals: community.rows[0],
    embeds: Object.fromEntries(
      embeds.rows.map((row) => [row.status, row.count]),
    ),
  };
}
