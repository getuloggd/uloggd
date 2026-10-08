import assert from "node:assert/strict";
import test from "node:test";
import { classifyReplica } from "../../../../src/server/health/replica-health";

/**
 * Down only when the replica cannot serve; a slower or narrower replica is
 * degraded, which a rolling deploy accepts.
 */
const healthy = {
  database: true,
  catalog: true,
  redis: true,
  search: { engine: "qirvox" as const, index: "ready" },
};

test("everything answering is up", () => {
  assert.equal(classifyReplica(healthy), "up");
  assert.equal(classifyReplica({ ...healthy, redis: null }), "up");
  assert.equal(
    classifyReplica({
      ...healthy,
      search: { engine: "postgres", index: null },
    }),
    "up",
  );
});

test("the product database or the catalogue silent is down", () => {
  assert.equal(classifyReplica({ ...healthy, database: false }), "down");
  assert.equal(classifyReplica({ ...healthy, catalog: false }), "down");
});

test("Redis out or Qirvox not ready is degraded, not down", () => {
  assert.equal(classifyReplica({ ...healthy, redis: false }), "degraded");
  for (const index of ["idle", "starting", "failed", null])
    assert.equal(
      classifyReplica({ ...healthy, search: { engine: "qirvox", index } }),
      "degraded",
    );
});
