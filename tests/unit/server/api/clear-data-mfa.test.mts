import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * Clearing data, from a session that still owes its second factor.
 *
 * The proxy sends pages to the code step and never `/api`, and the presence
 * check counts a fresh sign-in as proof for an account without a password. So
 * an OAuth sign-in by somebody who holds the provider account but not the
 * authenticator used to reach `erase_account_data`, which then cleared every
 * table the database does not guard with its own two-factor trigger. The route
 * now refuses that session first, as `DELETE /api/account` does. The route runs
 * for real in a child process (see the probe), with Better Auth and the
 * database replaced.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/clear-data-mfa-probe.mts",
);

type Answer = {
  status: number;
  body: { data?: unknown; error?: Record<string, unknown> };
  calls: { profileId: string | null; mfaVerified: boolean; sql: string }[];
  sessionReads: number;
};
type Probe = {
  profile: string;
  answers: Record<"owed" | "legacy" | "verified" | "plain" | "key", Answer>;
};

let probed: Promise<Probe> | undefined;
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

test("a session that owes its second factor clears nothing", async () => {
  const { owed, legacy } = (await probe()).answers;
  for (const answer of [owed, legacy]) {
    assert.equal(answer.status, 403, JSON.stringify(answer.body));
    assert.deepEqual(answer.body, {
      error: {
        code: "forbidden",
        message: "Complete two-factor verification to continue.",
        reason: "mfa_required",
      },
    });
    assert.deepEqual(answer.calls, [], "erase_account_data never ran");
  }
});

test("a verified session, or one with no second factor, clears as before", async () => {
  const { profile, answers } = await probe();
  for (const [answer, mfaVerified] of [
    [answers.verified, true],
    [answers.plain, false],
  ] as const) {
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.deepEqual(answer.body, { data: { category: "views", removed: 3 } });
    assert.deepEqual(answer.calls, [
      {
        profileId: profile,
        mfaVerified,
        sql: "select public.erase_account_data(category => $1) as removed",
      },
    ]);
  }
});

test("a key is still refused as a key, before any session is read", async () => {
  const { key } = (await probe()).answers;
  assert.equal(key.status, 403);
  assert.deepEqual(key.body, {
    error: {
      code: "forbidden",
      message: "This is only reachable while signed in, never with a key.",
    },
  });
  assert.equal(key.sessionReads, 0);
  assert.deepEqual(key.calls, []);
});
