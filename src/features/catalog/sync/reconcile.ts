import type { Pool } from "pg";

/**
 * Reconciliation: what changed upstream since the last pass, by `updated_at`.
 *
 * Webhooks bring changes fast; this brings them for certain. Each endpoint
 * walks the window [high_water - overlap, now] in id order, `limit n` at a
 * time. The overlap re-reads the last hour of the previous window, so a row
 * written upstream while the previous pass was reading is not missed; the
 * repository makes re-reading it a no-op. The cursor is saved after each
 * committed batch; the window's upper edge is saved only once the whole
 * window is done, so an interrupted pass resumes inside the same window.
 */
export type ReconcileSource = (
  lower: number,
  upper: number,
  afterId: number,
  limit: number,
) => Promise<{ id: number }[]>;

export type ReconcileOptions = {
  db: Pool;
  name: string;
  fetch: ReconcileSource;
  write: (rows: { id: number }[]) => Promise<unknown>;
  /** Called with the rows of each committed batch (cache invalidation). */
  afterWrite?: (rows: { id: number }[]) => Promise<void>;
  overlapSeconds?: number;
  /** First run without a checkpoint looks back this far. */
  initialLookbackSeconds?: number;
  limit?: number;
  now?: () => number;
};

export async function reconcile(options: ReconcileOptions) {
  const now = Math.floor((options.now ?? Date.now)() / 1000);
  const overlap = options.overlapSeconds ?? 3600;
  const limit = options.limit ?? 500;
  const { rows } = await options.db.query<{
    cursor: string;
    high_water: string;
    cursor_id: string;
    completed_at: Date | null;
    status: string;
  }>(
    "select cursor,high_water,cursor_id,completed_at,status from catalog.sync_checkpoints where name=$1",
    [options.name],
  );
  const saved = rows[0];
  // An unfinished window resumes as it was; a finished one opens the next.
  const resuming = saved && saved.status === "running" && !saved.completed_at;
  const lower = resuming
    ? Number(saved.cursor)
    : Math.max(
        0,
        (saved
          ? Number(saved.high_water)
          : now - (options.initialLookbackSeconds ?? 86400)) - overlap,
      );
  const upper = resuming ? Number(saved.high_water) : now;
  let cursor = resuming ? Number(saved.cursor_id) : 0;
  await options.db.query(
    `insert into catalog.sync_checkpoints(name,cursor,high_water,cursor_id,status,started_at,completed_at,updated_at)
     values($1,$2,$3,$4,'running',now(),null,now())
     on conflict(name) do update set cursor=$2,high_water=$3,cursor_id=$4,status='running',
       started_at=case when catalog.sync_checkpoints.status='running' then catalog.sync_checkpoints.started_at else now() end,
       completed_at=null,updated_at=now()`,
    [options.name, lower, upper, cursor],
  );
  let processed = 0;
  for (;;) {
    const batch = (await options.fetch(lower, upper, cursor, limit))
      .filter((row) => Number.isSafeInteger(row.id) && row.id > cursor)
      .sort((a, b) => a.id - b.id);
    if (!batch.length) break;
    await options.write(batch);
    await options.afterWrite?.(batch);
    cursor = batch.at(-1)!.id;
    processed += batch.length;
    await options.db.query(
      "update catalog.sync_checkpoints set cursor_id=$2,records_processed=records_processed+$3,updated_at=now() where name=$1",
      [options.name, cursor, batch.length],
    );
    if (batch.length < limit) break;
  }
  await options.db.query(
    "update catalog.sync_checkpoints set status='completed',completed_at=now(),cursor_id=0,updated_at=now() where name=$1",
    [options.name],
  );
  return { lower, upper, processed };
}
