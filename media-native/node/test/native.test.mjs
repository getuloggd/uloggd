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

/**
 * h264-aac.mp4 rewritten in place (no box changes size, so no offset
 * moves) into the review's clip: the video's stts and a fixed-form stsz
 * each declaring 0xFFFFFFFE one-byte samples, in one chunk. Its ctts and
 * stss, and what the shorter boxes leave, become free space.
 */
function fourBillionSamples() {
  const bytes = Buffer.from(fixture("h264-aac.mp4"));
  const box = (type) => bytes.indexOf(type, 0, "latin1") - 4;
  const free = (at, size) => {
    bytes.writeUInt32BE(size, at);
    bytes.write("free", at + 4, "latin1");
  };
  const replace = (type, fields) => {
    const at = box(type);
    const size = bytes.readUInt32BE(at);
    const length = 12 + fields.length * 4;
    bytes.writeUInt32BE(length, at);
    bytes.writeUInt32BE(0, at + 8);
    fields.forEach((value, index) =>
      bytes.writeUInt32BE(value, at + 12 + index * 4),
    );
    if (size > length) free(at + length, size - length);
  };
  const count = 0xfffffffe;
  const firstChunk = bytes.readUInt32BE(box("stco") + 16);
  for (const type of ["ctts", "stss"])
    free(box(type), bytes.readUInt32BE(box(type)));
  replace("stts", [1, count, 1024]);
  replace("stsz", [1, count]);
  replace("stsc", [1, 1, count, 1]);
  replace("stco", [1, firstChunk]);
  return bytes;
}

test("a sample table claiming four billion samples is refused, and the process lives", () => {
  const crafted = fourBillionSamples();
  assert.throws(
    () => native.probeClip(crafted),
    (error) =>
      error.code === "clip_corrupt" &&
      /^clip_corrupt: 4294967294 samples of 4294967294 bytes/.test(
        error.message,
      ),
  );
  assert.throws(
    () => native.sanitizeClip(crafted),
    (error) => error.code === "clip_corrupt",
  );
  assert.equal(native.probeClip(fixture("h264-aac.mp4")).videoCodec, "h264");
});
