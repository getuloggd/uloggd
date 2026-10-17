import assert from "node:assert/strict";
import test from "node:test";
import { backfillScreenshotThumbnails } from "@/server/media/screenshot-thumbnail-backfill.ts";
import type { ScreenshotThumbnail } from "@/server/media/screenshot-thumbnail.ts";
import { InvalidUserImageError } from "@/server/media/user-image.ts";

/**
 * The backfill's control flow against a database that only records what it
 * is asked (tests/db/screenshot-thumbnail-backfill.test.mts runs it against
 * the real functions). What matters: a dry run writes nothing; every lease
 * ends in a stored thumbnail, a removed upload or a recorded failure; a
 * picture that cannot decode is given up at once; and a stop gives the
 * rest of the batch back instead of leaving it leased.
 */
type Call = { sql: string; values: unknown[] };

const OWNER = "11111111-1111-4111-8111-111111111111";
const lease = (n: number) => ({
  screenshot_id: `shot-${n}`,
  profile_id: OWNER,
  image_url: `screenshots/${OWNER}/picture-${n}.avif`,
  lease_token: `token-${n}`,
  attempts: 1,
});

const thumbnail: ScreenshotThumbnail = {
  buffer: Buffer.from("thumb"),
  extension: "webp",
  contentType: "image/webp",
  width: 640,
  height: 360,
  optimizedBytes: 5,
};

function harness({
  batches,
  complete = () => true,
}: {
  batches: ReturnType<typeof lease>[][];
  complete?: (values: unknown[]) => boolean | Error;
}) {
  const calls: Call[] = [];
  const removed: string[] = [];
  const uploaded: string[] = [];
  let uploads = 0;
  const db = {
    query: async (sql: string, values: unknown[] = []) => {
      calls.push({ sql, values });
      if (sql.includes("screenshot_thumbnail_backlog"))
        return { rows: [{ missing: "7", held: "1", given_up: "2" }] };
      if (sql.includes("claim_screenshot_thumbnails"))
        return { rows: batches.shift() ?? [] };
      if (sql.includes("complete_screenshot_thumbnail")) {
        const answer = complete(values);
        if (answer instanceof Error) throw answer;
        return { rows: [{ ok: answer }] };
      }
      if (sql.includes("fail_screenshot_thumbnail"))
        return { rows: [{ ok: true }] };
      throw new Error(`unexpected statement: ${sql}`);
    },
  };
  return {
    calls,
    removed,
    uploaded,
    edges: {
      db,
      download: async (reference: string) => Buffer.from(reference),
      make: async () => thumbnail,
      upload: async (image: ScreenshotThumbnail, owner: string) => {
        assert.equal(image, thumbnail);
        const key = `screenshots/${owner}/thumb-${++uploads}.webp`;
        uploaded.push(key);
        return { key };
      },
      remove: async (key: string, owner: string) => {
        assert.equal(owner, OWNER);
        removed.push(key);
      },
      log: () => {},
    },
  };
}

const named = (calls: Call[], fn: string) =>
  calls.filter((call) => call.sql.includes(fn));

test("a dry run reads what is left and writes nothing", async () => {
  const run = harness({ batches: [[lease(1)]] });
  const summary = await backfillScreenshotThumbnails(run.edges, {
    dryRun: true,
  });
  assert.deepEqual(summary, {
    dryRun: true,
    claimed: 0,
    stored: 0,
    skipped: 0,
    failed: 0,
    stopped: false,
    backlog: { missing: 7, held: 1, givenUp: 2 },
  });
  assert.deepEqual(
    run.calls.map((call) => call.sql),
    [
      "select missing, held, given_up from private.screenshot_thumbnail_backlog()",
    ],
  );
  assert.deepEqual(run.uploaded, []);
});

test("each leased capture gets its thumbnail, stored under its lease and picture", async () => {
  const run = harness({ batches: [[lease(1), lease(2)], [lease(3)]] });
  const summary = await backfillScreenshotThumbnails(run.edges, { batch: 2 });
  assert.equal(summary.claimed, 3);
  assert.equal(summary.stored, 3);
  assert.equal(summary.failed, 0);
  // Claims until one comes back empty, with the batch and the lease asked.
  assert.deepEqual(
    named(run.calls, "claim_screenshot_thumbnails").map((call) => call.values),
    [
      [2, 300],
      [2, 300],
      [2, 300],
    ],
  );
  assert.deepEqual(
    named(run.calls, "complete_screenshot_thumbnail")[0].values,
    [
      "shot-1",
      "token-1",
      `screenshots/${OWNER}/picture-1.avif`,
      `screenshots/${OWNER}/thumb-1.webp`,
      640,
      360,
    ],
  );
  assert.deepEqual(run.removed, []);
  assert.deepEqual(summary.backlog, { missing: 7, held: 1, givenUp: 2 });
});

