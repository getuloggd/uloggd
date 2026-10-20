import assert from "node:assert/strict";
import test from "node:test";
import {
  newGalleryItem,
  type GalleryItem,
  type GalleryItemStatus,
} from "@/features/screenshots/components/gallery-upload-model.ts";
import {
  CLIP_COMPRESS_SHARE,
  NEAR_END_SECONDS,
  PROCESSING_SHARE,
  QUIET_AFTER_MS,
  STABLE_AFTER_MS,
  batchProgress,
  compressFraction,
  estimateStable,
  itemProgress,
  nearEnd,
  sampleEstimate,
  startEstimate,
  transferQuiet,
  type GalleryTransfer,
  type RateEstimate,
} from "@/features/screenshots/upload/upload-progress.ts";

/**
 * The upload queue's numbers, replayed without a browser: one bar per item
 * across its phases, the batch's bar and bytes, the rate and time left with
 * their smoothing and the rule for when they are shown, and the last
 * stretch.
 */

const MB = 1024 * 1024;
const file = (name: string, type: string) =>
  new File([new Uint8Array(8)], name, { type });
const shot = (status: GalleryItemStatus = { phase: "ready" }): GalleryItem => ({
  ...newGalleryItem(file("a.png", "image/png"), "shot", "blob:a"),
  status,
});
const clip = (status: GalleryItemStatus = { phase: "ready" }): GalleryItem => ({
  ...newGalleryItem(file("a.webm", "video/webm"), "clip", "blob:c"),
  status,
});
const encodedClip = (
  status: GalleryItemStatus,
  bytes: number,
): GalleryItem => ({
  ...clip(status),
  encoded: {
    result: {
      blob: new Blob([new Uint8Array(bytes)], { type: "video/webm" }),
      container: "webm",
      videoCodec: "vp9",
      audioCodec: null,
      width: 1280,
      height: 720,
      durationMs: 3000,
      frameRate: 30,
      posterMs: 1500,
      attempts: 1,
      elapsedMs: 900,
    },
    signature: "0-3000-sound",
    posterMs: 1500,
  },
});

/** Feeds a steady transfer: `rate` bytes a second, sampled every `every` ms. */
function steady(
  total: number,
  rate: number,
  until: number,
  every = 300,
  from = 0,
): RateEstimate {
  let estimate = startEstimate(from, 0);
  for (let at = from + every; at <= until; at += every)
    estimate = sampleEstimate(
      estimate,
      at,
      Math.min(total, ((at - from) / 1000) * rate),
      total,
    );
  return estimate;
}

const transfer = (
  loaded: number,
  total: number,
  estimate = startEstimate(0, loaded),
  processing = false,
): GalleryTransfer => ({ loaded, total, processing, estimate });

test("a clip's compression fills the first half of its bar, never going back", () => {
  assert.equal(compressFraction("reading", 0.7), 0);
  assert.equal(compressFraction("encoding", 0), 0);
  assert.ok(compressFraction("encoding", 1) < 1);
  // A second pass fills what is left, from where the first ended.
  assert.equal(
    compressFraction("shrinking", 0),
    compressFraction("encoding", 1),
  );
  assert.equal(compressFraction("switching", 1), 1);
  assert.equal(compressFraction("checking", 0), 1);
  assert.equal(compressFraction("encoding", Number.NaN), 0);

  const half = itemProgress(
    clip({ phase: "compressing", state: "encoding", progress: 0.5 }),
  );
  assert.equal(half.stage, "compressing");
  assert.ok(half.fraction! > 0 && half.fraction! < CLIP_COMPRESS_SHARE);
  // The encoder starting its own count over for a second pass: the peak
  // the queue kept holds the bar where it was.
  const peak = compressFraction("encoding", 0.9);
  const second = itemProgress(
    clip({ phase: "compressing", state: "switching", progress: 0 }),
    null,
    0.99,
  );
  assert.ok(second.fraction! >= CLIP_COMPRESS_SHARE * peak);
});

