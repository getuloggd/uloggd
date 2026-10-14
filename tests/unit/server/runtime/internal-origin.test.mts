import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

/**
 * How the launcher's workers reach their own replica's web workers. The
 * loopback alone was wrong: on Square Cloud the web workers bind to the
 * container's hostname and nothing listens on 127.0.0.1, so every push and
 * every Arcade job posted there was refused. The rules are api-origin.ts's,
 * in the CommonJS the launcher can require; the modules are the real ones.
 */
const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const { internalOrigins, internalFetcher } = require(
  path.join(ROOT, "src/server/runtime/internal-origin.js"),
) as {
  internalOrigins(options: {
    port: number;
    env: Record<string, string>;
  }): string[];
  internalFetcher(options: {
    port: number;
    env: Record<string, string>;
    fetcher: (url: string, init?: RequestInit) => Promise<Response>;
  }): (route: string, init?: RequestInit) => Promise<Response>;
};
const { startPushWorker } = require(
  path.join(ROOT, "src/server/runtime/push-worker.js"),
) as {
  startPushWorker(options: Record<string, unknown>): { stop(): Promise<void> };
};

function refused() {
  return Object.assign(new TypeError("fetch failed"), {
    cause: Object.assign(new Error("connect ECONNREFUSED"), {
      code: "ECONNREFUSED",
    }),
  });
}

test("the pinned origin, then the bound hostname, then both loopbacks", () => {
  const port = 3000;
  assert.deepEqual(internalOrigins({ port, env: {} }), [
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
  ]);
  for (const wildcard of ["0.0.0.0", "::", " "])
    assert.deepEqual(internalOrigins({ port, env: { HOSTNAME: wildcard } }), [
      "http://127.0.0.1:3000",
      "http://[::1]:3000",
    ]);
  assert.deepEqual(
    internalOrigins({ port, env: { HOSTNAME: "uloggd-replica" } }),
    [
      "http://uloggd-replica:3000",
      "http://127.0.0.1:3000",
      "http://[::1]:3000",
    ],
  );
  assert.deepEqual(internalOrigins({ port, env: { HOSTNAME: "::1" } }), [
    "http://[::1]:3000",
    "http://127.0.0.1:3000",
  ]);
  assert.deepEqual(
    internalOrigins({
      port,
      env: {
        ULOGGD_INTERNAL_ORIGIN: " http://10.0.0.5:80/ ",
        HOSTNAME: "uloggd-replica",
      },
    }),
    [
      "http://10.0.0.5:80",
      "http://uloggd-replica:3000",
      "http://127.0.0.1:3000",
      "http://[::1]:3000",
    ],
  );
});

test("a refused address moves on, and the one that answered is tried first next time", async () => {
  const tried: string[] = [];
  const send = internalFetcher({
    port: 3000,
    env: { HOSTNAME: "localhost" },
    fetcher: async (url) => {
      tried.push(url);
      if (!url.startsWith("http://[::1]:3000/")) throw refused();
      return new Response(null, { status: 204 });
    },
  });
  assert.equal((await send("/a")).status, 204);
  assert.deepEqual(tried, [
    "http://localhost:3000/a",
    "http://127.0.0.1:3000/a",
    "http://[::1]:3000/a",
  ]);
  tried.length = 0;
  assert.equal((await send("/b")).status, 204);
  assert.deepEqual(tried, ["http://[::1]:3000/b"]);
});

test("an abort, or no address answering, rejects as fetch does", async () => {
  const tried: string[] = [];
  const controller = new AbortController();
  controller.abort();
  const aborting = internalFetcher({
    port: 3000,
    env: {},
    fetcher: async (url, init) => {
      tried.push(url);
      throw init?.signal?.reason ?? new Error("aborted");
    },
  });
  await assert.rejects(aborting("/a", { signal: controller.signal }));
  assert.equal(tried.length, 1, "an abort is not a refused address");

  const nowhere = internalFetcher({
    port: 3000,
    env: {},
    fetcher: async () => {
      throw refused();
    },
  });
  await assert.rejects(
    nowhere("/a"),
    (error: Error & { cause?: { code?: string } }) =>
      error.cause?.code === "ECONNREFUSED",
  );
});

test("the push worker posts to the address the web workers bound", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const queries: string[] = [];
  const job = {
    notification_id: "aaaaaaaa-0000-4000-8000-000000000001",
    lease_token: "bbbbbbbb-0000-4000-8000-000000000001",
  };
  let claims = 0;
  const pool = {
    on() {},
    async query(sql: string) {
      queries.push(sql);
      if (sql.includes("claim_push_jobs"))
        return { rows: claims++ === 0 ? [job] : [] };
      return { rows: [] };
    },
    async end() {},
  };
  const urls: string[] = [];
  const worker = startPushWorker({
    port: 3000,
    env: {
      DATABASE_URL: "postgres://x",
      PUSH_DISPATCH_SECRET: "s".repeat(48),
      VAPID_PUBLIC_KEY: "public",
      VAPID_PRIVATE_KEY: "private",
      HOSTNAME: "uloggd-replica",
    },
    pool,
    fetcher: async (url: string) => {
      urls.push(url);
      return new Response(null, { status: 204 });
    },
  });
  t.mock.timers.tick(5_000);
  for (let turn = 0; turn < 20; turn++)
    await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.reset();
  await worker.stop();
  assert.deepEqual(urls, ["http://uloggd-replica:3000/api/push/dispatch"]);
  assert.ok(
    queries.some((sql) => sql.includes("complete_push_job")),
    queries.join("\n"),
  );
});
