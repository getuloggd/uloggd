import type { Pool } from "pg";
import { WEBSITE_TRACKING_POLICY } from "@/integrations/catalog-postgres/catalog-repository";
import {
  IGDB_OFFICIAL_WEBSITE_TYPE,
  isOfficialWebsiteTypeName,
} from "@/integrations/igdb/catalog-websites";
import { FILTER_COLUMNS_CHECKPOINT } from "./filter-columns-backfill";

/**
 * Everything ops needs to know about the catalogue in one read: what is
 * stored, how big it is and how far from the 8 GiB ceiling, how the relevance
 * tiers fall, where each job stands, the webhook inbox, the embed registry
 * and the website history. Counts and timestamps only: no row, no credential.
 */
export const CATALOG_STORAGE_CEILING = 8 * 1024 ** 3;

/**
 * The website history (catalog 0007): how many links it holds, how many are
 * official or removed now, how many games have typed links out of those
 * stored, how many were written under field policy 4, and whether
 * `website_types` id 1 still names the official site. The re-walk is done
 * when `games_tracked` reaches `games_total`. Null before 0007, so the status
 * still answers while the migration waits.
 */
async function websiteStatus(db: Pool) {
  const {
    rows: [table],
  } = await db.query<{ present: boolean }>(
    "select to_regclass('catalog.game_websites') is not null as present",
  );
  if (!table.present) return null;
  const [links, games, typed, type] = await Promise.all([
    db.query<{
      website_rows: number;
      official_rows: number;
      removed_rows: number;
      bytes: string;
    }>(`select count(*)::int as website_rows,
        count(*) filter (where type = ${IGDB_OFFICIAL_WEBSITE_TYPE} and removed_at is null)::int as official_rows,
        count(*) filter (where removed_at is not null)::int as removed_rows,
        pg_total_relation_size('catalog.game_websites')::bigint as bytes
        from catalog.game_websites`),
    db.query<{ games_total: number; games_tracked: number }>(
      `select count(*)::int as games_total,
        count(*) filter (where field_policy_version >= $1 and detail_complete)::int as games_tracked
        from catalog.games where deleted_at is null`,
      [WEBSITE_TRACKING_POLICY],
    ),
    // Its own statement, so the games count above and this one each get the
    // whole statement timeout; counted from the typed links rather than by
    // probing them once per game.
    db.query<{ games_with_types: number }>(
      `select count(distinct w.game_id)::int as games_with_types
        from catalog.game_websites w join catalog.games g on g.id = w.game_id
        where g.deleted_at is null and w.type is not null and w.removed_at is null`,
    ),
    db.query<{ name: string | null }>(
      "select (select name from catalog.entities where kind = 'website_types' and id = $1) as name",
      [IGDB_OFFICIAL_WEBSITE_TYPE],
    ),
  ]);
  const [link] = links.rows;
  const [counted] = games.rows;
  return {
    website_rows: link.website_rows,
    official_rows: link.official_rows,
    removed_rows: link.removed_rows,
    bytes: Number(link.bytes),
    games_total: counted.games_total,
    games_tracked: counted.games_tracked,
    games_with_types: typed.rows[0].games_with_types,
    type_table_verified: isOfficialWebsiteTypeName(type.rows[0]?.name),
  };
}

/**
 * The website history is counted over every link (about a million once the
 * re-walk is done), on the site under its catalogue pool's 3 s statement
 * timeout. When that fails it says so on its own, so ops keeps the sizes,
 * jobs and inbox the status existed for; the route would otherwise answer
 * 503 for all of it.
 */
const websiteStatusOrUnavailable = (db: Pool) =>
  websiteStatus(db).catch((error: unknown) => {
    console.warn(
      `[catalog] website status unavailable: ${error instanceof Error ? error.message : String(error)}`,
    );
    return { error: "unavailable" as const };
  });

/**
 * The filter columns (catalog 0008): where the backfill stands, and how many
 * games carry a Steam id (read off its partial index). Null before 0008.
 */
async function filterColumnStatus(db: Pool) {
  const {
    rows: [column],
  } = await db.query<{ present: boolean }>(
    "select to_regclass('catalog.games_steam_app_id') is not null as present",
  );
  if (!column.present) return null;
  const [backfill, steam] = await Promise.all([
    db.query(
      `select status, cursor_id, records_processed, started_at, completed_at, detail
       from catalog.sync_checkpoints where name = $1`,
      [FILTER_COLUMNS_CHECKPOINT],
    ),
    db.query<{ games_with_steam_id: number }>(
      "select count(*)::int as games_with_steam_id from catalog.games where steam_app_id is not null",
    ),
  ]);
  return {
    backfill: backfill.rows[0] ?? null,
    games_with_steam_id: steam.rows[0].games_with_steam_id,
  };
}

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
    discovery,
    websites,
    filterColumns,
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
    // The embed discovery's last answer, refused or not, and why.
    db.query(
      "select status, completed_at, detail from catalog.sync_checkpoints where name = 'job:embeds-discover'",
    ),
    websiteStatusOrUnavailable(db),
    filterColumnStatus(db).catch(() => ({ error: "unavailable" as const })),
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
    embeds_discovery: discovery.rows[0] ?? null,
    websites,
    filter_columns: filterColumns,
  };
}