test("sending fills the rest of a clip's bar and all of a shot's; the server's work has no number", () => {
  const sendingClip = itemProgress(
    clip({ phase: "sending", progress: 50 }),
    transfer(3 * MB, 6 * MB),
  );
  assert.equal(sendingClip.stage, "sending");
  assert.equal(sendingClip.fraction, CLIP_COMPRESS_SHARE + 0.25);
  assert.equal(sendingClip.loaded, 3 * MB);
  assert.equal(sendingClip.total, 6 * MB);
  // Not shown before the estimate is stable.
  assert.equal(sendingClip.secondsLeft, null);
  assert.equal(sendingClip.rate, null);

  const sendingShot = itemProgress(
    shot({ phase: "sending", progress: 25 }),
    transfer(MB / 4, MB),
  );
  assert.equal(sendingShot.fraction, 0.25);
  // Before the first byte count, the status's share stands in.
  assert.equal(
    itemProgress(shot({ phase: "sending", progress: 40 })).fraction,
    0.4,
  );

  for (const processing of [
    itemProgress(shot({ phase: "sending", progress: null })),
    itemProgress(
      clip({ phase: "sending", progress: 100 }),
      transfer(MB, MB, startEstimate(0, MB), true),
    ),
  ]) {
    assert.equal(processing.stage, "processing");
    assert.equal(processing.fraction, null);
  }

  assert.equal(itemProgress(shot({ phase: "waiting" })).fraction, 0);
  // A clip compressed on an earlier try waits at the end of its half.
  assert.equal(
    itemProgress(encodedClip({ phase: "waiting" }, 100)).fraction,
    CLIP_COMPRESS_SHARE,
  );
  const published = itemProgress(
    shot({ phase: "published", id: "s1", kind: "shot" }),
  );
  assert.equal(published.stage, "published");
  assert.equal(published.fraction, 1);
  assert.equal(itemProgress(shot({ phase: "cancelled" })).stage, "cancelled");
});

test("the rate is smoothed, and the time left is shown only once it is stable", () => {
  const total = 10 * MB;
  const rate = MB; // a megabyte a second
  // Too soon: under two seconds, or too few samples.
  const early = steady(total, rate, STABLE_AFTER_MS - 300);
  assert.equal(estimateStable(early), false);
  assert.equal(early.shown, null);
  const sparse = steady(total, rate, 2_400, 1_200);
  assert.equal(sparse.samples, 2);
  assert.equal(sparse.shown, null);

  const settled = steady(total, rate, 4_000);
  assert.ok(estimateStable(settled));
  // Four seconds in at a megabyte a second: about six left.
  assert.ok(Math.abs(settled.rate! - rate) < rate * 0.01, String(settled.rate));
  assert.ok(Math.abs(settled.shown! - 6) < 0.5, String(settled.shown));

  // Samples closer than the spacing are one sample, and a count that goes
  // back is ignored.
  assert.equal(
    sampleEstimate(settled, settled.at + 50, 5 * MB, total),
    settled,
  );
  assert.equal(sampleEstimate(settled, settled.at + 500, MB, total), settled);
});

