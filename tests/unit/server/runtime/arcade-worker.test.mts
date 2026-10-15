import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

/**
 * The Arcade worker claims due re-checks and data events in PostgreSQL and
 * hands each claim to its own replica's routes, settles the report holds
 * that are due, prunes, and asks for the weekly re-review draw. It must do
 * nothing at all without its secret, post exactly what it claimed, keep
 * going through a database outage, and never let the holds or the draw hold
 * up the rest. The pool and the network are replaced; the worker is the real
 * CommonJS module the launcher requires.
 */
const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const { startArcadeWorker } = require(
  path.join(ROOT, "src/server/runtime/arcade-worker.js"),
) as {
  startArcadeWorker(options: Record<string, unknown>): {
    stop(): Promise<void>;
  };
};

const SECRET = "s".repeat(48);
const CHECKS = [
  {
    check_id: "aaaaaaaa-0000-4000-8000-000000000001",
    check_token: "bbbbbbbb-0000-4000-8000-000000000001",
  },
  {
    check_id: "aaaaaaaa-0000-4000-8000-000000000002",
    check_token: "bbbbbbbb-0000-4000-8000-000000000002",
  },
];
const EVENTS = [
  {
    event_id: "cccccccc-0000-4000-8000-000000000001",
    lease_token: "dddddddd-0000-4000-8000-000000000001",
  },
];
const DRAW = "select private.sample_arcade_rereviews() as value";
const DRAW_FAILED = "[arcade] re-review sampling failed; it will be retried";
const HOLDS = "select * from private.settle_arcade_report_holds(10)";
const HOLDS_FAILED = "[arcade] report holds paused; they will be retried";
const HIDDEN = [
  { app_id: "eeeeeeee-0000-4000-8000-000000000001", slug: "held-one" },
  { app_id: "eeeeeeee-0000-4000-8000-000000000002", slug: "held-two" },
];

type Call = { url: string; init: RequestInit };

function harness({
  env = {} as Record<string, string>,
  fail = false,
  status = 204,
} = {}) {
  const queries: string[] = [];
  const calls: Call[] = [];
  let ended = false;
  // What the weekly draw answers: null (another replica drew, or the week is
  // done) unless a test says otherwise, or an error while `fail` is set.
  const draw = { answer: null as unknown, fail: false };
  // The games the hold settlement hid this tick: none (nothing due, or
  // another replica holds the try-lock) unless a test says otherwise.
  const holds = { answer: [] as unknown[], fail: false };
  const pool = {
    async query(sql: string) {
      queries.push(sql);
      if (fail) throw new Error("database unavailable");
      if (sql === HOLDS) {
        if (holds.fail)
          throw new Error(
            "function private.settle_arcade_report_holds(integer) does not exist",
          );
        return { rows: holds.answer };
      }
      if (sql === DRAW) {
        if (draw.fail)
          throw new Error(
            "function private.sample_arcade_rereviews() does not exist",
          );
        return { rows: [{ value: draw.answer }] };
      }
      if (sql.includes("claim_arcade_rechecks"))
        return {
          rows: queries.filter((q) => q === sql).length === 1 ? CHECKS : [],
        };
      if (sql.includes("claim_arcade_data_events"))
        return {
          rows: queries.filter((q) => q === sql).length === 1 ? EVENTS : [],
        };
      return { rows: [] };
    },
    async end() {
      ended = true;
    },
  };
  const fetcher = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(null, { status });
  };
  return {
    queries,
    calls,
    pool,
    fetcher,
    env,
    draw,
    holds,
    get ended() {
      return ended;
    },
  };
}

const settle = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

test("it does nothing without its secret or its database", async () => {
  for (const env of [
    { DATABASE_URL: "postgres://x" },
    { ARCADE_DISPATCH_SECRET: SECRET },
    {},
  ]) {
    const h = harness();
    const worker = startArcadeWorker({
      port: 3000,
      env,
      pool: h.pool,
      fetcher: h.fetcher,
      startDelayMs: 0,
      intervalMs: 5,
    });
    await settle();
    await worker.stop();
    assert.deepEqual(h.queries, [], JSON.stringify(env));
    assert.deepEqual(h.calls, []);
  }
});

