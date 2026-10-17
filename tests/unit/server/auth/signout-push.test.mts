import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  browserKeeps,
  throughNextMerge,
} from "./fixtures/next-cookie-merge.mts";

/**
 * Signing out stops this browser's pushes for the accounts that leave it,
 * when the sign-out says which browser it is (its push endpoint, which
 * `useSignOut` sends). Each account's row is removed in a transaction of its
 * own, as that account. A plain form, the previous build or anything that is
 * not a push endpoint changes nothing about push. Run for real in a child
 * process (see the probe).
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/auth/fixtures/signout-push-probe.mts",
);

type Answer = {
  status: number;
  location: string | null;
  setCookies: string[];
  reached: string[];
  deletes: { role: string; profileId: string; values: unknown[] }[];
};
type Probed = {
  answers: Record<string, Answer>;
  a: string;
  b: string;
  endpoint: string;
};

let probed: Promise<Probed>;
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

test("signing out of every account forgets this browser for each of them", async () => {
  const { answers, a, b, endpoint } = await probe();
  const every = answers.everyWithPush;
  assert.equal(every.status, 303);
  assert.equal(every.location, "https://uloggd.com/en/login");
  // Who was in the browser is read before the sign-out deletes them.
  assert.deepEqual(every.reached, ["list", "signOut"]);
  assert.deepEqual(every.deletes, [
    { role: "uloggd_authenticated", profileId: a, values: [endpoint, a] },
    { role: "uloggd_authenticated", profileId: b, values: [endpoint, b] },
  ]);
});

test("signing out of the current account forgets this browser for it alone", async () => {
  const { answers, a, endpoint } = await probe();
  const current = answers.currentWithPush;
  assert.equal(current.status, 303);
  assert.deepEqual(current.reached, ["leave"]);
  assert.deepEqual(current.deletes, [
    { role: "uloggd_authenticated", profileId: a, values: [endpoint, a] },
  ]);
});

test("without a push endpoint, signing out is what it was", async () => {
  const { answers } = await probe();
  assert.deepEqual(answers.everyWithout.reached, ["signOut"]);
  assert.deepEqual(answers.currentForm.reached, ["leave"]);
  for (const name of [
    "everyWithout",
    "everyInsecure",
    "everyJson",
    "currentForm",
  ]) {
    assert.equal(answers[name].status, 303, name);
    assert.deepEqual(answers[name].deletes, [], name);
  }
});

test("signing out leaves no cookie behind, once Next has sent the answer", async () => {
  // Better Auth's bare Max-Age=0 came out of Next's merge as an empty
  // cookie the browser kept (`src/server/auth/route-cookies.ts`).
  const { answers } = await probe();
  const sent = throughNextMerge(answers.everyWithout.setCookies);
  assert.deepEqual(
    browserKeeps(
      [
        "uloggd.session_token",
        "uloggd.session_token_multi-abc",
        "uloggd-active",
        "uloggd-onboarded",
      ],
      sent,
    ),
    [],
  );
});
