import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * Arcade's Redis cache: hits, invalidation, TTLs, and above all the
 * fallback. Redis is only a cache, so with Redis down, broken or absent every
 * answer must still come from `load()` (the database), and nothing may throw.
 * The cache runs for real in a child process (see the probe).
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/arcade-cache-probe.mts",
);
const APP = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";

type Observed = Record<string, Record<string, unknown>>;
let probed: Promise<Observed> | undefined;
function probe() {
  probed ??= run(
    process.execPath,
    ["--import", "tsx", "--conditions=react-server", "--no-warnings", PROBE],
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

test("a hit skips the database, with the keys and TTLs of 9.6", async () => {
  const { policy, nullPolicy, state, global, play } = await probe();
  assert.deepEqual(policy.first, policy.second);
  assert.equal(policy.loads, 1);
  assert.equal(policy.ttl, 30);
  // A slug that is not playable is cached as such for the same 30 s.
  assert.deepEqual(nullPolicy, { value: null, loads: 1 });
  assert.equal(state.state, "playable");
  assert.equal(state.ttl, 30);
  assert.equal(global.killed, true);
  assert.equal(global.ttl, 30);
  assert.deepEqual(play.read, {
    profileId: "p1",
    appId: APP,
    frameId: "abcdefghijklmnopqrstuv",
    lastWriteMs: 1234,
  });
  assert.equal(play.missing, null);
  assert.equal(play.ttl, 600);
});

test("a remembered play keeps the heartbeat's scopes and pending seconds", async () => {
  const { play } = await probe();
  const base = {
    profileId: "p1",
    appId: APP,
    frameId: "abcdefghijklmnopqrstuv",
  };
  assert.deepEqual(play.full, {
    ...base,
    lastWriteMs: 5678,
    scopes: ["identify"],
    pendingSeconds: 90,
  });
  // A revoked grant (no scopes) and no pending time are values, not gaps.
  assert.deepEqual(play.emptied, {
    ...base,
    lastWriteMs: 5678,
    scopes: [],
    pendingSeconds: 0,
  });
  // Malformed optional fields are dropped, so the heartbeat writes the row.
  assert.deepEqual(play.malformed, { ...base, lastWriteMs: 1 });
});

test("a remembered play keeps the launch's role and slug, and can be forgotten", async () => {
  const { play } = await probe();
  const base = {
    profileId: "p1",
    appId: APP,
    frameId: "abcdefghijklmnopqrstuv",
    lastWriteMs: 1,
  };
  assert.deepEqual(play.roled, {
    ...base,
    role: "reviewer",
    slug: "star-hopper",
  });
  assert.deepEqual(play.unlisted, { ...base, role: "player", slug: null });
  // No role means not a player's play: the heartbeat writes the row.
  assert.deepEqual(play.badRole, base);
  assert.deepEqual(play.forgotten, { read: null, key: false });
});

test("invalidation deletes the app's keys and the global key", async () => {
  const { state, global, developer } = await probe();
  assert.deepEqual(state.afterInvalidate, { stateKey: false, liveKey: false });
  // Loaded once, cached, invalidated, loaded again.
  assert.equal(state.loads, 2);
  assert.equal(global.loads, 2);
  assert.deepEqual(developer, { stateKey: false });
});

test("unreadable entries and bad keys are misses, never answers", async () => {
  const { garbled, badSlug } = await probe();
  assert.deepEqual(garbled, {
    state: "closed",
    policy: {
      origin: "https://play.studio.io",
      app_id: APP,
      release_id: "11111111-1111-4111-8111-111111111111",
    },
    play: null,
    loads: 2,
  });
  assert.deepEqual(badSlug, { loads: 2, keys: [] });
});

test("with every command failing, every answer comes from the database", async () => {
  const { failing } = await probe();
  assert.deepEqual(failing, {
    policy: {
      origin: "https://play.studio.io",
      app_id: APP,
      release_id: "11111111-1111-4111-8111-111111111111",
    },
    state: "closed",
    global: false,
    play: null,
    remembered: "ok",
    invalidated: "ok",
    loads: 3,
  });
});

test("a Redis client that cannot be built is Redis unavailable, not an error", async () => {
  const { misconfigured } = await probe();
  assert.deepEqual(misconfigured, {
    state: "closed",
    policy: {
      origin: "https://play.studio.io",
      app_id: APP,
      release_id: "11111111-1111-4111-8111-111111111111",
    },
    global: true,
    play: "ok",
    remembered: "ok",
    forgotten: "ok",
    invalidated: "ok",
    loads: 3,
  });
});

test("with Redis down, the real client falls back fast and cools down", async () => {
  const { down, unconfigured } = await probe();
  assert.equal(down.first, "playable");
  assert.equal(down.second, "playable");
  assert.equal(down.loads, 2);
  assert.ok((down.firstMs as number) < 3_000, `first took ${down.firstMs} ms`);
  assert.ok((down.secondMs as number) < 200, `second took ${down.secondMs} ms`);
  assert.deepEqual(unconfigured, { value: "closed", loads: 1 });
});

test("the real client speaks GET, SET with EX, and DEL", async () => {
  const { resp } = await probe();
  assert.equal(resp.hit, "playable");
  assert.equal(resp.loads, 1);
  assert.equal(resp.stored, false);
  assert.equal(resp.set, `SET arcade:state:${APP} playable EX 30`);
  assert.match(
    String(resp.del),
    new RegExp(`^DEL arcade:state:${APP} arcade:frame:live:star-hopper$`),
  );
});

test("a cooldown is measured from the failure, not extended by calls", async () => {
  const { cooldown } = await probe();
  assert.equal(cooldown.afterFailure, 1);
  assert.equal(cooldown.duringCooldown, 1);
  assert.equal(cooldown.after, 2);
});
