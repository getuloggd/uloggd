import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { PRESENCE_ATTEMPTS } from "@/server/api/presence-rules";

/**
 * Checking the password before settings spends a code.
 *
 * Turning two-factor off and making new recovery codes go to Better Auth,
 * whose endpoints read only the password; settings checked the code itself
 * first (verify-totp or verify-backup-code), which writes a recovery code
 * off, so a mistyped password cost a code. Settings now asks
 * `POST /api/account/presence` first: the presence check with nothing done
 * after it. The route runs for real in a child process (see the probe), with
 * Better Auth and the pool replaced.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/presence-check-probe.mts",
);

type Call = { client: number; sql: string; values: unknown[] };
type Answer = {
  status: number;
  body: Record<string, unknown>;
  calls: Call[];
  reached: string[];
};
type Probe = {
  profile: string;
  answers: Record<
    "right" | "wrong" | "exhausted" | "missing" | "owed" | "code" | "elsewhere",
    Answer
  >;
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

const LOCK =
  /^select pg_advisory_xact_lock\(hashtextextended\('presence:' \|\| \$1, 0\)\)$/;

/** The statements of one request: one transaction, the lock, the claim. */
function spentOneTry(answer: Answer, profile: string) {
  const sql = answer.calls.map((call) => call.sql);
  assert.equal(new Set(answer.calls.map((call) => call.client)).size, 1);
  assert.ok(!answer.calls.some((call) => call.client === 0));
  assert.match(sql[0], /^begin;/);
  assert.match(sql[1], LOCK);
  assert.match(sql[2], /public\.claim_api_rate_limit\(/);
  assert.equal(sql[3], "commit");
  assert.equal(sql.length, 4, "nothing else ran: " + JSON.stringify(sql));
  assert.deepEqual(answer.calls[1].values, [profile]);
  assert.deepEqual(answer.calls[2].values, [
    profile,
    PRESENCE_ATTEMPTS.allowance,
    PRESENCE_ATTEMPTS.window,
  ]);
}

test("the right password is confirmed, and changes nothing", async () => {
  const { profile, answers } = await probe();
  const { right } = answers;
  assert.equal(right.status, 200, JSON.stringify(right.body));
  assert.deepEqual(right.body, { confirmed: true });
  spentOneTry(right, profile);
  // Reads and the check, nothing that writes: no disable, no new codes, no
  // code verified.
  assert.deepEqual(right.reached, [
    "getSession",
    "getSession",
    "listUserAccounts",
    "verifyPassword",
  ]);
});

test("a wrong password is refused by name, and counts as a try", async () => {
  const { profile, answers } = await probe();
  const { wrong } = answers;
  assert.equal(wrong.status, 403);
  assert.deepEqual(wrong.body, { error: "password_incorrect" });
  spentOneTry(wrong, profile);
  assert.equal(wrong.reached.at(-1), "verifyPassword");
  assert.equal(
    wrong.reached.filter((method) => method === "verifyPassword").length,
    1,
  );
});

test("out of tries, it says how long to wait and checks nothing", async () => {
  const { answers } = await probe();
  const { exhausted } = answers;
  assert.equal(exhausted.status, 429);
  assert.equal(exhausted.body.error, "too_many_attempts");
  assert.ok(Number(exhausted.body.retry_after) > 0);
  assert.ok(!exhausted.reached.includes("verifyPassword"));
  assert.equal(exhausted.calls.at(-1)?.sql, "commit");
});

test("no password sent is asked for, without spending a try", async () => {
  const { answers } = await probe();
  const { missing } = answers;
  assert.equal(missing.status, 403);
  assert.deepEqual(missing.body, { error: "password_required" });
  assert.deepEqual(missing.calls, []);
  assert.ok(!missing.reached.includes("verifyPassword"));
});

test("a session that still owes its second factor is refused before anything", async () => {
  const { answers } = await probe();
  const { owed } = answers;
  assert.equal(owed.status, 403);
  assert.deepEqual(owed.body, { error: "mfa_required" });
  assert.deepEqual(owed.calls, [], "a try was spent");
  assert.deepEqual(owed.reached, ["getSession"]);
});

test("a code in the body is never checked, so none is spent", async () => {
  const { answers } = await probe();
  const { code } = answers;
  // No password and a session past the window: the recent sign-in rule
  // answers, as it would for clearing data, and asks to sign in again.
  assert.equal(code.status, 403);
  assert.deepEqual(code.body, {
    error: "reauthentication_required",
    second_factor: true,
  });
  assert.deepEqual(code.calls, []);
  for (const method of ["verifyBackupCode", "verifyTOTP", "verifyPassword"])
    assert.ok(!code.reached.includes(method), `${method} was reached`);
});

test("another site cannot ask", async () => {
  const { answers } = await probe();
  const { elsewhere } = answers;
  assert.equal(elsewhere.status, 403);
  assert.deepEqual(elsewhere.body, { error: "invalid_origin" });
  assert.deepEqual(elsewhere.calls, []);
  assert.deepEqual(elsewhere.reached, []);
});
