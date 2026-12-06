import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * A board somebody else saved past (0157): save_tierlist_at's refusal, as
 * the API answers it and the tier list editor reads it, a 409 with reason
 * board_changed and the board's revision now. list-refusals.ts is
 * server-only, so the probe runs it under the react-server condition.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/list-refusal-probe.mts",
);

type Answer = { code: string; extra: Record<string, unknown> | null } | null;
let probed: Promise<Record<string, Answer>>;
function probe() {
  probed ??= run(
    process.execPath,
    ["--import", "tsx", "--conditions=react-server", "--no-warnings", PROBE],
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 60_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

test("a board that moved on is a conflict with its current revision", async () => {
  assert.deepEqual((await probe()).moved, {
    code: "conflict",
    extra: { reason: "board_changed", field: "revision", revision: 7 },
  });
});

test("without a readable revision it is still the same conflict", async () => {
  assert.deepEqual((await probe()).unreadable, {
    code: "conflict",
    extra: { reason: "board_changed", field: "revision" },
  });
});

test("any other serialization failure is not read as one", async () => {
  assert.equal((await probe()).other, null);
});
