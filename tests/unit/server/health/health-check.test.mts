import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  HEALTH_TIMEOUT_MS,
  healthResponse,
  probeHealth,
} from "../../../../src/server/health/health-check";

/**
 * The public health endpoints are read by an external monitor. Their contract
 * is two fields, an honest status code and no caching, and nothing about the
 * failure that caused a 503.
 */
const now = () => new Date("2026-10-05T12:00:00.000Z");

async function read(response: Response) {
  return { status: response.status, body: await response.json() };
}

function assertNoStore(response: Response) {
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  assert.match(response.headers.get("content-type") ?? "", /application\/json/);
}

test("a healthy answer is a 200 with exactly status and timestamp", async () => {
  const response = healthResponse("ok", now());
  assertNoStore(response);
  assert.deepEqual(await read(response), {
    status: 200,
    body: { status: "ok", timestamp: "2026-10-05T12:00:00.000Z" },
  });
});

test("a probe that answers is ok", async () => {
  const response = await probeHealth(async () => true, { now });
  assertNoStore(response);
  assert.deepEqual(await read(response), {
    status: 200,
    body: { status: "ok", timestamp: "2026-10-05T12:00:00.000Z" },
  });
});

test("an unavailable dependency is a 503 with the same two fields", async () => {
  for (const probe of [
    async () => false,
    async () => {
      throw new Error("boom");
    },
    () => {
      throw new Error("synchronous boom");
    },
  ]) {
    const response = await probeHealth(probe as () => Promise<boolean>, {
      now,
    });
    assertNoStore(response);
    assert.deepEqual(await read(response), {
      status: 503,
      body: { status: "unavailable", timestamp: "2026-10-05T12:00:00.000Z" },
    });
  }
});

test("a probe that hangs is cut off at the deadline", async () => {
  const started = Date.now();
  const response = await probeHealth(() => new Promise<boolean>(() => {}), {
    timeoutMs: 50,
    now,
  });
  assert.equal(response.status, 503);
  assert.ok(Date.now() - started < 1_000);
  assert.ok(HEALTH_TIMEOUT_MS <= 3_000, "the default deadline stays short");
});

test("a failure never leaks what went wrong", async () => {
  const secret =
    "error: password authentication failed for user squarecloud at db.squareweb.app:7049 postgresql://u:pw@host/db\n    at Pool.query (C:\\app\\node_modules\\pg\\lib\\index.js:1:1)";
  const response = await probeHealth(
    async () => {
      throw Object.assign(new Error(secret), { code: "28P01" });
    },
    { now },
  );
  const text = await response.text();
  for (const leak of [
    "password",
    "squarecloud",
    "postgresql://",
    "squareweb",
    "node_modules",
    "28P01",
    "Error",
  ])
    assert.ok(!text.includes(leak), `leaked ${leak}`);
  assert.equal(
    text,
    '{"status":"unavailable","timestamp":"2026-10-05T12:00:00.000Z"}',
  );
  for (const header of response.headers.keys())
    assert.ok(
      ["content-type", "cache-control", "x-content-type-options"].includes(
        header,
      ),
      `unexpected header ${header}`,
    );
});

test("the routes are dynamic, take no input and the process check touches nothing", async () => {
  const root = await readFile("src/app/api/health/route.ts", "utf8");
  // The process check must not reach any dependency.
  const imports = root.match(/^import .*$/gm) ?? [];
  assert.deepEqual(imports, [
    'import { healthResponse } from "@/server/health/health-check";',
  ]);
  assert.doesNotMatch(root, /fetch\(|await /);
  for (const file of [
    "src/app/api/health/route.ts",
    "src/app/api/health/auth/route.ts",
    "src/app/api/health/catalog/route.ts",
  ]) {
    const source = await readFile(file, "utf8");
    assert.match(source, /export const dynamic = "force-dynamic"/, file);
    // GET only, and it reads nothing from the request.
    assert.match(source, /export function GET\(\)/, file);
    assert.doesNotMatch(
      source,
      /export (async )?function (POST|PUT|PATCH|DELETE)/,
      file,
    );
    assert.doesNotMatch(source, /searchParams|request\./, file);
  }
  const probes = await readFile("src/server/health/health-probes.ts", "utf8");
  // Reads only, by primary key, never IGDB or Redis.
  assert.doesNotMatch(
    probes,
    /\b(insert|update|delete|truncate|refresh|reconcile)\b/i,
  );
  assert.doesNotMatch(probes, /igdb|redis/i);
  assert.match(probes, /begin read only/);
  assert.match(probes, /set local statement_timeout/);
});
