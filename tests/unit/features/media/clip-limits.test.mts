import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CLIP_DURATION_TOLERANCE_MS,
  CLIP_ERROR_CODES,
  isClipErrorCode,
  MAX_CLIP_BYTES,
  MAX_CLIP_DURATION_MS,
  MAX_CLIP_FRAME_RATE,
  MAX_CLIP_KEYFRAME_INTERVAL_MS,
  MAX_CLIP_SIDE,
  MAX_CLIP_START_DELAY_MS,
  MIN_CLIP_SIDE,
} from "@/features/media/clip-limits.ts";
import * as rules from "@/features/media/clip-encoder/clip-rules.ts";

/**
 * The browser's limits, the native module's and the codes it throws are
 * three copies of one set of rules: read side by side here, so changing
 * one without the others fails.
 */
const rust = readFileSync("media-native/core/src/clip.rs", "utf8");
const constant = (name: string) => {
  // Public or not: the tolerances are the module's own business, and still
  // the browser's to respect.
  const match = new RegExp(
    `^(?:pub(?:\\(crate\\))? )?const ${name}: [a-z0-9]+ = ([0-9_*. ]+);`,
    "m",
  ).exec(rust);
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
  assert.equal(
    constant("DURATION_TOLERANCE_NS"),
    CLIP_DURATION_TOLERANCE_MS * 1e6,
  );
  assert.equal(constant("MAX_START_DELAY_NS"), MAX_CLIP_START_DELAY_MS * 1e6);
});

test("the encoder's rules read the same limits and codes, not copies", () => {
  assert.equal(rules.CLIP_MAX_BYTES, MAX_CLIP_BYTES);
  assert.equal(rules.CLIP_MAX_DURATION_MS, MAX_CLIP_DURATION_MS);
  assert.equal(rules.CLIP_MAX_LONG_SIDE, MAX_CLIP_SIDE);
  assert.equal(rules.CLIP_MIN_SIDE, MIN_CLIP_SIDE);
  assert.equal(rules.CLIP_MAX_FRAME_RATE, MAX_CLIP_FRAME_RATE);
  assert.equal(rules.CLIP_MAX_KEYFRAME_GAP_MS, MAX_CLIP_KEYFRAME_INTERVAL_MS);
  assert.equal(rules.CLIP_DURATION_TOLERANCE_MS, CLIP_DURATION_TOLERANCE_MS);
  assert.equal(rules.CLIP_MAX_LEADING_EMPTY_EDIT_MS, MAX_CLIP_START_DELAY_MS);
  // The browser lets nothing out within 16 KiB of the server's cap.
  assert.equal(rules.CLIP_UPLOAD_MAX_BYTES, 7_323_648);
  const source = readFileSync(
    "src/features/media/clip-encoder/clip-rules.ts",
    "utf8",
  );
  assert.match(source, /export type ClipRuleCode = ClipErrorCode;/);
  assert.doesNotMatch(source, /= (?:60_000|1920|7 \* 1024 \* 1024);/);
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
