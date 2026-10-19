import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import sharp from "sharp";
import {
  clipScreeningMoments,
  InvalidUserClipError,
  processUserClip,
} from "@/server/media/user-clip.ts";
import {
  acquireClipSlot,
  acquireImageSlot,
  ClipProcessingBusyError,
  ImageProcessingBusyError,
} from "@/server/media/image-processing.ts";
import type { MediaNative } from "@/integrations/media-native/native.ts";

/**
 * A clip upload from the bytes received to the three files published.
 *
 * The orchestration (what is called, in which order, with which moments,
 * how refusals and faults come out, the clip slot) runs against a stand-in
 * module and classifier, everywhere. The same pipeline then runs end to end
 * against the real module and the real nsfwjs on the fixture clips
 * (media-native/fixtures), when the module has been built: `npm run
 * media:native:build` here, `-- --linux` on Linux, as the deploy workflow
 * and deploy:local do before the unit suite.
 */

const fixture = (name: string) =>
  readFileSync(
    new URL(`../../../../media-native/fixtures/${name}`, import.meta.url),
  );

let real: MediaNative | null = null;
let reason = "";
try {
  // A native module cannot be imported; createRequire loads it from ESM.
  // native.ts is server-only, so the module is handed to the pipeline.
  real = createRequire(import.meta.url)("../../../../media-native/node");
} catch (error) {
  reason = `native module not built: ${(error as Error).message.split("\n")[0]}`;
}

const probe = {
  container: "webm" as const,
  videoCodec: "vp9" as const,
  audioCodec: "opus" as const,
  width: 64,
  height: 36,
  displayWidth: 64,
  displayHeight: 36,
  rotation: 0,
  durationMs: 3000,
  frameRate: 30,
  keyframeIntervalMaxMs: 1000,
  bytes: 4,
};

function standIn(overrides: Partial<MediaNative> = {}) {
  const calls: string[] = [];
  const moments: number[][] = [];
  const frame = (ptsMs: number, side: number) => ({
    ptsMs,
    width: side,
    height: Math.round((side * 9) / 16),
    rgba: Buffer.alloc(side * Math.round((side * 9) / 16) * 4, ptsMs % 255),
  });
  const native = {
    probeClip: (bytes: Buffer) => {
      calls.push(`probe:${bytes.toString()}`);
      return { ...probe, bytes: bytes.length };
    },
    sanitizeClip: (bytes: Buffer) => {
      calls.push(`sanitize:${bytes.toString()}`);
      return Buffer.from("copy");
    },
    clipFrames: async (
      bytes: Buffer,
      timestamps: number[],
      maxSide: number,
    ) => {
      calls.push(`frames:${bytes.toString()}:${maxSide}`);
      moments.push(timestamps);
      return timestamps.map((ms) =>
        frame(Math.floor(ms / 1000) * 1000, Math.min(maxSide, 64)),
      );
    },
    selfTest: () => "vp9+h264",
    ...overrides,
  } as unknown as MediaNative;
  return { native, calls, moments };
}

const notSensitive = async () => ({
  verdict: { sensitive: false, reason: null, checked: true },
  metrics: { screenMs: 0, screeningInputs: 0, frames: 2 },
});

test("six moments spread over the clip, then the poster's", () => {
  assert.deepEqual(
    clipScreeningMoments(3000, 1200),
    [0, 600, 1200, 1800, 2400, 3000, 1200],
  );
  assert.deepEqual(clipScreeningMoments(1, 0), [0, 0, 0, 1, 1, 1, 0]);
});

test("probe, sanitize, then frames of the sanitized copy; only the copy is published", async () => {
  const { native, calls, moments } = standIn();
  const screened: number[] = [];
  const result = await processUserClip(
    Buffer.from("clip"),
    { posterMs: 99_999 },
    {
      native,
      classify: async (frames) => {
        screened.push(frames.length);
        return {
          verdict: { sensitive: true, reason: "Porn", checked: true },
          metrics: { screenMs: 0, screeningInputs: 1, frames: 1 },
        };
      },
    },
  );
  assert.deepEqual(calls, [
    "probe:clip",
    "sanitize:clip",
    "probe:copy",
    "frames:copy:768",
    "frames:copy:1920",
  ]);
  // The poster's moment is held inside the clip.
  assert.deepEqual(moments, [[0, 600, 1200, 1800, 2400, 3000, 3000], [3000]]);
  assert.deepEqual(screened, [7]);
  assert.equal(result.video.buffer.toString(), "copy");
  assert.equal(result.video.extension, "webm");
  assert.equal(result.video.contentType, "video/webm");
  assert.equal(result.video.optimizedBytes, 4);
  assert.deepEqual([result.video.width, result.video.height], [64, 36]);
  assert.equal(result.sensitive, true);
  assert.equal(result.sensitiveReason, "Porn");
  assert.equal(result.poster.extension, "avif");
  assert.equal(result.thumbnail.extension, "webp");
  assert.equal(
    (await sharp(result.poster.buffer).metadata()).compression,
    "av1",
  );
});

