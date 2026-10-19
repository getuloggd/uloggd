import assert from "node:assert/strict";
import test from "node:test";
import {
  chooseClipCodec,
  clipCodecPair,
  planClip,
  shrinkVideoBitrate,
  type ClipAudioPlan,
  type ClipEncoderSupport,
  type ClipPlanInput,
} from "@/features/media/clip-encoder/clip-plan";
import {
  CLIP_MAX_BYTES,
  CLIP_TARGET_BYTES,
  ClipEncodeError,
  clipRuleBroken,
  type ClipFacts,
} from "@/features/media/clip-encoder/clip-rules";

/**
 * The browser clip encoder's pure half: what size, frame rate and bitrates a
 * source gets, which codecs a browser's encoders lead to, and the one
 * smaller pass when a result is over 7 MiB. The encoding itself runs in a
 * Worker with WebCodecs and is checked in a real browser, not here.
 */

const opus: ClipAudioPlan = { mode: "encode", codec: "opus" };
const aac: ClipAudioPlan = { mode: "encode", codec: "aac" };

function plan(overrides: Partial<ClipPlanInput>) {
  return planClip({
    width: 1920,
    height: 1080,
    frameRate: 30,
    durationMs: 20_000,
    videoCodec: "vp9",
    audio: opus,
    ...overrides,
  });
}

test("the size table: 3.2 Mbps 1080p30 to 15 s, 1.6 Mbps 720p30 to 30 s, 0.75 Mbps 540p30 to 60 s", () => {
  const short = plan({ durationMs: 15_000, width: 3840, height: 2160 });
  assert.deepEqual(
    [short.width, short.height, short.frameRate, short.videoBitrate],
    [1920, 1080, 30, 3_200_000],
  );
  assert.equal(short.audioBitrate, 96_000);

  const middle = plan({ durationMs: 30_000 });
  assert.deepEqual(
    [middle.width, middle.height, middle.frameRate, middle.videoBitrate],
    [1280, 720, 30, 1_600_000],
  );
  assert.equal(middle.audioBitrate, 64_000);

  const long = plan({ durationMs: 59_000, endMs: 59_000 });
  assert.deepEqual(
    [long.width, long.height, long.frameRate, long.videoBitrate],
    [960, 540, 30, 750_000],
  );
  assert.equal(long.audioBitrate, 48_000);

  // AAC gets 128 / 96 / 96 kbps, and at 60 s the budget trims the video a
  // little so the pair still adds up to about 6.3 MB.
  assert.equal(
    plan({ durationMs: 15_000, videoCodec: "h264", audio: aac }).audioBitrate,
    128_000,
  );
  assert.equal(
    plan({ durationMs: 30_000, videoCodec: "h264", audio: aac }).audioBitrate,
    96_000,
  );
  const longAac = plan({
    durationMs: 59_900,
    endMs: 59_900,
    videoCodec: "h264",
    audio: aac,
  });
  assert.equal(longAac.audioBitrate, 96_000);
  assert.ok(
    longAac.videoBitrate < 750_000 && longAac.videoBitrate > 740_000,
    String(longAac.videoBitrate),
  );
});

test("every tier aims at about 6.3 MB, under the 7 MiB cap", () => {
  for (const durationMs of [15_000, 30_000, 59_900]) {
    for (const [videoCodec, audio] of [
      ["vp9", opus],
      ["h264", aac],
    ] as const) {
      const result = plan({ durationMs, endMs: durationMs, videoCodec, audio });
      assert.ok(
        result.expectedBytes <= CLIP_TARGET_BYTES,
        `${durationMs} ${videoCodec}: ${result.expectedBytes}`,
      );
      assert.ok(
        result.expectedBytes > 5_500_000,
        `${durationMs} ${videoCodec}: ${result.expectedBytes}`,
      );
    }
  }
});

test("the tier follows the trimmed duration, not the source's", () => {
  assert.equal(plan({ durationMs: 15_000 }).width, 1920);
  assert.equal(plan({ durationMs: 15_001 }).width, 1280);
  assert.equal(plan({ durationMs: 30_000 }).width, 1280);
  assert.equal(plan({ durationMs: 30_001, endMs: 30_001 }).width, 960);
  // The trim opens at 30 s, so a longer source starts in the middle tier.
  assert.equal(plan({ durationMs: 45_000 }).width, 1280);
  // A 75 s source cut to 10 s is a short clip.
  const cut = plan({ durationMs: 75_000, startMs: 20_000, endMs: 30_000 });
  assert.deepEqual([cut.durationMs, cut.width], [10_000, 1920]);
});

