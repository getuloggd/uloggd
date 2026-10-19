import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

/**
 * The signed-in shortcuts (`/library`, `/lists`, `/reviews`, `/gallery`,
 * `/wallet`, `/awards`) read the viewer's username through `ownUsername`.
 * They used to treat any failed `/me` as signed out and send the visitor to
 * /login?next=<the shortcut>; the proxy sends a signed-in visit to /login on
 * to its next, so a session whose `/me` failed bounced between the two until
 * the browser gave up.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/auth/fixtures/own-username-probe.mts",
);

async function probe(scenario: string) {
  const { stdout } = await run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
      scenario,
    ],
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 60_000 },
  );
  return JSON.parse(stdout.trim().split("\n").pop()!) as Record<
    string,
    string | null
  >;
}

test("a visitor with no session is sent to sign in, and back here after", async () => {
  assert.deepEqual(await probe("signed-out"), {
    redirect: "/pt-BR/login?next=%2Fpt-BR%2Flibrary",
  });
});

test("a session whose /me failed is never sent to sign in", async () => {
  assert.deepEqual(await probe("session-without-me"), { threw: "me failed" });
});

test("an account without a username finishes onboarding first", async () => {
  assert.deepEqual(await probe("no-username"), {
    redirect: "/pt-BR/onboarding/username",
  });
});

test("an account with a username gets it", async () => {
  assert.deepEqual(await probe("ok"), { username: "ana" });
});
