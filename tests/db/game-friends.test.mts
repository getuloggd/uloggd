import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { hasDatabase } from "./harness.mts";

/**
 * "Quem você segue" on a game's page lists the people the viewer follows who
 * have the game in their library or reviewed it, and must never show what
 * the viewer could not read on those people's own profiles. These run the
 * reader itself (see the probe) as each kind of reader, with the identity a
 * request's transaction carries, against followed accounts that each stand
 * for one rule: a public library, one for followers, a private library with
 * a public review, a private library with a private review, a block in each
 * direction, a suspension, and a library without the game.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/db/fixtures/game-friends-probe.mts",
);

type Person = {
  username: string;
  shelf: string | null;
  inLibrary: boolean;
  review: string | null;
  quickRating: number | null;
};
type Answer = { total: number; people: Person[] };
type Probe = {
  reviews: { open: string; fans: string; closed: string };
  suspendedLibraryRows: number;
  viewer: Answer;
  viewerFirstTwo: Answer;
  stranger: Answer;
  anon: Answer;
  moderator: Answer;
};

let probed: Promise<Probe> | undefined;
function probe() {
  probed ??= run(
    process.execPath,
    ["--import", "tsx", "--conditions=react-server", "--no-warnings", PROBE],
    { env: process.env, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

test(
  "the viewer sees the follows whose library or review they may read, newest first",
  { skip },
  async () => {
    const { viewer, reviews } = await probe();
    assert.deepEqual(viewer, {
      total: 3,
      people: [
        // Playing, in a library for followers, and a review for followers.
        {
          username: "fans",
          shelf: "PLAYING",
          inLibrary: true,
          review: reviews.fans,
          quickRating: null,
        },
        // A public library and its owner's newest review of the game.
        {
          username: "open",
          shelf: "COMPLETED",
          inLibrary: true,
          review: reviews.open,
          quickRating: 80,
        },
        // A private library leaves only the public review.
        {
          username: "closed",
          shelf: null,
          inLibrary: false,
          review: reviews.closed,
          quickRating: null,
        },
      ],
    });
  },
);

test(
  "blocks either way, suspensions and private libraries keep people out",
  { skip },
  async () => {
    const { viewer, suspendedLibraryRows } = await probe();
    const names = viewer.people.map((person) => person.username);
    for (const hidden of [
      "silent",
      "blocking",
      "blocked",
      "suspended",
      "elsewhere",
    ])
      assert.ok(!names.includes(hidden), `${hidden} must not be listed`);
    // The library policy does not ask about suspensions; the reader does.
    assert.equal(suspendedLibraryRows, 1);
  },
);

test(
  "nobody is listed who is not followed, or for nobody",
  { skip },
  async () => {
    const { stranger, anon } = await probe();
    assert.deepEqual(stranger, { total: 0, people: [] });
    assert.deepEqual(anon, { total: 0, people: [] });
  },
);

test("the limit cuts the list, not the total", { skip }, async () => {
  const { viewerFirstTwo } = await probe();
  assert.equal(viewerFirstTwo.total, 3);
  assert.deepEqual(
    viewerFirstTwo.people.map((person) => person.username),
    ["fans", "open"],
  );
});

test(
  "staff, whom suspensions do not hide from, see the suspended follow",
  { skip },
  async () => {
    const { moderator } = await probe();
    assert.deepEqual(
      moderator.people.map((person) => [person.username, person.shelf]),
      [["suspended", "COMPLETED"]],
    );
  },
);
