import test from "node:test";
import assert from "node:assert/strict";
import {
  validateWebhook,
  WEBHOOK_MAX_BYTES,
} from "@/features/catalog/sync/igdb-webhook";

const secret = "s".repeat(32);
type Call = {
  secret?: string;
  headers?: Record<string, string>;
  search?: string;
  body?: string;
};
const call = (over: Call = {}) =>
  validateWebhook({
    secret: "secret" in over ? over.secret : secret,
    headers: new Headers({
      "x-secret": secret,
      "user-agent": "IGDB-Webhook",
      ...over.headers,
    }),
    search: new URLSearchParams(
      over.search ?? "endpoint=games&operation=update",
    ),
    body:
      over.body ?? JSON.stringify({ id: 1942, updated_at: 5, checksum: "c" }),
  });
const code = (over: Call) => (call(over) as { code?: string }).code;

test("a valid event is accepted with its id", () => {
  const event = call();
  assert("entityId" in event);
  assert.equal(event.entityId, 1942);
  assert.equal(event.endpoint, "games");
  assert.equal(event.operation, "update");
});

test("refuses a missing or wrong secret, and an unconfigured route", () => {
  assert.deepEqual(call({ headers: { "x-secret": "nope" } }), {
    status: 401,
    code: "bad_secret",
  });
  assert.equal(code({ headers: { "x-secret": "" } }), "bad_secret");
  assert.deepEqual(call({ secret: undefined }), {
    status: 503,
    code: "not_configured",
  });
  assert.equal(code({ secret: "short" }), "not_configured");
});

test("only games and companies, only create/update/delete, and headers must agree", () => {
  assert.equal(
    code({ search: "endpoint=platforms&operation=update" }),
    "bad_endpoint",
  );
  assert.equal(
    code({ search: "endpoint=games;drop&operation=update" }),
    "bad_endpoint",
  );
  assert.equal(
    code({ search: "endpoint=games&operation=truncate" }),
    "bad_operation",
  );
  assert.equal(
    code({ headers: { "x-endpoint": "companies" } }),
    "bad_endpoint",
  );
  assert(
    "entityId" in
      call({
        search: "",
        headers: { "x-endpoint": "companies", "x-operation": "delete" },
      }),
  );
});

test("refuses no user agent, oversized and malformed bodies", () => {
  assert.equal(code({ headers: { "user-agent": "" } }), "bad_agent");
  assert.equal(
    code({
      body: JSON.stringify({ id: 1, x: "a".repeat(WEBHOOK_MAX_BYTES) }),
    }),
    "too_large",
  );
  for (const body of [
    "not json",
    "[1]",
    "{}",
    JSON.stringify({ id: -3 }),
    JSON.stringify({ id: "1e999" }),
  ])
    assert.equal(code({ body }), "bad_body", body);
});

test("the same delivery has the same fingerprint; a new update does not", () => {
  const a = call() as { fingerprint: string };
  const b = call() as { fingerprint: string };
  const c = call({
    body: JSON.stringify({ id: 1942, updated_at: 6, checksum: "d" }),
  }) as { fingerprint: string };
  assert.equal(a.fingerprint, b.fingerprint);
  assert.notEqual(a.fingerprint, c.fingerprint);
});
