import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { hasDatabase } from "./harness.mts";

/**
 * The search's viewer filters ("Jogados", "Na biblioteca", "Não jogados",
 * hiding ignored games) read the asker's own shelves, and only theirs.
 *
 * `user_games` is readable by anyone when a library is public, and by
 * followers when it is for followers, so RLS alone would let a reader that
 * took a profile id hand one person's shelves to another. The reader takes
 * none: it answers for the transaction's identity. These run the reader
 * itself (see the probe) as each kind of reader, with the identity a
 * request's transaction carries.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/db/fixtures/viewer-game-sets-probe.mts",
);

type Sets = {
  played: number[];
  library: number[];
  wishlist: number[];
  ignored: number[];
};
type Probe = Record<
  | "owner"
  | "stranger"
  | "moderator"
  | "newcomer"
  | "anon"
  | "follower"
  | "ownerBlocking"
  | "strangerBlocked"
  | "ownerSuspended"
  | "moderatorOfSuspended",
  Sets
> & { strangerReadsOwner: number; followerReadsOwner: number };

let probed: Promise<Probe> | undefined;
function probe() {
  probed ??= run(
    process.execPath,
    ["--import", "tsx", "--conditions=react-server", "--no-warnings", PROBE],
    { env: process.env, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

const NOTHING: Sets = { played: [], library: [], wishlist: [], ignored: [] };
// The owner's shelves as the library page filters them: COMPLETED is played
// (9802 is being played again, and still counts); the paused, dropped and
// in-progress games are in the library only; a WISHLIST status and a
// wishlist flag over a backlog are both wished for. Ascending, whatever order
// they were added in.
const OWNER: Sets = {
  played: [9801, 9802],
  library: [9801, 9802, 9803, 9804, 9805, 9806, 9807, 9808],
  wishlist: [9805, 9807],
  ignored: [9901, 9902],
};
const STRANGER: Sets = {
  played: [9811],
  library: [9811],
  wishlist: [],
  ignored: [9911],
};

test(
  "a viewer reads their own shelves, as the library page counts them",
  { skip },
  async () => {
    const answers = await probe();
    assert.deepEqual(answers.owner, OWNER);
    assert.deepEqual(
      answers.newcomer,
      NOTHING,
      "an empty library is four empty sets",
    );
  },
);

test(
  "somebody who may read a library still gets only their own shelves",
  { skip },
  async () => {
    const answers = await probe();
    // The precondition that makes the rule matter: RLS lets them read it.
    assert.equal(
      answers.strangerReadsOwner,
      8,
      "the public library is readable",
    );
    assert.equal(
      answers.followerReadsOwner,
      8,
      "the followers-only library is readable by a follower",
    );
    assert.deepEqual(answers.stranger, STRANGER);
    assert.deepEqual(answers.follower, NOTHING);
  },
);

test("anonymous readers and staff get no one's shelves", { skip }, async () => {
  const answers = await probe();
  assert.deepEqual(answers.anon, NOTHING);
  assert.deepEqual(answers.moderator, NOTHING, "staff reads its own, empty");
  assert.deepEqual(
    answers.moderatorOfSuspended,
    NOTHING,
    "and a suspension does not hand staff the suspended account's",
  );
});

test(
  "blocks and suspensions leave one's own shelves alone",
  { skip },
  async () => {
    const answers = await probe();
    assert.deepEqual(answers.ownerBlocking, OWNER, "the one who blocked");
    assert.deepEqual(answers.strangerBlocked, STRANGER, "the one blocked");
    assert.deepEqual(answers.ownerSuspended, OWNER, "a suspended account");
  },
);
