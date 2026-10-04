import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  parseProfileCrop,
  profileCropPixels,
} from "@/features/media/profile-crop";
import { processUserImageInSlot } from "@/server/media/user-image";

test("crop geometry rejects nonfinite values, out-of-bounds areas and incorrect aspect", () => {
  for (const value of [
    null,
    { x: NaN, y: 0, width: 1, height: 1 },
    { x: -1, y: 0, width: 1, height: 1 },
    { x: 0.5, y: 0, width: 1, height: 1 },
    { x: 0, y: 0, width: 0, height: 1 },
  ])
    assert.throws(() => parseProfileCrop(value));
  assert.throws(() =>
    profileCropPixels({ x: 0, y: 0, width: 1, height: 1 }, 200, 100, "avatar"),
  );
});
for (const format of ["gif", "webp"] as const)
  test(`the selected area of every ${format} frame survives crop, transparency, timing and loop`, async () => {
    const width = 120,
      height = 80,
      frames = 3;
    const input = Buffer.alloc(width * height * frames * 4);
    for (let frame = 0; frame < frames; frame++)
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const p = ((frame * height + y) * width + x) * 4;
          input[p] = x < 40 ? 255 : frame === 0 ? 0 : 200;
          input[p + 1] = x < 40 ? 0 : frame === 0 ? 200 : 0;
          input[p + 2] = frame === 2 ? 200 : 0;
          input[p + 3] = x > 105 ? 0 : 255;
        }
    const source = await sharp(input, {
      raw: { width, height: height * frames, channels: 4, pageHeight: height },
    })
      [format]({ delay: [40, 100, 250], loop: 2 })
      .toBuffer();
    const result = await processUserImageInSlot(
      source,
      "avatar",
      `image/${format}`,
      { crop: { x: 1 / 3, y: 0, width: 2 / 3, height: 1 } },
    );
    const meta = await sharp(result.buffer).metadata();
    assert.equal(meta.width, 80);
    assert.equal(meta.pageHeight ?? meta.height, 80);
    assert.equal(meta.pages, 3);
    assert.deepEqual(meta.delay, [40, 100, 250]);
    assert.equal(meta.loop, 2);
    assert.equal(meta.hasAlpha, true);
    const raw = await sharp(result.buffer, { animated: true })
      .ensureAlpha()
      .raw()
      .toBuffer();
    const middle = (40 * 80 + 20) * 4;
    assert(
      raw[middle + 1] > 150 && raw[middle] < 50,
      "red area outside the selection was removed",
    );
    assert(raw[80 * 80 * 4 + middle] > 150, "second frame survived");
    assert(raw[2 * 80 * 80 * 4 + middle + 2] > 150, "third frame survived");
    assert.equal(raw[(40 * 80 + 79) * 4 + 3], 0, "transparent edge survived");
  });
test("static crop honours EXIF orientation before applying browser coordinates", async () => {
  const source = await sharp({
    create: { width: 120, height: 80, channels: 3, background: "blue" },
  })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  const result = await processUserImageInSlot(source, "avatar", "image/jpeg", {
    crop: { x: 0, y: 1 / 6, width: 1, height: 2 / 3 },
  });
  const meta = await sharp(result.buffer).metadata();
  assert.equal(meta.width, 80);
  assert.equal(meta.height, 80);
  assert.equal(meta.orientation, undefined);
});

for (const identical of [true, false])
  test(`consecutive duplicate GIF frames retain timing, transparency and loop (all identical: ${identical})`, async () => {
    const width = 32,
      height = 32,
      frames = 10;
    const pixels = Buffer.alloc(width * height * frames * 4);
    for (let frame = 0; frame < frames; frame++)
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const offset = ((frame * height + y) * width + x) * 4;
          pixels[offset] = identical || frame < 5 ? 220 : 0;
          pixels[offset + 2] = identical || frame < 5 ? 0 : 220;
          pixels[offset + 3] = x < 20 ? 255 : 0;
        }
    const delay = [20, 40, 60, 80, 100, 20, 40, 60, 80, 100];
    const source = await sharp(pixels, {
      animated: true,
      raw: { width, height: height * frames, channels: 4, pageHeight: height },
    })
      .gif({ delay, loop: 3, keepDuplicateFrames: true })
      .toBuffer();
    assert.equal((await sharp(source).metadata()).pages, frames);
    const result = await processUserImageInSlot(source, "avatar", "image/gif");
    const decoded = await sharp(result.buffer, { animated: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const meta = await sharp(result.buffer).metadata();
    assert.equal(meta.pages, frames);
    assert.deepEqual(meta.delay, delay);
    assert.equal(meta.loop, 3);
    for (let frame = 0; frame < frames; frame++) {
      const start = frame * width * height * 4;
      assert.equal(decoded.data[start + 25 * 4 + 3], 0);
      assert(decoded.data[start + (identical || frame < 5 ? 0 : 2)] > 180);
    }
  });
