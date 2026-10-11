import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { PRESENCE_ATTEMPTS } from "@/server/api/presence-rules";

/**
 * What the presence check asks the database before it tries a password or a
 * code.
 *
 * The allowance is counted by claim_api_rate_limit, which serialises a key's
 * claims by locking its api_keys row. A profile id matches no such row, so
 * without a lock of its own two tries sent at once would both count the same
 * rows and both pass. The check runs for real in a child process (see the
 * probe), with Better Auth and the pool replaced.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/presence-probe.mts",
);

type Call = { client: number; sql: string; values: unknown[] };
type Answer = {
  refusal: { reason: string; retry_after?: number } | null;
  calls: Call[];
  checked: string[];
};

let probed: Promise<{ profile: string; answers: Record<string, Answer> }>;
function probe() {
  probed ??= run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
    ],
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

test("a try is claimed under a per-account lock, in the same transaction", async () => {
  const { profile, answers } = await probe();
  const { refusal, calls, checked } = answers.spent;
  assert.equal(refusal, null);
  assert.deepEqual(checked, ["password"]);

  // One connection, nothing straight on the pool.
  const clients = new Set(calls.map((call) => call.client));
  assert.equal(clients.size, 1, JSON.stringify(calls));
  assert.ok(!clients.has(0), "a statement ran outside the transaction");

  const sql = calls.map((call) => call.sql);
  assert.match(sql[0], /^begin;/);
  assert.equal(sql.at(-1), "commit");
  const lock = sql.findIndex((one) =>
    /^select pg_advisory_xact_lock\(hashtextextended\('presence:' \|\| \$1, 0\)\)$/.test(
      one,
    ),
  );
  const claim = sql.findIndex((one) =>
    one.includes("public.claim_api_rate_limit("),
  );
  assert.ok(lock > 0, "no per-account lock was taken");
  assert.ok(claim > lock, "the claim ran before the lock");
  assert.deepEqual(calls[lock].values, [profile]);
  assert.deepEqual(calls[claim].values, [
    profile,
    PRESENCE_ATTEMPTS.allowance,
    PRESENCE_ATTEMPTS.window,
  ]);
});

test("an account out of tries is told how long to wait, and nothing is checked", async () => {
  const { answers } = await probe();
  const { refusal, checked, calls } = answers.exhausted;
  assert.equal(refusal?.reason, "too_many_attempts");
  assert.ok((refusal?.retry_after ?? 0) > 0);
  assert.deepEqual(checked, []);
  assert.equal(calls.at(-1)?.sql, "commit");
});
