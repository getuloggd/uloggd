import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CLIP_ERROR_CODES,
  isClipErrorCode,
  MAX_CLIP_BYTES,
  MAX_CLIP_DURATION_MS,
  MAX_CLIP_FRAME_RATE,
  MAX_CLIP_KEYFRAME_INTERVAL_MS,
  MAX_CLIP_SIDE,
  MIN_CLIP_SIDE,
} from "@/features/media/clip-limits.ts";

/**
 * The browser's limits, the native module's and the codes it throws are
 * three copies of one set of rules: read side by side here, so changing
 * one without the others fails.
 */
const rust = readFileSync("media-native/core/src/clip.rs", "utf8");
const constant = (name: string) => {
  const match = new RegExp(`pub const ${name}: [a-z0-9]+ = ([0-9_*. ]+);`).exec(
    rust,
  );
  assert.ok(match, name);
  return match[1]
    .replaceAll("_", "")
    .split("*")
    .map(Number)
    .reduce((product, factor) => product * factor, 1);
};

test("the browser and the native module hold a clip to the same numbers", () => {
  assert.equal(MAX_CLIP_BYTES, 7_340_032);
  assert.equal(constant("MAX_BYTES"), MAX_CLIP_BYTES);
  assert.equal(constant("MAX_DURATION_NS"), MAX_CLIP_DURATION_MS * 1e6);
  assert.equal(constant("MAX_SIDE"), MAX_CLIP_SIDE);
  assert.equal(constant("MIN_SIDE"), MIN_CLIP_SIDE);
  assert.equal(constant("MAX_FRAME_RATE"), MAX_CLIP_FRAME_RATE);
  assert.equal(
    constant("MAX_KEYFRAME_INTERVAL_NS"),
    MAX_CLIP_KEYFRAME_INTERVAL_MS * 1e6,
  );
});

test("the error codes are the ones the module throws and declares", () => {
  const thrown = [
    ...readFileSync("media-native/core/src/error.rs", "utf8").matchAll(
      /=> "(clip_[a-z]+)"/g,
    ),
  ].map((match) => match[1]);
  assert.deepEqual(thrown, [...CLIP_ERROR_CODES]);
  const declared = [
    ...readFileSync("media-native/node/index.d.ts", "utf8").matchAll(
      /\| "(clip_[a-z]+)"/g,
    ),
  ].map((match) => match[1]);
  assert.deepEqual(declared, [...CLIP_ERROR_CODES]);
  assert.equal(isClipErrorCode("clip_codec"), true);
  assert.equal(isClipErrorCode("too_large"), false);
  assert.equal(isClipErrorCode(undefined), false);
});