test("never upscale: a small source keeps its size and gets a smaller bitrate", () => {
  const small = plan({ width: 640, height: 360, durationMs: 10_000 });
  assert.deepEqual([small.width, small.height], [640, 360]);
  // 640x360 is a ninth of 1080p; the share stops at a quarter of the tier.
  assert.equal(small.videoBitrate, 800_000);

  const exact = plan({ width: 1280, height: 720, durationMs: 25_000 });
  assert.deepEqual(
    [exact.width, exact.height, exact.videoBitrate],
    [1280, 720, 1_600_000],
  );
});

test("sizes are even, inside the tier's box either way round, and keep the aspect ratio", () => {
  const odd = plan({ width: 1279, height: 719, durationMs: 25_000 });
  assert.deepEqual([odd.width, odd.height], [1278, 718]);

  const portrait = plan({ width: 1080, height: 1920, durationMs: 10_000 });
  assert.deepEqual([portrait.width, portrait.height], [1080, 1920]);
  const portraitLong = plan({
    width: 1080,
    height: 1920,
    durationMs: 45_000,
    endMs: 45_000,
  });
  assert.deepEqual([portraitLong.width, portraitLong.height], [540, 960]);

  // An ultrawide capture is held by the 1920 px long side, not the 1080 one.
  const wide = plan({ width: 2560, height: 1080, durationMs: 12_000 });
  assert.deepEqual([wide.width, wide.height], [1920, 810]);

  const square = plan({
    width: 2000,
    height: 2000,
    durationMs: 40_000,
    endMs: 40_000,
  });
  assert.deepEqual([square.width, square.height], [540, 540]);
});

test("30 fps by default; 720p60 only when asked, up to 15 s, for a source above 30 fps", () => {
  const sixty = { frameRate: 60, durationMs: 20_000 };
  const standard = plan({ ...sixty, endMs: 10_000 });
  assert.deepEqual(
    [standard.width, standard.frameRate, standard.resampleFrameRate],
    [1920, 30, true],
  );
  assert.equal(standard.highFrameRateAvailable, true);

  const high = plan({ ...sixty, endMs: 10_000, highFrameRate: true });
  assert.deepEqual(
    [high.width, high.height, high.frameRate, high.resampleFrameRate],
    [1280, 720, 60, false],
  );
  assert.equal(high.videoBitrate, 3_200_000);

  // Past 15 s, or from a 30 fps source, the request has nothing to give.
  const longer = plan({ ...sixty, highFrameRate: true });
  assert.deepEqual(
    [longer.frameRate, longer.highFrameRateAvailable],
    [30, false],
  );
  const thirty = plan({ endMs: 10_000, highFrameRate: true });
  assert.deepEqual(
    [thirty.width, thirty.frameRate, thirty.highFrameRateAvailable],
    [1920, 30, false],
  );
});

test("a source under the cap keeps its own frame rate; above it, frames are dropped", () => {
  const cinema = plan({ frameRate: 23.976 });
  assert.deepEqual(
    [cinema.frameRate, cinema.resampleFrameRate],
    [23.98, false],
  );
  const ntsc = plan({ frameRate: 29.97 });
  assert.deepEqual([ntsc.frameRate, ntsc.resampleFrameRate], [29.97, false]);
  // A variable-rate phone file measuring 30.3 is not resampled to 30.
  assert.equal(plan({ frameRate: 30.3 }).resampleFrameRate, false);
  const slowMotion = plan({ frameRate: 120 });
  assert.deepEqual(
    [slowMotion.frameRate, slowMotion.resampleFrameRate],
    [30, true],
  );
  const high = plan({ frameRate: 120, endMs: 8_000, highFrameRate: true });
  assert.deepEqual([high.frameRate, high.resampleFrameRate], [60, true]);
  assert.equal(plan({ frameRate: Number.NaN }).frameRate, 30);
  assert.equal(plan({ frameRate: 0 }).frameRate, 30);
});

test("the trim opens on the first 30 s and never passes 60 s or the source's end", () => {
  const opened = plan({ durationMs: 75_000 });
  assert.deepEqual([opened.startMs, opened.endMs], [0, 30_000]);
  const shortSource = plan({ durationMs: 20_000 });
  assert.deepEqual([shortSource.startMs, shortSource.endMs], [0, 20_000]);

  // Asked for 75 s, it cuts 60 s less the 100 ms the encoders' last packets
  // can add, so the clip never comes out past 60 s.
  const capped = plan({ durationMs: 75_000, endMs: 75_000 });
  assert.deepEqual([capped.startMs, capped.endMs], [0, 59_900]);
  assert.equal(capped.width, 960);
  const late = plan({ durationMs: 100_000, startMs: 10_000, endMs: 80_000 });
  assert.deepEqual(
    [late.startMs, late.endMs, late.durationMs],
    [10_000, 69_900, 59_900],
  );
  const tail = plan({ durationMs: 75_000, startMs: 50_000 });
  assert.deepEqual([tail.startMs, tail.endMs], [50_000, 75_000]);
  const negative = plan({ durationMs: 20_000, startMs: -500, endMs: 5_000 });
  assert.equal(negative.startMs, 0);
});