test("it posts each claimed re-check and data event to its own replica", async () => {
  const h = harness();
  const worker = startArcadeWorker({
    port: 3456,
    env: {
      DATABASE_URL: "postgres://x",
      ARCADE_DISPATCH_SECRET: SECRET,
      ARCADE_ID_KEYS: "[]",
    },
    pool: h.pool,
    fetcher: h.fetcher,
    startDelayMs: 0,
    intervalMs: 60_000,
  });
  await settle();
  await worker.stop();
  assert.equal(h.ended, true);

  // The report holds come right after the re-checks; the weekly draw comes
  // last, after the prune.
  assert.deepEqual(h.queries, [
    "select * from private.claim_arcade_rechecks(4)",
    HOLDS,
    "select * from private.claim_arcade_data_events(10)",
    "select private.prune_arcade()",
    DRAW,
  ]);
  assert.deepEqual(
    h.calls.map(({ url, init }) => ({
      url,
      method: init.method,
      secret: (init.headers as Record<string, string>)["x-arcade-secret"],
      type: (init.headers as Record<string, string>)["content-type"],
      body: JSON.parse(String(init.body)),
    })),
    [
      ...CHECKS.map((row) => ({
        url: "http://127.0.0.1:3456/api/arcade/recheck",
        method: "POST",
        secret: SECRET,
        type: "application/json",
        body: { id: row.check_id, token: row.check_token },
      })),
      ...EVENTS.map((row) => ({
        url: "http://127.0.0.1:3456/api/arcade/deliver-event",
        method: "POST",
        secret: SECRET,
        type: "application/json",
        body: { id: row.event_id, token: row.lease_token },
      })),
    ],
  );
  // Within the 512-byte body cap of the routes.
  for (const { init } of h.calls)
    assert.ok(Buffer.byteLength(String(init.body)) <= 512);
});

/** What undici throws when nothing listens at an address. */
function refused() {
  return Object.assign(new TypeError("fetch failed"), {
    cause: Object.assign(new Error("connect ECONNREFUSED"), {
      code: "ECONNREFUSED",
    }),
  });
}

test("it posts where the web workers listen: the bound hostname before the loopback", async () => {
  const cases: [Record<string, string>, string][] = [
    // Square Cloud binds the web workers to the container's hostname, and
    // nothing listens on 127.0.0.1 there.
    [{ HOSTNAME: "replica-host" }, "http://replica-host:3456"],
    [{ HOSTNAME: "0.0.0.0" }, "http://127.0.0.1:3456"],
    [{ HOSTNAME: "::" }, "http://127.0.0.1:3456"],
    [
      {
        HOSTNAME: "replica-host",
        ULOGGD_INTERNAL_ORIGIN: "http://internal.example:8080/",
      },
      "http://internal.example:8080",
    ],
  ];
  for (const [extra, origin] of cases) {
    const h = harness();
    const worker = startArcadeWorker({
      port: 3456,
      env: {
        DATABASE_URL: "postgres://x",
        ARCADE_DISPATCH_SECRET: SECRET,
        ...extra,
      },
      pool: h.pool,
      fetcher: h.fetcher,
      startDelayMs: 0,
      intervalMs: 60_000,
    });
    await settle();
    await worker.stop();
    assert.deepEqual(
      h.calls.map(({ url }) => url),
      CHECKS.map(() => `${origin}/api/arcade/recheck`),
      JSON.stringify(extra),
    );
  }
});

test("a refused address is skipped for the next", async () => {
  const h = harness();
  const tried: string[] = [];
  const worker = startArcadeWorker({
    port: 3456,
    env: {
      DATABASE_URL: "postgres://x",
      ARCADE_DISPATCH_SECRET: SECRET,
      HOSTNAME: "localhost",
    },
    pool: h.pool,
    // Next bound localhost to ::1 alone, as it does on Windows.
    fetcher: async (url: string, init: RequestInit) => {
      tried.push(url);
      if (!url.startsWith("http://[::1]:3456/")) throw refused();
      return h.fetcher(url, init);
    },
    startDelayMs: 0,
    intervalMs: 60_000,
  });
  await settle();
  await worker.stop();
  // Both checks are posted at once, so each walks the list.
  const route = "/api/arcade/recheck";
  assert.deepEqual(
    [...new Set(tried)],
    ["http://localhost:3456", "http://127.0.0.1:3456", "http://[::1]:3456"].map(
      (origin) => `${origin}${route}`,
    ),
  );
  assert.equal(tried.length, 3 * CHECKS.length);
  assert.deepEqual(
    h.calls.map(({ url }) => url),
    CHECKS.map(() => `http://[::1]:3456${route}`),
  );
});