test("a refusal keeps its code; a fault stays a fault", async () => {
  const refusing = standIn({
    sanitizeClip: () => {
      throw Object.assign(new Error("clip_codec: HEVC video"), {
        code: "clip_codec",
      });
    },
  });
  await assert.rejects(
    processUserClip(
      Buffer.from("clip"),
      {},
      { native: refusing.native, classify: notSensitive },
    ),
    (error) =>
      error instanceof InvalidUserClipError && error.code === "clip_codec",
  );
  const failing = standIn({
    clipFrames: async () => {
      throw new Error("out of memory");
    },
  });
  await assert.rejects(
    processUserClip(
      Buffer.from("clip"),
      {},
      { native: failing.native, classify: notSensitive },
    ),
    (error) =>
      !(error instanceof InvalidUserClipError) &&
      /out of memory/.test(String(error)),
  );
  await assert.rejects(
    processUserClip(Buffer.alloc(0), {}, { native: failing.native }),
    (error) =>
      error instanceof InvalidUserClipError && error.code === "clip_container",
  );
  await assert.rejects(
    processUserClip(
      Buffer.alloc(7 * 1024 * 1024 + 1),
      {},
      { native: failing.native },
    ),
    (error) =>
      error instanceof InvalidUserClipError && error.code === "clip_size",
  );
});

test("one clip at a time per worker, beside the image slot", async () => {
  const held = await acquireClipSlot();
  try {
    await assert.rejects(
      processUserClip(
        Buffer.from("clip"),
        {},
        { native: standIn().native, classify: notSensitive },
      ),
      (error) =>
        error instanceof ClipProcessingBusyError &&
        error instanceof ImageProcessingBusyError,
    );
    // Images are not held up by a clip.
    const image = await acquireImageSlot({ maxQueued: 0 });
    image();
    assert.equal(
      globalThis.uloggdImageProcessingActive,
      1,
      "the launcher sees the clip",
    );
  } finally {
    held();
  }
  assert.equal(globalThis.uloggdImageProcessingActive, 0);
  // A caller may choose to wait for the slot instead.
  const again = await acquireClipSlot();
  const waiting = processUserClip(
    Buffer.from("clip"),
    { slot: { maxQueued: 1, timeoutMs: 2000 } },
    { native: standIn().native, classify: notSensitive },
  );
  again();
  assert.equal((await waiting).video.buffer.toString(), "copy");
});

test(
  "real clips: published as remuxed, screened, with an upright poster and thumbnail",
  { skip: real ? false : reason },
  async () => {
    for (const [name, container, audio, size] of [
      ["vp9-opus.webm", "webm", "opus", [96, 54]],
      ["h264-aac.mp4", "mp4", "aac", [96, 54]],
      ["h264-rotated.mp4", "mp4", "aac", [54, 96]],
      ["vp9-silent.webm", "webm", null, [96, 54]],
    ] as const) {
      const input = fixture(name);
      const result = await processUserClip(
        input,
        { posterMs: 1500 },
        { native: real! },
      );
      assert.equal(result.video.container, container, name);
      assert.equal(result.video.audioCodec, audio, name);
      assert.equal(result.video.extension, container, name);
      assert.equal(result.video.contentType, `video/${container}`, name);
      assert.deepEqual([result.video.width, result.video.height], size, name);
      assert.equal(result.sensitive, false, name);
      assert.ok(result.frames >= 2, name);
      assert.ok(
        !result.video.buffer.includes("Lavf"),
        `${name}: no software name`,
      );
      const poster = await sharp(result.poster.buffer).metadata();
      assert.equal(poster.compression, "av1", name);
      assert.deepEqual(
        [poster.width, poster.height],
        size,
        `${name}: never enlarged`,
      );
      const thumbnail = await sharp(result.thumbnail.buffer).metadata();
      assert.equal(thumbnail.format, "webp", name);
      assert.deepEqual([thumbnail.width, thumbnail.height], size, name);
      assert.deepEqual([result.poster.width, result.poster.height], size, name);
    }
    for (const [name, code] of [
      ["hevc.mp4", "clip_codec"],
      ["two-video.webm", "clip_tracks"],
      ["keyframes-5s.webm", "clip_keyframes"],
      ["long-70s.webm", "clip_duration"],
    ] as const)
      await assert.rejects(
        processUserClip(fixture(name), {}, { native: real! }),
        (error) => error instanceof InvalidUserClipError && error.code === code,
        name,
      );
    const trailing = Buffer.concat([
      fixture("vp9-opus.webm"),
      Buffer.from("payload"),
    ]);
    await assert.rejects(
      processUserClip(trailing, {}, { native: real! }),
      (error) =>
        error instanceof InvalidUserClipError &&
        error.code === "clip_container",
    );
  },
);