test("an empty, sub-second or out-of-range trim is refused as clip_trim", () => {
  for (const trim of [
    { startMs: 20_000 },
    { startMs: 25_000 },
    { startMs: 5_000, endMs: 5_000 },
    { startMs: 5_000, endMs: 4_000 },
    { startMs: 5_000, endMs: 5_900 },
  ]) {
    assert.throws(
      () => plan({ durationMs: 20_000, ...trim }),
      (error) => error instanceof ClipEncodeError && error.code === "clip_trim",
      JSON.stringify(trim),
    );
  }
  assert.throws(() => plan({ durationMs: 600 }), /clip_trim/);
});

test("copied audio is charged at its own bitrate and comes out of the video's budget", () => {
  const copied = plan({
    durationMs: 60_000,
    endMs: 60_000,
    videoCodec: "h264",
    audio: { mode: "copy", codec: "aac", bitrate: 256_000 },
  });
  assert.equal(copied.audioBitrate, 256_000);
  assert.equal(
    copied.videoBitrate,
    Math.round((CLIP_TARGET_BYTES * 8) / 59.9 - 256_000),
  );
  assert.ok(copied.expectedBytes <= CLIP_TARGET_BYTES);

  const silent = plan({ audio: { mode: "none" } });
  assert.equal(silent.audioBitrate, 0);
  assert.equal(silent.videoBitrate, 1_600_000);
});

test("the size loop: one more pass at bitrate x cap / size x 0.95", () => {
  assert.equal(shrinkVideoBitrate(3_200_000, 8_244_794), 2_706_398);
  assert.equal(shrinkVideoBitrate(750_000, 7_600_000), 688_128);
  // If size scaled with bitrate, the second pass would land 5% under the cap.
  for (const bytes of [7_340_033, 8_000_000, 12_000_000, 30_000_000]) {
    const next = shrinkVideoBitrate(1_600_000, bytes);
    assert.ok(next < 1_600_000);
    assert.ok(
      (bytes * next) / 1_600_000 <= CLIP_MAX_BYTES * 0.95 + 1,
      String(bytes),
    );
  }
});

const everything: ClipEncoderSupport = {
  vp9: true,
  opus: true,
  h264: true,
  aac: true,
};
const phoneAudio = { codec: "aac", channels: 2, bitrate: 128_000 };

test("VP9 and Opus in WebM first, from any source the browser can read", () => {
  assert.deepEqual(chooseClipCodec(everything, phoneAudio, false), {
    container: "webm",
    videoCodec: "vp9",
    audio: { mode: "encode", codec: "opus" },
  });
  // A light Opus track is copied as it is; a heavy one is encoded again.
  assert.deepEqual(
    chooseClipCodec(
      everything,
      { codec: "opus", channels: 2, bitrate: 96_000 },
      false,
    )?.audio,
    { mode: "copy", codec: "opus", bitrate: 96_000 },
  );
  assert.deepEqual(
    chooseClipCodec(
      everything,
      { codec: "opus", channels: 2, bitrate: 256_000 },
      false,
    )?.audio,
    { mode: "encode", codec: "opus" },
  );
  assert.deepEqual(chooseClipCodec(everything, phoneAudio, true)?.audio, {
    mode: "none",
  });
  assert.deepEqual(chooseClipCodec(everything, null, false)?.audio, {
    mode: "none",
  });
});

test("without VP9 (or after it failed mid-way), H.264 and AAC in MP4, copying the phone's AAC", () => {
  const noVp9 = { ...everything, vp9: false };
  assert.deepEqual(chooseClipCodec(noVp9, phoneAudio, false), {
    container: "mp4",
    videoCodec: "h264",
    audio: { mode: "copy", codec: "aac", bitrate: 128_000 },
  });
  // Heavier than 128 kbps, or surround, is encoded to stereo AAC instead.
  assert.deepEqual(
    chooseClipCodec(noVp9, { ...phoneAudio, bitrate: 192_000 }, false)?.audio,
    { mode: "encode", codec: "aac" },
  );
  assert.deepEqual(
    chooseClipCodec(noVp9, { ...phoneAudio, channels: 6 }, false)?.audio,
    { mode: "encode", codec: "aac" },
  );
  // Without Opus, a WebM cannot carry this sound: the MP4 pair takes it.
  assert.equal(
    chooseClipCodec({ ...everything, opus: false }, phoneAudio, false)
      ?.container,
    "mp4",
  );
});