test("a failure after connecting is not retried elsewhere: the route may have started", async () => {
  const h = harness();
  const tried: string[] = [];
  const worker = startArcadeWorker({
    port: 3456,
    env: { DATABASE_URL: "postgres://x", ARCADE_DISPATCH_SECRET: SECRET },
    pool: h.pool,
    fetcher: async (url: string) => {
      tried.push(url);
      throw Object.assign(new TypeError("fetch failed"), {
        cause: Object.assign(new Error("socket hang up"), {
          code: "ECONNRESET",
        }),
      });
    },
    startDelayMs: 0,
    intervalMs: 60_000,
  });
  const warn = console.warn;
  console.warn = () => {};
  try {
    await settle();
    await worker.stop();
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(
    tried,
    CHECKS.map(() => "http://127.0.0.1:3456/api/arcade/recheck"),
  );
});

test("stop() mid-tick claims nothing more, posts nothing more and does not prune", async () => {
  const h = harness();
  let stopping: Promise<void> | undefined;
  const worker: { stop(): Promise<void> } = startArcadeWorker({
    port: 3000,
    env: {
      DATABASE_URL: "postgres://x",
      ARCADE_DISPATCH_SECRET: SECRET,
      ARCADE_ID_KEYS: "[]",
    },
    pool: h.pool,
    // Each re-check hangs until aborted; the first one stops the worker.
    fetcher: (url: string, init: RequestInit) => {
      h.calls.push({ url, init });
      const answer = new Promise<Response>((_, reject) =>
        init.signal!.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        ),
      );
      stopping ??= worker.stop();
      return answer;
    },
    startDelayMs: 0,
    intervalMs: 5,
  });
  const warnings: unknown[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args);
  try {
    await settle();
    await stopping;
    await settle(30);
  } finally {
    console.warn = warn;
  }
  assert.equal(h.ended, true);
  assert.deepEqual(h.queries, [
    "select * from private.claim_arcade_rechecks(4)",
  ]);
  // The first post stopped the worker before the second started.
  assert.deepEqual(
    h.calls.map(({ url }) => url),
    ["http://127.0.0.1:3000/api/arcade/recheck"],
  );
  assert.deepEqual(warnings, [], "an abort on the way out is not a refusal");
});

test("without signing keys, data events are left unclaimed", async () => {
  const h = harness();
  const worker = startArcadeWorker({
    port: 3000,
    env: { DATABASE_URL: "postgres://x", ARCADE_DISPATCH_SECRET: SECRET },
    pool: h.pool,
    fetcher: h.fetcher,
    startDelayMs: 0,
    intervalMs: 60_000,
  });
  await settle();
  await worker.stop();
  assert.ok(!h.queries.some((sql) => sql.includes("claim_arcade_data_events")));
  assert.equal(h.calls.length, CHECKS.length);
});

test("pruning runs hourly, not every minute", async () => {
  const h = harness();
  let clock = 0;
  const worker = startArcadeWorker({
    port: 3000,
    env: { DATABASE_URL: "postgres://x", ARCADE_DISPATCH_SECRET: SECRET },
    pool: h.pool,
    fetcher: h.fetcher,
    startDelayMs: 0,
    intervalMs: 10,
    now: () => clock,
  });
  await settle(80);
  const early = h.queries.filter((sql) => sql.includes("prune_arcade")).length;
  clock = 60 * 60_000;
  await settle(80);
  await worker.stop();
  const later = h.queries.filter((sql) => sql.includes("prune_arcade")).length;
  assert.equal(early, 1);
  assert.equal(later, 2);
});

