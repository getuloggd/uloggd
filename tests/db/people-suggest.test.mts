import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { hasDatabase } from "./harness.mts";

/**
 * The `@` suggestions (`GET /api/people/suggest`) against real rows: who is
 * offered, who never is, and in what order.
 *
 * The reader is the route's own code, run in a child process (see the probe)
 * because it is marked `server-only`, as the signed-in viewer. Everything
 * happens inside one transaction the probe rolls back.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/db/fixtures/people-suggest-probe.mts",
);

type Probe = { answers: Record<string, string[]> };

let probed: Promise<Probe> | undefined;
function probe() {
  probed ??= run(
    process.execPath,
    ["--import", "tsx", "--conditions=react-server", "--no-warnings", PROBE],
    { env: process.env, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

const STRANGERS = ["a1", "_u", "m1", "m2", "m3", "m4", "m5", "m6"].map(
  (name) => `stranger${name}`,
);

test(
  "the exact name, then whom the viewer follows, then verified, then the shortest, eight at most",
  { skip },
  async () => {
    const { prefix, upper } = (await probe()).answers;
    assert.equal(prefix.length, 8, JSON.stringify(prefix));
    // Within the people the viewer follows, a username match comes before a
    // display name match.
    assert.deepEqual(prefix.slice(0, 4), [
      "exact",
      "followedByUsername",
      "followedByName",
      "verified",
    ]);
    // Then the shortest of the strangers' usernames; which four of the eight
    // is the collation's alphabet.
    for (const one of prefix.slice(4))
      assert.ok(STRANGERS.includes(one), `${one} is not a short stranger`);
    assert.deepEqual(upper, prefix, "case does not matter");
  },
);

test(
  "a suspended account is never offered, and one whose suspension ended is",
  { skip },
  async () => {
    const { suspension, expired } = (await probe()).answers;
    assert.deepEqual(suspension, ["besideSuspended"]);
    assert.deepEqual(expired, ["expiredSuspension"]);
  },
);

test(
  "a block hides the two accounts from each other, whoever blocked",
  { skip },
  async () => {
    assert.deepEqual((await probe()).answers.blocks, ["besideBlocked"]);
  },
);

test(
  "an underscore typed is an underscore, not any character",
  { skip },
  async () => {
    assert.deepEqual((await probe()).answers.underscore, ["stranger_u"]);
  },
);

test(
  "a display name matches from its start or from any word's, never mid-word",
  { skip },
  async () => {
    assert.deepEqual((await probe()).answers.names, [
      "followedByDisplay",
      "strangerByUsername",
      "strangerByWord",
    ]);
  },
);