test("one burst or one short stall moves the time left a little, never from a minute to seconds", () => {
  const total = 60 * MB;
  const base = steady(total, MB, 6_000);
  const before = base.shown!;
  assert.ok(before > 50 && before < 56, String(before));
  // A burst ten times faster for one sample.
  const burst = sampleEstimate(
    base,
    base.at + 300,
    base.loaded + 3 * MB,
    total,
  );
  assert.ok(burst.shown! > before * 0.75, `${burst.shown} after ${before}`);
  // A short stall. The browser sends no count while no bytes move, so it
  // is a gap: nothing for two seconds, then the bytes of the 300ms after
  // it resumed.
  const stall = sampleEstimate(
    base,
    base.at + 2_300,
    base.loaded + 0.3 * MB,
    total,
  );
  assert.ok(stall.shown! < before * 1.4, `${stall.shown} after ${before}`);
  assert.ok(stall.shown! > before * 0.75, `${stall.shown} after ${before}`);
  // Steady again, it settles back toward the truth.
  let back = burst;
  for (let step = 0; step < 30; step += 1)
    back = sampleEstimate(
      back,
      back.at + 300,
      Math.min(total, back.loaded + 0.3 * MB),
      total,
    );
  const truth = (total - back.loaded) / MB;
  assert.ok(
    Math.abs(back.shown! - truth) < truth * 0.15,
    `${back.shown} vs ${truth}`,
  );
});

test("a minute with no count: the time left gives way to the stall, and comes back without a lurch", () => {
  const total = 60 * MB;
  const base = steady(total, MB, 6_000);
  const before = base.shown!;
  const sending = shot({ phase: "sending", progress: 10 });
  const going = transfer(base.loaded, total, base);
  // The screen's clock ticks on; no count arrives.
  const shownAt = (now: number) =>
    itemProgress(sending, going, 0, now).secondsLeft;
  assert.equal(shownAt(base.at + 1_000), before);
  assert.equal(transferQuiet(going, base.at + QUIET_AFTER_MS - 1), false);
  for (const now of [QUIET_AFTER_MS, 10_000, 60_000].map(
    (gap) => base.at + gap,
  )) {
    const stalled = itemProgress(sending, going, 0, now);
    assert.equal(stalled.quiet, true, String(now));
    assert.equal(stalled.secondsLeft, null);
    assert.equal(stalled.rate, null);
  }
  // No clock (nothing drawing it), or every byte with the server: no stall.
  assert.equal(itemProgress(sending, going).quiet, false);
  assert.equal(
    transferQuiet({ ...going, processing: true }, base.at + 60_000),
    false,
  );
  const batch = batchProgress(
    [sending],
    { [sending.key]: going },
    {},
    base.at + 60_000,
  );
  assert.equal(batch.quiet, true);
  assert.equal(batch.secondsLeft, null);

  // The bytes come back: the first count after the minute, then steady.
  // The minute is not taken off what was shown, so it does not drop by
  // half and climb back; it moves a little, then settles on the truth.
  let back = sampleEstimate(
    base,
    base.at + 60_300,
    base.loaded + 0.3 * MB,
    total,
  );
  assert.equal(
    itemProgress(sending, transfer(back.loaded, total, back), 0, back.at).quiet,
    false,
  );
  const resumed = back.shown!;
  assert.ok(
    resumed > before * 0.9 && resumed < before * 1.4,
    `${resumed} after ${before}`,
  );
  let previous = resumed;
  for (let step = 0; step < 40; step += 1) {
    back = sampleEstimate(
      back,
      back.at + 300,
      Math.min(total, back.loaded + 0.3 * MB),
      total,
    );
    // Never a jump of more than a few seconds between two counts.
    assert.ok(
      Math.abs(back.shown! - previous) < 5,
      `${previous} to ${back.shown}`,
    );
    previous = back.shown!;
  }
  const truth = (total - back.loaded) / MB;
  assert.ok(
    Math.abs(back.shown! - truth) < truth * 0.15,
    `${back.shown} vs ${truth}`,
  );
});

test("the last stretch: nearly every byte, or a few seconds once past half", () => {
  assert.equal(nearEnd(0.9, null), true);
  assert.equal(nearEnd(0.95, 60), true);
  assert.equal(nearEnd(0.6, NEAR_END_SECONDS), true);
  assert.equal(nearEnd(0.6, NEAR_END_SECONDS + 1), false);
  // A short upload is not "almost there" from its first second.
  assert.equal(nearEnd(0.2, 2), false);
  assert.equal(nearEnd(0.5, null), false);

  const stable = steady(10 * MB, MB, 9_200);
  const near = itemProgress(
    shot({ phase: "sending", progress: 92 }),
    transfer(stable.loaded, 10 * MB, stable),
  );
  assert.equal(near.near, true);
  assert.ok(near.secondsLeft! < 2);
  assert.ok(near.rate! > 0);
});

