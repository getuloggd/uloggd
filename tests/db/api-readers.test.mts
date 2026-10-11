import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { hasDatabase } from "./harness.mts";

/**
 * Two API readers against real rows: the profile summary's shelves and its
 * "follows you", and the list previews' "most games" order.
 *
 * The readers are the route's own code, run in a child process (see the
 * probe) because they are marked `server-only`. Everything happens inside one
 * transaction the probe rolls back.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/db/fixtures/api-readers-probe.mts",
);

type Summary = Record<string, number | boolean>;
type Page = { ids: string[]; counts: number[]; matching: number };
type Probe = {
  summaries: Record<
    "viewer" | "anon" | "owner" | "viewerOfPrivate" | "ownerOfPrivate",
    Summary
  >;
  lists: {
    bySize: Page;
    bySizeAnon: Page;
    bySizePages: Page[];
    recent: Page;
    recentBefore: Page;
  };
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
    { env: process.env, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

const shelves = (summary: Summary) => ({
  library: summary.library,
  played: summary.played,
  playing: summary.playing,
  backlog: summary.backlog,
  wishlist: summary.wishlist,
});

test(
  "the summary counts each shelf the way the library page filters it",
  { skip },
  async () => {
    const { summaries } = await probe();
    // Only COMPLETED is played, the "Jogados" shelf the metric links to
    // (ON_HOLD and DROPPED have shelves of their own); the DROPPED row with
    // its flag on is playing; the PLAYING status with its flag off is
    // neither; the unclassified BACKLOG row is not backlog; WISHLIST by flag
    // or by status.
    const full = { library: 8, played: 1, playing: 1, backlog: 1, wishlist: 2 };
    assert.deepEqual(shelves(summaries.owner), full);
    assert.deepEqual(shelves(summaries.viewer), full);
    assert.deepEqual(shelves(summaries.anon), full);
  },
);

test(
  "a library the reader may not see counts nothing on any shelf",
  { skip },
  async () => {
    const { summaries } = await probe();
    assert.deepEqual(shelves(summaries.viewerOfPrivate), {
      library: 0,
      played: 0,
      playing: 0,
      backlog: 0,
      wishlist: 0,
    });
    assert.deepEqual(
      shelves(summaries.ownerOfPrivate),
      shelves(summaries.owner),
    );
  },
);

test(
  "follows_viewer is the profile following the reader, never anyone else",
  { skip },
  async () => {
    const { summaries } = await probe();
    assert.equal(summaries.viewer.follows_viewer, true);
    assert.equal(summaries.viewer.viewer_follows, false);
    assert.equal(summaries.anon.follows_viewer, false, "nobody is signed in");
    assert.equal(
      summaries.owner.follows_viewer,
      false,
      "nobody follows themselves",
    );
  },
);

test(
  "most games first is the cards' own count, ties broken by the latest change",
  { skip },
  async () => {
    const { lists } = await probe();
    const order = ["big", "board", "smallLater", "small", "empty"];
    assert.deepEqual(lists.bySize.ids, order);
    // The tier list counts the two ranked games still in the library, as its
    // card does, not the four rows on its board.
    assert.deepEqual(lists.bySize.counts, [3, 2, 1, 1, 0]);
    assert.deepEqual(lists.bySizeAnon.ids, order);
    assert.equal(lists.bySize.matching, 5);
  },
);

test(
  "most games first holds across pages, so page one is the biggest lists",
  { skip },
  async () => {
    const { lists } = await probe();
    assert.deepEqual(
      lists.bySizePages.map((page) => page.ids),
      [["big", "board"], ["smallLater", "small"], ["empty"]],
    );
  },
);

test(
  "the recent order and its before cursor are unchanged",
  { skip },
  async () => {
    const { lists } = await probe();
    assert.deepEqual(lists.recent.ids, [
      "empty",
      "smallLater",
      "small",
      "board",
      "big",
    ]);
    assert.deepEqual(lists.recentBefore.ids, ["board", "big"]);
  },
);