test("a capture that changed or was taken over keeps nothing of this run", async () => {
  const run = harness({ batches: [[lease(1)]], complete: () => false });
  const summary = await backfillScreenshotThumbnails(run.edges);
  assert.equal(summary.skipped, 1);
  assert.deepEqual(run.removed, run.uploaded);
  assert.equal(named(run.calls, "fail_screenshot_thumbnail").length, 0);
});

test("each failure gives the lease back with its own code", async () => {
  const cases: {
    name: string;
    change: (edges: ReturnType<typeof harness>["edges"]) => void;
    complete?: () => boolean | Error;
    code: string;
    permanent: boolean;
    removes: boolean;
  }[] = [
    {
      name: "download",
      change: (edges) => {
        edges.download = async () => {
          throw new Error("image unavailable or too large");
        };
      },
      code: "download_failed",
      permanent: false,
      removes: false,
    },
    {
      name: "undecodable picture",
      change: (edges) => {
        edges.make = async () => {
          throw new InvalidUserImageError("image could not be decoded");
        };
      },
      code: "undecodable",
      permanent: true,
      removes: false,
    },
    {
      name: "anything else while processing",
      change: (edges) => {
        edges.make = async () => {
          throw new Error("image processing queue is full");
        };
      },
      code: "process_failed",
      permanent: false,
      removes: false,
    },
    {
      name: "storage",
      change: (edges) => {
        edges.upload = async () => {
          throw new Error("SlowDown");
        };
      },
      code: "upload_failed",
      permanent: false,
      removes: false,
    },
    {
      name: "a key the column refuses",
      change: () => {},
      complete: () =>
        Object.assign(new Error("check violation"), { code: "23514" }),
      code: "invalid_key",
      permanent: false,
      removes: true,
    },
    {
      name: "the store itself",
      change: () => {},
      complete: () => new Error("connection reset"),
      code: "store_failed",
      permanent: false,
      removes: true,
    },
  ];
  for (const failure of cases) {
    const run = harness({ batches: [[lease(1)]], complete: failure.complete });
    failure.change(run.edges);
    const summary = await backfillScreenshotThumbnails(run.edges);
    assert.equal(summary.failed, 1, failure.name);
    assert.deepEqual(
      named(run.calls, "fail_screenshot_thumbnail").map((call) => call.values),
      [["shot-1", "token-1", failure.code, failure.permanent]],
      failure.name,
    );
    assert.deepEqual(
      run.removed,
      failure.removes ? run.uploaded : [],
      `${failure.name}: an upload no row points at is removed`,
    );
  }
});

test("a run claims no more than its limit", async () => {
  const run = harness({
    batches: [[lease(1), lease(2)], [lease(3)], [lease(4)]],
  });
  const summary = await backfillScreenshotThumbnails(run.edges, {
    batch: 2,
    limit: 3,
  });
  assert.equal(summary.claimed, 3);
  assert.deepEqual(
    named(run.calls, "claim_screenshot_thumbnails").map(
      (call) => call.values[0],
    ),
    [2, 1],
  );
});

test("a stop finishes the capture in hand and gives the rest back", async () => {
  let stop = false;
  const run = harness({
    batches: [[lease(1), lease(2), lease(3)], [lease(4)]],
  });
  run.edges.make = async () => {
    stop = true;
    return thumbnail;
  };
  const summary = await backfillScreenshotThumbnails(run.edges, {
    stopRequested: () => stop,
  });
  assert.equal(summary.stopped, true);
  assert.equal(summary.stored, 1);
  assert.deepEqual(
    named(run.calls, "fail_screenshot_thumbnail").map((call) => call.values),
    [
      ["shot-2", "token-2", "stopped", false],
      ["shot-3", "token-3", "stopped", false],
    ],
  );
  assert.equal(
    named(run.calls, "claim_screenshot_thumbnails").length,
    1,
    "claimed again after a stop",
  );
});
