import assert from "node:assert/strict";
import test from "node:test";
import { classifyReplica } from "../../../../src/server/health/replica-health";

/**
 * Down only when the replica cannot serve; a slower or narrower replica is
 * degraded, which a rolling deploy accepts.
 */
const healthy = {
  database: true,
  databaseSchema: true,
  catalog: true,
  catalogSchema: true,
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

test("a catalogue without a table this build writes is down, whatever else answers", () => {
  // The build went out before its catalogue migration: its games writes fail
  // even though reads, Redis and search are fine, so the rolling deploy must
  // not count this replica as healthy and move on.
  assert.equal(classifyReplica({ ...healthy, catalogSchema: false }), "down");
  assert.equal(
    classifyReplica({
      ...healthy,
      catalogSchema: false,
      search: { engine: "postgres", index: null },
      redis: null,
    }),
    "down",
  );
});

test("a product database without a migration this build needs is down, whatever else answers", () => {
  // The build went out before `db:apply`: the routes and the worker steps
  // that call the missing functions fail even though sign-in, the
  // catalogue, Redis and search are fine, so the rolling deploy must not
  // count this replica as healthy and move on.
  assert.equal(classifyReplica({ ...healthy, databaseSchema: false }), "down");
  assert.equal(
    classifyReplica({
      ...healthy,
      databaseSchema: false,
      search: { engine: "postgres", index: null },
      redis: null,
    }),
    "down",
  );
  // Both databases behind: still down, once.
  assert.equal(
    classifyReplica({
      ...healthy,
      databaseSchema: false,
      catalogSchema: false,
    }),
    "down",
  );
});

test("Redis out or Qirvox not ready is degraded, not down", () => {
  assert.equal(classifyReplica({ ...healthy, redis: false }), "degraded");
  for (const index of ["idle", "starting", "failed", null])
    assert.equal(
      classifyReplica({ ...healthy, search: { engine: "qirvox", index } }),
      "degraded",
    );
});

test("clips refused (the uloggd-media module did not load or decode) is degraded, not down", () => {
  // Everything but clip uploads works there; the deploy's first replica
  // waits for clips to be ready before the others are touched.
  assert.equal(classifyReplica({ ...healthy, clips: true }), "up");
  assert.equal(classifyReplica({ ...healthy, clips: false }), "degraded");
  assert.equal(
    classifyReplica({ ...healthy, clips: false, databaseSchema: false }),
    "down",
  );
  // A replica on a build before clips reports no such check.
  assert.equal(classifyReplica(healthy), "up");
});