test("the batch: published of total, one bar where each item counts the same, and its bytes", () => {
  const sent = steady(6 * MB, MB, 3_000);
  const items = [
    shot({ phase: "published", id: "s1", kind: "shot" }),
    encodedClip({ phase: "sending", progress: 50 }, 6 * MB),
    encodedClip({ phase: "waiting" }, 2 * MB),
    // Still being written in the dialog: not part of the batch yet.
    shot(),
  ];
  const transfers = {
    [items[0].key]: transfer(MB, MB, startEstimate(0, MB), true),
    [items[1].key]: transfer(sent.loaded, 6 * MB, sent),
  };
  const progress = batchProgress(items, transfers);
  assert.equal(progress.total, 3);
  assert.equal(progress.published, 1);
  assert.equal(progress.inFlight, 2);
  assert.equal(progress.position, 2);
  // 1 + (0.5 + 0.5 * 0.5) + 0.5, over three.
  assert.ok(Math.abs(progress.fraction - (1 + 0.75 + 0.5) / 3) < 1e-9);
  assert.equal(progress.size, MB + 6 * MB + 2 * MB);
  assert.equal(progress.sent, MB + sent.loaded);
  assert.equal(progress.sizeKnown, true);
  // The current item's time left, and the waiting clip's bytes at its rate.
  assert.ok(progress.secondsLeft !== null);
  assert.ok(
    Math.abs(progress.secondsLeft! - (sent.shown! + 2)) < 0.5,
    String(progress.secondsLeft),
  );
  assert.equal(progress.near, false);

  // A clip still to compress: its size and time are not known yet, so the
  // total and the time left are not said.
  const pending = batchProgress(
    [...items.slice(0, 2), clip({ phase: "waiting" })],
    transfers,
  );
  assert.equal(pending.sizeKnown, false);
  assert.equal(pending.secondsLeft, null);

  // Failures and cancellations are never bytes sent, and never done for
  // the bar: a shot keeps nothing of its try.
  const ended = batchProgress(
    [
      shot({ phase: "published", id: "s1", kind: "shot" }),
      shot({ phase: "failed", failure: { code: "busy" } }),
      shot({ phase: "cancelled" }),
    ],
    {},
  );
  assert.ok(Math.abs(ended.fraction - 1 / 3) < 1e-9, String(ended.fraction));
  assert.equal(ended.sent, 0);
  assert.equal(ended.inFlight, 0);
  assert.equal(ended.failed, 1);
  assert.equal(ended.cancelled, 1);
  assert.equal(ended.position, 3);
  assert.equal(ended.secondsLeft, null);
  assert.equal(batchProgress([shot()]).total, 0);
});