test("a database outage is survived and retried, quietly", async () => {
  const h = harness({ fail: true });
  const warnings: unknown[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args);
  try {
    const worker = startArcadeWorker({
      port: 3000,
      env: { DATABASE_URL: "postgres://x", ARCADE_DISPATCH_SECRET: SECRET },
      pool: h.pool,
      fetcher: h.fetcher,
      startDelayMs: 0,
      intervalMs: 10,
    });
    await settle(100);
    await worker.stop();
  } finally {
    console.warn = warn;
  }
  assert.ok(h.queries.length >= 3, "it kept trying");
  assert.equal(warnings.length, 1, "one warning per outage, not per try");
  assert.deepEqual(h.calls, []);
  // The draw waits for a tick that reached the database, and so do the
  // holds: the claim failing first means nothing else would answer either.
  assert.ok(!h.queries.includes(DRAW));
  assert.ok(!h.queries.includes(HOLDS));
});

test("the weekly draw is asked for after the prune, hourly, not every minute", async () => {
  const h = harness();
  let clock = 0;
  const worker = startArcadeWorker({
    port: 3000,
    env: { DATABASE_URL: "postgres://x", ARCADE_DISPATCH_SECRET: SECRET },
    pool: h.pool,
    fetcher: h.fetcher,
    startDelayMs: 0,
    intervalMs: 10,
    now: () => clock,
  });
  await settle(80);
  const early = h.queries.filter((sql) => sql === DRAW).length;
  clock = 60 * 60_000;
  await settle(80);
  await worker.stop();
  const later = h.queries.filter((sql) => sql === DRAW).length;
  assert.deepEqual(h.queries.slice(0, 4), [
    "select * from private.claim_arcade_rechecks(4)",
    HOLDS,
    "select private.prune_arcade()",
    DRAW,
  ]);
  assert.ok(
    h.queries.filter((sql) => sql.includes("claim_arcade_rechecks")).length > 2,
    "the ticks in between claimed without drawing",
  );
  assert.equal(early, 1);
  assert.equal(later, 2);
});

test("a drawn week is logged in one line, without naming a game", async () => {
  const h = harness();
  h.draw.answer = {
    week: "2026-10-12",
    sample_size: 3,
    eligible: 14,
    quarterly: 2,
    sampled: 3,
  };
  let clock = 0;
  const infos: unknown[] = [];
  const info = console.info;
  console.info = (...args: unknown[]) => infos.push(args);
  try {
    const worker = startArcadeWorker({
      port: 3000,
      env: { DATABASE_URL: "postgres://x", ARCADE_DISPATCH_SECRET: SECRET },
      pool: h.pool,
      fetcher: h.fetcher,
      startDelayMs: 0,
      intervalMs: 10,
      now: () => clock,
    });
    await settle(60);
    // An hour on, the week is already drawn: null, and nothing to say.
    h.draw.answer = null;
    clock = 60 * 60_000;
    await settle(60);
    await worker.stop();
  } finally {
    console.info = info;
  }
  assert.equal(h.queries.filter((sql) => sql === DRAW).length, 2);
  assert.deepEqual(infos, [
    ["[arcade] re-reviews for the week of 2026-10-12: 2 quarterly, 3 sampled"],
  ]);
});

test("a failed draw holds up nothing, says so once per outage, and waits for the next hour", async () => {
  const h = harness();
  h.draw.fail = true;
  let clock = 0;
  const warnings: unknown[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args);
  const count = (part: string) =>
    h.queries.filter((sql) => sql.includes(part)).length;
  try {
    const worker = startArcadeWorker({
      port: 3456,
      env: {
        DATABASE_URL: "postgres://x",
        ARCADE_DISPATCH_SECRET: SECRET,
        ARCADE_ID_KEYS: "[]",
      },
      pool: h.pool,
      fetcher: h.fetcher,
      startDelayMs: 0,
      intervalMs: 10,
      now: () => clock,
    });
    await settle(80);
    // Re-checks, data events and the prune all ran; the draw was asked once
    // and not again on the ticks that followed.
    assert.deepEqual(
      h.calls.map(({ url }) => url),
      [
        ...CHECKS.map(() => "http://127.0.0.1:3456/api/arcade/recheck"),
        ...EVENTS.map(() => "http://127.0.0.1:3456/api/arcade/deliver-event"),
      ],
    );
    assert.ok(count("claim_arcade_rechecks") > 2, "the ticks went on");
    assert.ok(count("claim_arcade_data_events") > 2, "the ticks went on");
    assert.equal(count("prune_arcade"), 1);
    assert.equal(count("sample_arcade_rereviews"), 1);
    // Still failing an hour later: the same outage, no second line.
    clock = 60 * 60_000;
    await settle(60);
    assert.equal(count("sample_arcade_rereviews"), 2);
    assert.equal(count("prune_arcade"), 2);
    // It recovers, then fails again: a new outage, a new line.
    h.draw.fail = false;
    clock = 2 * 60 * 60_000;
    await settle(60);
    h.draw.fail = true;
    clock = 3 * 60 * 60_000;
    await settle(60);
    await worker.stop();
  } finally {
    console.warn = warn;
  }
  assert.equal(count("sample_arcade_rereviews"), 4);
  // Its own line only, never the shared "background work paused".
  assert.deepEqual(warnings, [[DRAW_FAILED], [DRAW_FAILED]]);
});

