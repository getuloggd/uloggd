import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { hasDatabase } from "./harness.mts";

/**
 * API readers against real rows: the profile summary's shelves and its
 * "follows you", the list previews' "most games" order, and a journey's
 * moments and reactions, per session and for the whole run.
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
  journeys: Record<"stranger" | "anon" | "owner", JourneyRead>;
};
/** Sessions and pictures by the names the probe gave them. */
type JourneyRead = {
  moments: Record<string, string[]>;
  counts: Record<string, number>;
  reactions: Record<
    string,
    { like_count: number; liked_by_viewer: boolean; comment_count: number }
  >;
  run: { shots: string[]; total: number };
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

const caps = (from: number, to: number, name = "cap") =>
  Array.from({ length: to - from + 1 }, (_, n) => `${name}${from + n}`);

test(
  "a session's moments are only the pictures the reader may see, and so is its count",
  { skip },
  async () => {
    const { journeys } = await probe();
    // A PRIVATE, a FOLLOWERS-only, a deleted and a blocked author's picture,
    // all claimed by a PUBLIC session: a stranger sees only the public one,
    // and the count says one.
    assert.deepEqual(journeys.stranger.moments.seen, ["shared"]);
    assert.equal(journeys.stranger.counts.seen, 1);
    // Nobody signed in has blocked nobody: the other author's public
    // picture is there, the rest are not.
    assert.deepEqual(journeys.anon.moments.seen, ["shared", "blocked"]);
    assert.equal(journeys.anon.counts.seen, 2);
    // The author sees their own private and followers' pictures, never a
    // deleted one.
    assert.deepEqual(journeys.owner.moments.seen, [
      "shared",
      "private",
      "followers",
      "blocked",
    ]);
    assert.equal(journeys.owner.counts.seen, 4);
  },
);

test(
  "a session's moments stop at twelve, and its count does not",
  { skip },
  async () => {
    const { journeys } = await probe();
    assert.deepEqual(journeys.stranger.moments.capped, caps(1, 12));
    assert.equal(journeys.stranger.counts.capped, 13);
    // A session after it on the page still has its own: the cap is per
    // session, not one for the page that the first session used up.
    assert.deepEqual(journeys.stranger.moments.more, [
      "shared",
      ...caps(1, 11, "more"),
    ]);
    assert.equal(journeys.stranger.counts.more, 13);
  },
);

test(
  "a picture claimed twice by one session is one moment, counted once",
  { skip },
  async () => {
    const { journeys } = await probe();
    assert.deepEqual(journeys.stranger.moments.twice, ["again"]);
    assert.equal(journeys.stranger.counts.twice, 1);
  },
);

test(
  "a session with no moment the reader may see is absent from moments and counts, never in reactions",
  { skip },
  async () => {
    const { journeys } = await probe();
    for (const name of ["unseen", "bare"]) {
      assert.ok(!(name in journeys.stranger.moments), name);
      assert.ok(!(name in journeys.stranger.counts), name);
    }
    assert.deepEqual(journeys.owner.moments.unseen, ["onlyPrivate"]);
    // Every session has its reactions, the reader's own like among them.
    assert.deepEqual(Object.keys(journeys.stranger.reactions).sort(), [
      "bare",
      "capped",
      "more",
      "seen",
      "twice",
      "unseen",
    ]);
    assert.deepEqual(journeys.stranger.reactions.seen, {
      like_count: 1,
      liked_by_viewer: true,
      comment_count: 0,
    });
    assert.equal(journeys.anon.reactions.seen.liked_by_viewer, false);
    assert.deepEqual(journeys.stranger.reactions.bare, {
      like_count: 0,
      liked_by_viewer: false,
      comment_count: 0,
    });
  },
);

test(
  "the run's moments are its first 24 in the order taken, each once, and its total is everything the reader may see",
  { skip },
  async () => {
    const { journeys } = await probe();
    // "shared" is claimed by two sessions and "again" twice by one: each is
    // one moment of the run, at its first claim.
    assert.deepEqual(journeys.stranger.run.shots, [
      "shared",
      ...caps(1, 13),
      "again",
      ...caps(1, 9, "more"),
    ]);
    assert.equal(journeys.stranger.run.total, 27);
    assert.equal(journeys.anon.run.total, 28);
    assert.deepEqual(journeys.anon.run.shots.slice(0, 2), [
      "shared",
      "blocked",
    ]);
    // The author's own private and followers' pictures, on any session.
    assert.equal(journeys.owner.run.total, 31);
    assert.equal(journeys.owner.run.shots.length, 24);
  },
);