test("a failure counts what it keeps: the bar is never full with one left, and trying again moves nothing", () => {
  // The screenshots' batch: one published, a picture refused as busy, a
  // clip (compressed) at 3% of its bytes. The refusal counted as done read
  // 84% over "1 de 3 publicados".
  const sending = steady(1.4 * MB, MB / 4, 2_400);
  const refused = shot({ phase: "failed", failure: { code: "busy" } });
  const going = encodedClip({ phase: "sending", progress: 3 }, 1.4 * MB);
  const transfers = {
    [going.key]: transfer(0.03 * 1.4 * MB, 1.4 * MB, sending),
  };
  const items = [
    shot({ phase: "published", id: "s1", kind: "shot" }),
    refused,
    going,
  ];
  const batch = batchProgress(items, transfers);
  assert.ok(
    Math.abs(batch.fraction - (1 + 0 + (0.5 + 0.5 * 0.03)) / 3) < 1e-9,
    String(batch.fraction),
  );
  assert.ok(batch.fraction < 0.6);

  // Everything else done, the refusal still there: not full.
  const left = batchProgress([
    shot({ phase: "published", id: "s1", kind: "shot" }),
    shot({ phase: "published", id: "s2", kind: "shot" }),
    refused,
  ]);
  assert.ok(left.fraction < 1, String(left.fraction));

  // "Tentar de novo" puts it back in the queue, where it counts as it did
  // failed: a picture nothing, a compressed clip its compressing half.
  for (const failed of [
    refused,
    encodedClip({ phase: "failed", failure: { code: "busy" } }, 2 * MB),
    clip({ phase: "cancelled" }),
  ]) {
    const before = batchProgress([items[0], failed]).fraction;
    const again = batchProgress([
      items[0],
      { ...failed, status: { phase: "waiting" } },
    ]).fraction;
    assert.equal(again, before, failed.kind);
    assert.equal(
      itemProgress(failed).fraction,
      itemProgress({ ...failed, status: { phase: "waiting" } }).fraction,
    );
  }
  assert.equal(
    itemProgress(
      encodedClip({ phase: "failed", failure: { code: "busy" } }, 2 * MB),
    ).fraction,
    CLIP_COMPRESS_SHARE,
  );
});

test("the batch's last item: its last stretch, then the server's work", () => {
  const sent = steady(4 * MB, MB, 3_800);
  const last = shot({ phase: "sending", progress: 95 });
  const nearly = batchProgress(
    [shot({ phase: "published", id: "s1", kind: "shot" }), last],
    { [last.key]: transfer(sent.loaded, 4 * MB, sent) },
  );
  assert.equal(nearly.near, true);
  assert.equal(nearly.processing, false);

  // The end of a send never moves the batch's bar back: the last bytes
  // count no further than the server's work, which counts until published.
  const lastBytes = shot({ phase: "sending", progress: 99 });
  const steps = [
    batchProgress([lastBytes], {
      [lastBytes.key]: transfer(0.996 * MB, MB, sent),
    }).fraction,
    batchProgress([lastBytes], {
      [lastBytes.key]: transfer(MB, MB, sent),
    }).fraction,
    batchProgress([shot({ phase: "sending", progress: null })]).fraction,
    batchProgress([shot({ phase: "published", id: "s1", kind: "shot" })])
      .fraction,
  ];
  for (let at = 1; at < steps.length; at += 1)
    assert.ok(steps[at] >= steps[at - 1], steps.join(" then "));
  assert.equal(steps[0], PROCESSING_SHARE);
  assert.equal(steps[3], 1);

  const working = shot({ phase: "sending", progress: null });
  const server = batchProgress([working], {
    [working.key]: transfer(MB, MB, startEstimate(0, MB), true),
  });
  assert.equal(server.processing, true);
  assert.equal(server.fraction, PROCESSING_SHARE);
  assert.equal(server.sent, MB);
  // All of that share is the server's, which the bar draws as work, not as
  // a share (`UploadBar`'s `working`); a published item's is a share.
  assert.equal(server.serving, PROCESSING_SHARE);
  assert.equal(nearly.serving, 0);
  const after = batchProgress(
    [shot({ phase: "published", id: "s1", kind: "shot" }), working],
    { [working.key]: transfer(MB, MB, startEstimate(0, MB), true) },
  );
  assert.ok(Math.abs(after.serving - PROCESSING_SHARE / 2) < 1e-9);
  assert.ok(Math.abs(after.fraction - (1 + PROCESSING_SHARE) / 2) < 1e-9);
  // Two left: not the last stretch yet, whatever the first one's bytes say.
  const two = batchProgress([last, shot({ phase: "waiting" })], {
    [last.key]: transfer(sent.loaded, 4 * MB, sent),
  });
  assert.equal(two.near, false);
});
