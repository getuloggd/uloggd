import test from "node:test";
import assert from "node:assert/strict";
import {
  runKeysetSync,
  type CheckpointState,
  type CheckpointStore,
} from "@/features/catalog/sync/keyset-sync";

function memoryCheckpoints(initial?: CheckpointState) {
  const states = new Map<string, CheckpointState>();
  if (initial) states.set("t", initial);
  const store: CheckpointStore = {
    load: async (name) => states.get(name) ?? null,
    advance: async (name, cursorId, recordsProcessed) => {
      states.set(name, {
        ...(states.get(name) ?? { status: "running" }),
        cursorId,
        recordsProcessed,
      });
    },
    mark: async (name, status) => {
      states.set(name, {
        ...(states.get(name) ?? { cursorId: 0, recordsProcessed: 0 }),
        status,
      });
    },
  };
  return { store, states };
}

/** A source of ids 1..total, served in id order after a cursor. */
function source(
  total: number,
  fail?: (afterId: number, limit: number) => boolean,
) {
  const calls: [number, number][] = [];
  return {
    calls,
    fetch: async (afterId: number, limit: number) => {
      calls.push([afterId, limit]);
      if (fail?.(afterId, limit)) throw new Error("timeout");
      const rows = [];
      for (let id = afterId + 1; id <= Math.min(total, afterId + limit); id++)
        rows.push({ id });
      return rows;
    },
  };
}

const base = {
  minBatchSize: 5,
  maxBytes: 8 * 1024 ** 3,
  databaseBytes: async () => 1_000_000,
};
const ids = (rows: { id: number }[]) => rows.map((row) => row.id);

test("reads everything once, in order, and completes", async () => {
  const { store, states } = memoryCheckpoints();
  const written: number[] = [];
  const result = await runKeysetSync({
    ...base,
    name: "t",
    checkpoints: store,
    batchSize: 10,
    fetch: source(35).fetch,
    write: async (rows) => void written.push(...ids(rows)),
  });
  assert.equal(result.status, "completed");
  assert.deepEqual(
    written,
    Array.from({ length: 35 }, (_, index) => index + 1),
  );
  assert.equal(states.get("t")!.status, "completed");
  assert.equal(states.get("t")!.cursorId, 35);
});

test("resumes after the last committed batch, never before or past it", async () => {
  const { store } = memoryCheckpoints({
    cursorId: 20,
    recordsProcessed: 20,
    status: "running",
  });
  const feed = source(30);
  const written: number[] = [];
  await runKeysetSync({
    ...base,
    name: "t",
    checkpoints: store,
    batchSize: 10,
    fetch: feed.fetch,
    write: async (rows) => void written.push(...ids(rows)),
  });
  assert.equal(feed.calls[0][0], 20);
  assert.deepEqual(written, [21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
});

test("a failed write does not advance the checkpoint", async () => {
  const { store, states } = memoryCheckpoints();
  let batch = 0;
  await assert.rejects(
    runKeysetSync({
      ...base,
      name: "t",
      checkpoints: store,
      batchSize: 10,
      fetch: source(30).fetch,
      write: async () => {
        if (++batch === 2) throw new Error("db down");
      },
    }),
  );
  assert.equal(states.get("t")!.cursorId, 10, "only the first batch committed");
  assert.equal(states.get("t")!.status, "failed");
});

test("duplicate and unordered rows are written once, sorted", async () => {
  const { store } = memoryCheckpoints();
  const written: number[][] = [];
  let served = false;
  await runKeysetSync({
    ...base,
    name: "t",
    checkpoints: store,
    batchSize: 10,
    fetch: async () => {
      if (served) return [];
      served = true;
      return [{ id: 3 }, { id: 1 }, { id: 3 }, { id: 2 }];
    },
    write: async (rows) => void written.push(ids(rows)),
  });
  assert.deepEqual(written, [[1, 2, 3]]);
});

test("halves the batch on a fetch error and recovers", async () => {
  const { store } = memoryCheckpoints();
  let failures = 0;
  const feed = source(100, (_after, limit) => limit === 40 && failures++ < 1);
  const result = await runKeysetSync({
    ...base,
    name: "t",
    checkpoints: store,
    batchSize: 40,
    minBatchSize: 5,
    fetch: feed.fetch,
    write: async () => {},
  });
  assert.equal(result.status, "completed");
  assert(
    feed.calls.some(([, limit]) => limit === 20),
    "retried with half",
  );
});

test("the storage guard stops before the ceiling, with the checkpoint intact", async () => {
  const { store, states } = memoryCheckpoints();
  const ceiling = 8 * 1024 ** 3;
  let bytes = ceiling - 120 * 1024 ** 2;
  let outcome: string;
  try {
    outcome = (
      await runKeysetSync({
        name: "t",
        checkpoints: store,
        maxBytes: ceiling,
        databaseBytes: async () => bytes,
        remaining: async () => 1_000_000,
        projectAfterRows: 10,
        batchSize: 10,
        fetch: source(1_000_000).fetch,
        write: async () => {
          bytes += 50 * 1024 ** 2;
        },
      })
    ).status;
  } catch (error) {
    outcome = (error as Error).name;
  }
  assert.match(outcome, /storage_guard|StorageGuard/);
  assert(bytes <= ceiling, "never crosses the ceiling");
  assert.equal(states.get("t")!.status, "storage_guard");
});

test("a noisy first batch does not stop the run before the rate is known", async () => {
  const { store, states } = memoryCheckpoints();
  let bytes = 500 * 1024 ** 2;
  let batch = 0;
  const result = await runKeysetSync({
    ...base,
    name: "t",
    checkpoints: store,
    databaseBytes: async () => bytes,
    // A million rows left: projected from the first batch alone, a 16 MiB
    // jump would look like terabytes.
    remaining: async () => 1_000_000,
    projectAfterRows: 50,
    batchSize: 10,
    fetch: source(100).fetch,
    write: async () => {
      bytes += ++batch === 1 ? 16 * 1024 ** 2 : 8 * 1024;
    },
  });
  assert.equal(result.status, "completed");
  assert.equal(states.get("t")!.status, "completed");
});
