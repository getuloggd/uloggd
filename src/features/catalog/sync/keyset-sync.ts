/**
 * One IGDB endpoint, copied in id order, resumable at any point.
 *
 * `where id > cursor; sort id asc; limit n`, never an offset: an offset deep
 * into 377 thousand games is both slow upstream and wrong when rows are added
 * during the run. Each batch is fetched, validated, written in one bulk
 * statement and committed, and only then does the checkpoint move, so a crash
 * at any point resumes at the first batch that was not committed. Running it
 * again over the same rows writes nothing new, because the repository only
 * replaces a row with one at least as recent.
 *
 * Kept free of `server-only` and of any client so it can be exercised with
 * fakes: resume, idempotency, the storage guard and the adaptive batch are
 * all tested against this function.
 */
export type CheckpointState = {
  cursorId: number;
  recordsProcessed: number;
  status: string;
};

export interface CheckpointStore {
  load(name: string): Promise<CheckpointState | null>;
  /** Called only after the batch it describes has been committed. */
  advance(
    name: string,
    cursorId: number,
    recordsProcessed: number,
  ): Promise<void>;
  mark(
    name: string,
    status: "running" | "completed" | "storage_guard" | "failed" | "paused",
    detail?: Record<string, unknown>,
  ): Promise<void>;
}

export type SyncSnapshot = {
  name: string;
  recordsProcessed: number;
  databaseBytes: number;
  elapsedMs: number;
  recordsPerSecond: number;
  batchSize: number;
};

export type KeysetSyncOptions<T extends { id: number }> = {
  name: string;
  fetch: (afterId: number, limit: number) => Promise<T[]>;
  write: (rows: T[]) => Promise<unknown>;
  checkpoints: CheckpointStore;
  /** Current database size, read before every batch. */
  databaseBytes: () => Promise<number>;
  /** The operational ceiling (8 GiB on a 10 GiB database). */
  maxBytes: number;
  /**
   * How many rows are left, when known (the source count minus what is
   * stored). With it the guard stops before a batch that would cross the
   * ceiling at the observed growth rate, not after.
   */
  remaining?: () => Promise<number | null>;
  /**
   * Rows written before the growth rate is trusted for the projection. A
   * database grows in whole pages and other writers share it, so the first
   * batches say little; until then only the hard ceiling (with one batch of
   * headroom) applies. Default 5000.
   */
  projectAfterRows?: number;
  /**
   * Stop after this many rows in this run, leaving the cursor where it is
   * so the next run resumes (for measuring one batch size at a time).
   */
  stopAfterRows?: number;
  batchSize?: number;
  minBatchSize?: number;
  /** Rows at which a snapshot is reported; the final one always is. */
  snapshotEvery?: number[];
  onSnapshot?: (snapshot: SyncSnapshot) => void | Promise<void>;
  /** Restart from the beginning instead of the stored cursor. */
  restart?: boolean;
  /**
   * The cursor a fresh run starts after. 0 for almost everything; -1 for
   * endpoints whose ids start at 0 (game_types: 0 is "Main Game").
   */
  startAfter?: number;
  now?: () => number;
};

export type KeysetSyncResult = {
  status: "completed" | "storage_guard" | "paused";
  recordsProcessed: number;
  batches: number;
  cursorId: number;
  batchSizes: number[];
  fetchMs: number[];
  writeMs: number[];
};

export class StorageGuardError extends Error {
  constructor(
    readonly databaseBytes: number,
    readonly projectedBytes: number,
  ) {
    super("Catalog storage safety reserve would be crossed");
  }
}

