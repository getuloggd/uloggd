import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import {
  ALL_FORMATS,
  BufferSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
} from "mediabunny";
import type { MediaNative } from "@/integrations/media-native/native.ts";

/**
 * The browser encoder writes its files with Mediabunny: its WebM and its
 * fast-start MP4 must pass the server's rules as they are. Mediabunny runs
 * in Node too; here it copies the fixture clips' packets into its own
 * containers (no encoding), and the real module reads what it wrote. Skipped
 * where the module has not been built (`npm run media:native:build`).
 */
let native: MediaNative | null = null;
let reason = "";
try {
  native = createRequire(import.meta.url)("../../../../media-native/node");
} catch (error) {
  reason = `native module not built: ${(error as Error).message.split("\n")[0]}`;
}

const fixture = (name: string) =>
  readFileSync(
    new URL(`../../../../media-native/fixtures/${name}`, import.meta.url),
  );

async function remux(bytes: Buffer, format: "webm" | "mp4") {
  const target = new BufferTarget();
  const conversion = await Conversion.init({
    input: new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS }),
    output: new Output({
      format:
        format === "webm"
          ? new WebMOutputFormat()
          : new Mp4OutputFormat({ fastStart: "in-memory" }),
      target,
    }),
  });
  assert.ok(conversion.isValid);
  await conversion.execute();
  return Buffer.from(target.buffer!);
}

test(
  "what Mediabunny writes is accepted, remuxed and decoded",
  { skip: native ? false : reason },
  async () => {
    for (const [name, format, audio] of [
      ["vp9-opus.webm", "webm", "opus"],
      ["vp9-silent.webm", "webm", null],
      ["h264-aac.mp4", "mp4", "aac"],
      // Audio starting after the video: Mediabunny writes an empty edit in
      // front of it, which the module keeps.
      ["h264-late-audio.mp4", "mp4", "aac"],
    ] as const) {
      const written = await remux(fixture(name), format);
      const probe = native!.probeClip(written);
      assert.equal(probe.container, format, name);
      assert.equal(probe.audioCodec, audio, name);
      assert.deepEqual([probe.width, probe.height], [96, 54], name);
      assert.equal(probe.frameRate, 10, name);
      const copy = native!.sanitizeClip(written);
      const frames = await native!.clipFrames(copy, [0, 2500], 64);
      assert.deepEqual(
        frames.map((frame) => [frame.ptsMs, frame.width, frame.height]),
        [
          [0, 64, 36],
          [2000, 64, 36],
        ],
        name,
      );
    }
  },
);
