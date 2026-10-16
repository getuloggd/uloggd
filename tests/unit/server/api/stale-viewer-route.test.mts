import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * The stale-tab check on a site route outside v1, run for real (see the
 * probe): two staff accounts in one browser, the console open as A in one
 * tab, B made active in another. A decision from the first tab used to run
 * as B; it is refused before the action, and the page offers the reload.
 * Every other such route makes the same check
 * (`tests/unit/shared/api/viewer-fetch.test.mts` reads them all).
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/api/fixtures/stale-viewer-probe.mts",
);

type Answer = {
  status: number;
  body: { ok?: boolean; error?: string } | null;
  ranAs: string | null;
};

let probed: Promise<Record<string, Answer>>;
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
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!).answers);
  return probed;
}

const A = "00000000-0000-4000-8000-00000000000a";

test("a staff decision from a tab showing another account is refused before it runs", async () => {
  const { stale } = await probe();
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body, { error: "account_changed" });
  assert.equal(stale.ranAs, null);
});

test("the account the page shows, or a request naming nobody, decides as before", async () => {
  const { asShown, unnamed } = await probe();
  for (const answer of [asShown, unnamed]) {
    assert.equal(answer.status, 200);
    assert.equal(answer.body?.ok, true);
    assert.equal(answer.ranAs, A);
  }
});
