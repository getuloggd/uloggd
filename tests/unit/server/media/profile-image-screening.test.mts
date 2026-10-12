import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import sharp from "sharp";
import {
  classifyPublishedImage,
  InvalidProfileImageError,
  screenProfileImage,
} from "@/server/media/server-image-screening.ts";

test("the server classifies the same normalized bytes it publishes", async () => {
  const source = await readFile("public/logo.jpg");
  const result = await screenProfileImage(source, "avatar");
  const metadata = await sharp(result.processed).metadata();
  assert.equal(metadata.format, "heif");
  assert.equal(metadata.compression, "av1");
  assert.ok((metadata.width ?? 0) <= 512);
  assert.equal(result.verdict.checked, true);
  assert.equal(result.verdict.sensitive, false);
  const published = await classifyPublishedImage(result.processed);
  assert.equal(published.checked, true);
  assert.equal(published.sensitive, false);
});

test("safe animation retains every frame and its timing after server screening", async () => {
  const pixels = Buffer.alloc(24);
  pixels.fill(255, 0, 12);
  const animated = await sharp(pixels, {
    raw: { width: 2, height: 4, channels: 3, pageHeight: 2 },
  })
    .gif({ loop: 0, delay: [100, 250] })
    .toBuffer();
  assert.equal((await sharp(animated).metadata()).pages, 2);
  const result = await screenProfileImage(animated, "avatar");
  const published = await sharp(result.processed).metadata();
  assert.equal(published.pages, 2);
  assert.deepEqual(published.delay, [100, 250]);
  assert.equal(result.verdict.sensitive, false);
  assert.equal(result.verdict.checked, true);
});

test("a layout image is screened on the bytes it publishes, as an avatar is", async () => {
  // The route refuses on verdict.sensitive; this is the path that produces it.
  const source = await readFile("public/logo.jpg");
  const result = await screenProfileImage(source, "layout", "image/jpeg");
  const metadata = await sharp(result.processed).metadata();
  assert.equal(metadata.format, "heif");
  assert.ok((metadata.width ?? 0) <= 2048 && (metadata.height ?? 0) <= 2048);
  assert.equal(result.image.animated, false);
  assert.equal(result.verdict.checked, true);
  assert.equal(result.verdict.sensitive, false);
  assert.equal(
    (await classifyPublishedImage(result.processed)).sensitive,
    result.verdict.sensitive,
  );
});

test("invalid image bytes remain rejected", async () => {
  await assert.rejects(
    screenProfileImage(Buffer.from("not a GIF"), "avatar"),
    InvalidProfileImageError,
  );
});

test("an animation is screened on a spread sample, not every frame", async () => {
  const { sampleFrames, ANIMATION_SAMPLE_FRAMES } =
    await import("@/server/media/server-image-screening");
  assert.deepEqual(sampleFrames(1), [0]);
  assert.deepEqual(sampleFrames(3), [0, 1, 2]);
  const long = sampleFrames(300);
  assert.equal(long.length, ANIMATION_SAMPLE_FRAMES);
  assert.equal(long[0], 0, "the first frame");
  assert.equal(long.at(-1), 299, "the last frame");
  assert.deepEqual(
    long,
    [...long].sort((a, b) => a - b),
  );
});
