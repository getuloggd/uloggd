import type { Pool } from "pg";
import {
  FILTER_COLUMNS_RECORD,
  FILTER_COLUMNS_SOURCE_SQL,
  filterColumnsOf,
  type FilterColumnSource,
} from "@/integrations/catalog-postgres/filter-columns";

/**
 * Fills the filter columns of catalogue 0008 (Steam id, languages, age
 * ratings) on the games written before it, from their stored documents.
 *
 * - No IGDB request: everything comes from `catalog.games.payload`, and only
 *   the parts the columns read leave the database.
 * - `updated_at` is not touched, so Qirvox's change feed (which indexes
 *   names, not these columns) does not re-read the catalogue.
 * - A row changes only when its columns differ, and only if nobody wrote it
 *   since this pass read it (its `updated_at` is unchanged): a game the
 *   worker rewrote meanwhile already carries columns from its new document.
 * - Resumable: the checkpoint `backfill:filter-columns` keeps the last id
 *   done, and a stopped run carries on from there. Run again after it
 *   completed, it walks the catalogue again and changes nothing that is
 *   right.
 *
 * Every write creates a new row version, so the pass leaves about one dead
 * tuple per changed game until vacuum; it ends with VACUUM (ANALYZE) when the
 * role may run it, else ANALYZE.
 */
export const FILTER_COLUMNS_CHECKPOINT = "backfill:filter-columns";

export type BackfillProgress = {
  cursor: number;
  read: number;
  changed: number;
  skippedConcurrent: number;
};

export async function backfillFilterColumns(
  db: Pool,
  {
    batchSize = 2000,
    pauseMs = 50,
    restart = false,
    onBatch,
  }: {
    batchSize?: number;
    pauseMs?: number;
    /** Start from the first game even if a previous pass got further. */
    restart?: boolean;
    onBatch?: (progress: BackfillProgress) => void;
  } = {},
) {
  const {
    rows: [checkpoint],
  } = await db.query<{ status: string; cursor_id: string }>(
    "select status, cursor_id from catalog.sync_checkpoints where name=$1",
    [FILTER_COLUMNS_CHECKPOINT],
  );
  const resume =
    !restart && checkpoint && checkpoint.status !== "completed"
      ? Number(checkpoint.cursor_id)
      : 0;
  const progress: BackfillProgress = {
    cursor: resume,
    read: 0,
    changed: 0,
    skippedConcurrent: 0,
  };
  await db.query(
    `insert into catalog.sync_checkpoints(name,status,cursor_id,started_at,records_processed,detail,updated_at)
     values($1,'running',$2,now(),0,'{}',now())
     on conflict(name) do update set status='running',cursor_id=$2,started_at=now(),
       records_processed=case when $2=0 then 0 else catalog.sync_checkpoints.records_processed end,
       updated_at=now()`,
    [FILTER_COLUMNS_CHECKPOINT, resume],
  );
  for (;;) {
    const { rows } = await db.query<{
      id: string;
      updated_at: string;
      source: FilterColumnSource;
    }>(
      `select g.id, to_json(g.updated_at)#>>'{}' as updated_at, ${FILTER_COLUMNS_SOURCE_SQL} as source
       from catalog.games g where g.id > $1 order by g.id limit $2`,
      [progress.cursor, batchSize],
    );
    if (!rows.length) break;
    const derived = rows.map((row) => ({
      id: Number(row.id),
      updated_at: row.updated_at,
      ...filterColumnsOf(row.source),
    }));
    const { rows: written } = await db.query<{ id: string }>(
      `update catalog.games g set steam_app_id=f.steam_app_id,interface_locales=f.interface_locales,
         audio_locales=f.audio_locales,subtitle_locales=f.subtitle_locales,age_ratings=f.age_ratings
       from jsonb_to_recordset($1::jsonb) as f(${FILTER_COLUMNS_RECORD}, updated_at timestamptz)
       where g.id=f.id and g.updated_at=f.updated_at
         and (g.steam_app_id,g.interface_locales,g.audio_locales,g.subtitle_locales,g.age_ratings)
           is distinct from (f.steam_app_id,f.interface_locales,f.audio_locales,f.subtitle_locales,f.age_ratings)
       returning g.id`,
      [JSON.stringify(derived)],
    );
    // Rows that changed under this pass, counted for the report: the next
    // write of each already derived them.
    const { rows: moved } = await db.query<{ count: number }>(
      `select count(*)::int as count
       from jsonb_to_recordset($1::jsonb) as f(id bigint, updated_at timestamptz)
       join catalog.games g on g.id=f.id
       where g.updated_at<>f.updated_at`,
      [
        JSON.stringify(
          derived.map(({ id, updated_at }) => ({ id, updated_at })),
        ),
      ],
    );
    progress.read += rows.length;
    progress.changed += written.length;
    progress.skippedConcurrent += moved[0].count;
    progress.cursor = Number(rows.at(-1)!.id);
    await db.query(
      `update catalog.sync_checkpoints set cursor_id=$2,records_processed=records_processed+$3,
         detail=$4::jsonb,updated_at=now() where name=$1`,
      [
        FILTER_COLUMNS_CHECKPOINT,
        progress.cursor,
        rows.length,
        JSON.stringify(progress),
      ],
    );
    onBatch?.(progress);
    if (pauseMs) await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
  await db.query(
    `update catalog.sync_checkpoints set status='completed',completed_at=now(),detail=$2::jsonb,updated_at=now()
     where name=$1`,
    [FILTER_COLUMNS_CHECKPOINT, JSON.stringify(progress)],
  );
  await db
    .query("vacuum (analyze) catalog.games")
    .catch(() => db.query("analyze catalog.games"));
  return progress;
}