test("video encoders without audio encoders (Safari before 26) keep sound only by copying it", () => {
  const safari = { vp9: true, h264: true, opus: false, aac: false };
  assert.deepEqual(
    chooseClipCodec(safari, { ...phoneAudio, bitrate: 192_000 }, false),
    {
      container: "mp4",
      videoCodec: "h264",
      audio: { mode: "copy", codec: "aac", bitrate: 192_000 },
    },
  );
  assert.deepEqual(
    chooseClipCodec(
      safari,
      { codec: "opus", channels: 2, bitrate: null },
      false,
    ),
    {
      container: "webm",
      videoCodec: "vp9",
      audio: { mode: "copy", codec: "opus", bitrate: 128_000 },
    },
  );
  // MP3 or surround sound has no way through; removing the audio does.
  assert.equal(
    chooseClipCodec(
      safari,
      { codec: "mp3", channels: 2, bitrate: 128_000 },
      false,
    ),
    null,
  );
  assert.equal(
    chooseClipCodec(safari, { ...phoneAudio, channels: 6 }, false),
    null,
  );
  assert.deepEqual(
    chooseClipCodec(
      safari,
      { codec: "mp3", channels: 2, bitrate: 128_000 },
      true,
    ),
    { container: "webm", videoCodec: "vp9", audio: { mode: "none" } },
  );
});

test("no video encoder at all leaves no choice", () => {
  const none = { vp9: false, h264: false, opus: true, aac: true };
  assert.equal(chooseClipCodec(none, phoneAudio, false), null);
  assert.equal(chooseClipCodec(none, null, true), null);
});

test("the pair canEncodeClips reports", () => {
  assert.equal(clipCodecPair(everything), "vp9+opus");
  assert.equal(clipCodecPair({ ...everything, vp9: false }), "h264+aac");
  assert.equal(clipCodecPair({ ...everything, opus: false }), "h264+aac");
  assert.equal(
    clipCodecPair({ vp9: true, h264: true, opus: false, aac: false }),
    "none",
  );
  assert.equal(
    clipCodecPair({ vp9: false, h264: false, opus: true, aac: true }),
    "none",
  );
});

const clip: ClipFacts = {
  container: "webm",
  videoCodec: "vp9",
  audioCodec: "opus",
  videoTracks: 1,
  audioTracks: 1,
  otherTracks: 0,
  width: 1280,
  height: 720,
  durationMs: 30_020,
  frameRate: 30,
  maxKeyframeGapMs: 2_000,
  bytes: 6_000_000,
};

test("the rules a clip meets, named with the server probe's codes", () => {
  assert.equal(clipRuleBroken(clip), null);
  assert.equal(
    clipRuleBroken({
      ...clip,
      container: "mp4",
      videoCodec: "h264",
      audioCodec: "aac",
    }),
    null,
  );
  assert.equal(
    clipRuleBroken({ ...clip, audioCodec: null, audioTracks: 0 }),
    null,
  );
  const broken: [Partial<ClipFacts>, string][] = [
    [{ container: null }, "clip_container"],
    [{ videoCodec: "h264" }, "clip_codec"],
    [{ audioCodec: "aac" }, "clip_codec"],
    [
      { container: "mp4", videoCodec: "h264", audioCodec: "opus" },
      "clip_codec",
    ],
    [{ videoTracks: 2 }, "clip_tracks"],
    [{ audioTracks: 2 }, "clip_tracks"],
    [{ otherTracks: 1 }, "clip_tracks"],
    [{ durationMs: 60_001 }, "clip_duration"],
    [{ durationMs: 900 }, "clip_duration"],
    [{ bytes: CLIP_MAX_BYTES + 1 }, "clip_size"],
    [{ width: 2560, height: 1440 }, "clip_dimensions"],
    [{ frameRate: 120 }, "clip_dimensions"],
    [{ maxKeyframeGapMs: 2_501 }, "clip_keyframes"],
  ];
  for (const [change, code] of broken)
    assert.equal(
      clipRuleBroken({ ...clip, ...change }),
      code,
      JSON.stringify(change),
    );
  assert.equal(clipRuleBroken({ ...clip, bytes: CLIP_MAX_BYTES }), null);
  assert.equal(clipRuleBroken({ ...clip, durationMs: 60_000 }), null);
  assert.equal(clipRuleBroken({ ...clip, width: 1080, height: 1920 }), null);
});
