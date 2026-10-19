// The Node-API module as the app loads it, against the real binary: its
// exports, the error codes it throws, and the shapes it returns. The rules
// themselves are `cargo test` in media-native/.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const native = createRequire(import.meta.url)("../index.js");
const fixture = (name) =>
  readFileSync(new URL(`../../fixtures/${name}`, import.meta.url));

test("both decoders run on this platform", () => {
  assert.equal(native.selfTest(), "vp9+h264");
});

test("a clip is probed", () => {
  const probe = native.probeClip(fixture("vp9-silent.webm"));
  assert.equal(probe.container, "webm");
  assert.equal(probe.videoCodec, "vp9");
  assert.equal(probe.audioCodec, null);
  assert.equal(probe.width, 96);
  assert.equal(probe.frameRate, 10);
  assert.equal(native.probeClip(fixture("h264-aac.mp4")).audioCodec, "aac");
});

test("a refusal carries its code", () => {
  assert.throws(
    () => native.probeClip(fixture("hevc.mp4")),
    (error) => error.code === "clip_codec",
  );
  assert.throws(
    () => native.sanitizeClip(Buffer.from("not a clip")),
    (error) => error.code === "clip_container",
  );
});

test("frames come back as RGBA buffers, and refusals as rejections", async () => {
  const copy = native.sanitizeClip(fixture("h264-rotated.mp4"));
  assert.ok(Buffer.isBuffer(copy));
  const [frame] = await native.clipFrames(copy, [1200], 48);
  assert.equal(frame.ptsMs, 1000);
  assert.deepEqual([frame.width, frame.height], [27, 48]);
  assert.equal(frame.rgba.length, 27 * 48 * 4);
  await assert.rejects(
    native.clipFrames(fixture("keyframes-5s.webm"), [0], 64),
    (error) => error.code === "clip_keyframes",
  );
  await assert.rejects(native.clipFrames(copy, [], 64));
});