test("stop() during the prune does not ask for the draw", async () => {
  const h = harness();
  let stopping: Promise<void> | undefined;
  const worker: { stop(): Promise<void> } = startArcadeWorker({
    port: 3000,
    env: { DATABASE_URL: "postgres://x", ARCADE_DISPATCH_SECRET: SECRET },
    pool: {
      ...h.pool,
      async query(sql: string) {
        const answer = await h.pool.query(sql);
        if (sql.includes("prune_arcade")) stopping ??= worker.stop();
        return answer;
      },
    },
    fetcher: h.fetcher,
    startDelayMs: 0,
    intervalMs: 5,
  });
  await settle();
  await stopping;
  await settle(30);
  assert.equal(h.ended, true);
  assert.deepEqual(h.queries, [
    "select * from private.claim_arcade_rechecks(4)",
    HOLDS,
    "select private.prune_arcade()",
  ]);
});

test("report holds are settled on every tick, right after the re-checks", async () => {
  const h = harness();
  let clock = 0;
  const worker = startArcadeWorker({
    port: 3000,
    env: {
      DATABASE_URL: "postgres://x",
      ARCADE_DISPATCH_SECRET: SECRET,
      ARCADE_ID_KEYS: "[]",
    },
    pool: h.pool,
    fetcher: h.fetcher,
    startDelayMs: 0,
    intervalMs: 10,
    now: () => clock,
  });
  await settle(80);
  clock = 60 * 60_000;
  await settle(80);
  await worker.stop();
  const claims = h.queries.filter((sql) =>
    sql.includes("claim_arcade_rechecks"),
  );
  const settled = h.queries.filter((sql) => sql === HOLDS);
  // Not hourly like the prune and the draw: once a tick, every tick.
  assert.ok(claims.length > 2, "several ticks ran");
  assert.ok(
    settled.length === claims.length || settled.length === claims.length - 1,
    `${settled.length} settlements for ${claims.length} ticks`,
  );
  // Each right after its tick's re-checks, before its data events.
  h.queries.forEach((sql, at) => {
    if (sql !== HOLDS) return;
    assert.equal(
      h.queries[at - 1],
      "select * from private.claim_arcade_rechecks(4)",
    );
    if (at + 1 < h.queries.length)
      assert.equal(
        h.queries[at + 1],
        "select * from private.claim_arcade_data_events(10)",
      );
  });
  assert.equal(
    h.queries.filter((sql) => sql.includes("prune_arcade")).length,
    2,
  );
});

test("the games a hold hid are counted in one line, never named", async () => {
  const h = harness();
  h.holds.answer = HIDDEN;
  const infos: unknown[] = [];
  const info = console.info;
  console.info = (...args: unknown[]) => infos.push(args);
  try {
    const worker = startArcadeWorker({
      port: 3000,
      env: { DATABASE_URL: "postgres://x", ARCADE_DISPATCH_SECRET: SECRET },
      pool: h.pool,
      fetcher: h.fetcher,
      startDelayMs: 0,
      intervalMs: 10,
    });
    await settle(40);
    // Settled: the next ticks hide nothing, and say nothing.
    h.holds.answer = [];
    await settle(60);
    await worker.stop();
  } finally {
    console.info = info;
  }
  assert.ok(h.queries.filter((sql) => sql === HOLDS).length > 2);
  assert.ok(infos.length >= 1);
  for (const line of infos)
    assert.deepEqual(line, ["[arcade] report holds hid 2 game(s)"]);
  // The hold itself is the database's: the worker posts nothing for it.
  assert.ok(
    h.calls.every(({ url }) => url.endsWith("/api/arcade/recheck")),
    "only the claimed re-checks were posted",
  );
});