export async function runKeysetSync<T extends { id: number }>(
  options: KeysetSyncOptions<T>,
): Promise<KeysetSyncResult> {
  const now = options.now ?? Date.now;
  const minBatch = options.minBatchSize ?? 25;
  let batch = Math.max(minBatch, options.batchSize ?? 500);
  const ceiling = options.batchSize ?? 500;
  const state = options.restart
    ? null
    : await options.checkpoints.load(options.name);
  // A finished run starts over (an idempotent re-run); an interrupted one
  // resumes after its last committed batch.
  const fresh = !state || state.status === "completed";
  const origin = options.startAfter ?? 0;
  let cursor = fresh ? origin : state.cursorId;
  let processed = fresh ? 0 : state.recordsProcessed;
  const startProcessed = processed;
  const thresholds = [...(options.snapshotEvery ?? [])].sort((a, b) => a - b);
  const started = now();
  // Growth is measured from the end of the first committed batch: that one
  // pays for new pages and indexes in whole blocks and says nothing about
  // the rate.
  let baselineBytes: number | null = null;
  let baselineRows = 0;
  const result: KeysetSyncResult = {
    status: "completed",
    recordsProcessed: processed,
    batches: 0,
    cursorId: cursor,
    batchSizes: [],
    fetchMs: [],
    writeMs: [],
  };
  const snapshot = async (bytes: number) =>
    options.onSnapshot?.({
      name: options.name,
      recordsProcessed: processed,
      databaseBytes: bytes,
      elapsedMs: now() - started,
      recordsPerSecond:
        ((processed - startProcessed) * 1000) / Math.max(1, now() - started),
      batchSize: batch,
    });
  await options.checkpoints.mark(options.name, "running");
  let written = 0;
  for (;;) {
    const bytes = await options.databaseBytes();
    // Projected growth: what each committed row has cost so far, times what
    // is left, plus one batch of headroom. Before any row, only the hard
    // ceiling applies.
    const measured = baselineBytes === null ? 0 : written - baselineRows;
    const sampled = measured >= (options.projectAfterRows ?? 5000);
    const perRow = sampled
      ? Math.max(0, bytes - (baselineBytes ?? bytes)) / measured
      : 0;
    const left = (await options.remaining?.()) ?? null;
    const projected =
      bytes + perRow * (left === null ? batch : Math.max(left, batch));
    if (bytes >= options.maxBytes || projected >= options.maxBytes) {
      await options.checkpoints.mark(options.name, "storage_guard", {
        databaseBytes: bytes,
        projectedBytes: Math.round(projected),
        cursorId: cursor,
      });
      result.status = "storage_guard";
      await snapshot(bytes);
      return result;
    }
    let rows: T[];
    const fetchStarted = now();
    try {
      rows = await options.fetch(cursor, batch);
    } catch (error) {
      // A batch too large to answer (timeout, oversized response) is retried
      // smaller; anything else at the smallest size is a real failure.
      if (batch > minBatch) {
        batch = Math.max(minBatch, Math.floor(batch / 2));
        continue;
      }
      await options.checkpoints.mark(options.name, "failed", {
        cursorId: cursor,
        error: error instanceof Error ? error.message : "fetch failed",
      });
      throw error;
    }
    result.fetchMs.push(now() - fetchStarted);
    const unique = [
      ...new Map(
        rows
          .filter((row) => Number.isSafeInteger(row.id) && row.id > cursor)
          .map((row) => [row.id, row]),
      ).values(),
    ].sort((a, b) => a.id - b.id);
    if (!unique.length) break;
    const writeStarted = now();
    try {
      await options.write(unique);
    } catch (error) {
      // The cursor stays at the last committed batch; a rerun resumes there.
      await options.checkpoints.mark(options.name, "failed", {
        cursorId: cursor,
        error:
          error instanceof Error ? error.message.slice(0, 200) : "write failed",
      });
      throw error;
    }
    result.writeMs.push(now() - writeStarted);
    const before = processed;
    cursor = unique.at(-1)!.id;
    processed += unique.length;
    written += unique.length;
    if (baselineBytes === null) {
      baselineBytes = await options.databaseBytes();
      baselineRows = written;
    }
    await options.checkpoints.advance(options.name, cursor, processed);
    result.batches++;
    result.batchSizes.push(batch);
    result.cursorId = cursor;
    result.recordsProcessed = processed;
    if (thresholds.some((at) => before < at && processed >= at))
      await snapshot(await options.databaseBytes());
    // A short page is the end of the endpoint only if it was not truncated
    // by the batch size; the next request confirms with an empty answer.
    if (batch < ceiling) batch = Math.min(ceiling, batch * 2);
    if (
      options.stopAfterRows &&
      processed - startProcessed >= options.stopAfterRows
    ) {
      await options.checkpoints.mark(options.name, "paused", {
        cursorId: cursor,
        recordsProcessed: processed,
      });
      result.status = "paused";
      return result;
    }
  }
  await options.checkpoints.mark(options.name, "completed", {
    cursorId: cursor,
    recordsProcessed: processed,
  });
  await snapshot(await options.databaseBytes());
  return result;
}