test("a failing hold settlement holds up nothing, says so once per outage, and is asked again each tick", async () => {
  const h = harness();
  // As before migration 0132: the function does not exist.
  h.holds.fail = true;
  let clock = 0;
  const warnings: unknown[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => warnings.push(args);
  const count = (part: string) =>
    h.queries.filter((sql) => sql.includes(part)).length;
  try {
    const worker = startArcadeWorker({
      port: 3456,
      env: {
        DATABASE_URL: "postgres://x",
        ARCADE_DISPATCH_SECRET: SECRET,
        ARCADE_ID_KEYS: "[]",
      },
      pool: h.pool,
      fetcher: h.fetcher,
      startDelayMs: 0,
      intervalMs: 10,
      now: () => clock,
    });
    await settle(80);
    // Re-checks, data events, the prune and the draw all ran.
    assert.deepEqual(
      h.calls.map(({ url }) => url),
      [
        ...CHECKS.map(() => "http://127.0.0.1:3456/api/arcade/recheck"),
        ...EVENTS.map(() => "http://127.0.0.1:3456/api/arcade/deliver-event"),
      ],
    );
    assert.equal(count("prune_arcade"), 1);
    assert.equal(count("sample_arcade_rereviews"), 1);
    assert.ok(count("claim_arcade_data_events") > 2, "the ticks went on");
    assert.ok(count("settle_arcade_report_holds") > 2, "asked every tick");
    // The hour turns while it still fails: the prune and the draw run again.
    clock = 60 * 60_000;
    await settle(60);
    assert.equal(count("prune_arcade"), 2);
    assert.equal(count("sample_arcade_rereviews"), 2);
    // It recovers, then fails again: a new outage, a new line.
    h.holds.fail = false;
    await settle(40);
    h.holds.fail = true;
    await settle(40);
    await worker.stop();
  } finally {
    console.warn = warn;
  }
  // Its own line only, never the shared "background work paused".
  assert.deepEqual(warnings, [[HOLDS_FAILED], [HOLDS_FAILED]]);
});

test("stop() during the hold settlement claims no data events", async () => {
  const h = harness();
  let stopping: Promise<void> | undefined;
  const worker: { stop(): Promise<void> } = startArcadeWorker({
    port: 3000,
    env: {
      DATABASE_URL: "postgres://x",
      ARCADE_DISPATCH_SECRET: SECRET,
      ARCADE_ID_KEYS: "[]",
    },
    pool: {
      ...h.pool,
      async query(sql: string) {
        const answer = await h.pool.query(sql);
        if (sql === HOLDS) stopping ??= worker.stop();
        return answer;
      },
    },
    fetcher: h.fetcher,
    startDelayMs: 0,
    intervalMs: 5,
  });
  await settle();
  await stopping;
  await settle(30);
  assert.equal(h.ended, true);
  assert.deepEqual(h.queries, [
    "select * from private.claim_arcade_rechecks(4)",
    HOLDS,
  ]);
});

test("its own pool acts as uloggd_backend, and the launcher starts it", async () => {
  const source = await readFile(
    path.join(ROOT, "src/server/runtime/arcade-worker.js"),
    "utf8",
  );
  assert.match(source, /set role uloggd_backend/);
  const launcher = await readFile(path.join(ROOT, "server.js"), "utf8");
  assert.match(
    launcher,
    /process\.env\.ULOGGD_MAINTENANCE === "1"\s*\?\s*\{ stop: \(\) => \{\} \}\s*:\s*startArcadeWorker\(\{ port \}\)/,
  );
  assert.match(launcher, /void arcadeWorker\.stop\(\)/);
  const verify = await readFile(
    path.join(ROOT, "scripts/deploy/verify-deploy-tree.sh"),
    "utf8",
  );
  assert.match(verify, /^src\/server\/runtime\/arcade-worker\.js$/m);
  // Required by both workers: a deploy tree without it boots no launcher.
  assert.match(verify, /^src\/server\/runtime\/internal-origin\.js$/m);
  const packaging = await readFile(
    path.join(ROOT, "scripts/deploy/package-square.sh"),
    "utf8",
  );
  assert.match(packaging, /src\/server\/runtime\/internal-origin\.js/);
});
