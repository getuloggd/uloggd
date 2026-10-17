import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {
  makeScreenshotThumbnail,
  makeScreenshotThumbnailInSlot,
  storeScreenshotThumbnail,
  SCREENSHOT_THUMBNAIL,
  type ScreenshotThumbnail,
} from "@/server/media/screenshot-thumbnail.ts";
import {
  InvalidUserImageError,
  processUserImage,
} from "@/server/media/user-image.ts";
import {
  createBlobStore,
  type BlobTransport,
} from "@/integrations/square/blob-storage-core.ts";
import { MEDIA_KEY } from "@/features/media/media-url.ts";
import { PutObjectCommand } from "@aws-sdk/client-s3";

/**
 * The capture thumbnail (migration 0133): a roughly 640px wide WebP made at
 * upload from the processed picture, and by the backfill from the stored
 * one. These pin what the grids rely on: the size bound without enlarging,
 * the format, the orientation the full picture is shown in, and that a
 * thumbnail that cannot be made never stops a capture being published.
 */
const OWNER = "11111111-1111-4111-8111-111111111111";

const picture = (width: number, height: number) =>
  sharp({
    create: { width, height, channels: 3, background: "#2266aa" },
  });

async function describe(thumbnail: ScreenshotThumbnail) {
  const metadata = await sharp(thumbnail.buffer).metadata();
  return {
    format: metadata.format,
    width: metadata.width,
    height: metadata.height,
    pages: metadata.pages ?? 1,
    exif: metadata.exif,
  };
}

test("a processed 1920x1080 capture becomes a 640x360 WebP", async () => {
  const processed = await processUserImage(
    await picture(2400, 1350).png().toBuffer(),
    "screenshot",
    "image/png",
  );
  assert.equal(processed.extension, "avif");
  const thumbnail = await makeScreenshotThumbnail(processed.buffer);
  assert.equal(thumbnail.extension, "webp");
  assert.equal(thumbnail.contentType, "image/webp");
  assert.deepEqual(
    { width: thumbnail.width, height: thumbnail.height },
    { width: 640, height: 360 },
  );
  assert.equal(thumbnail.optimizedBytes, thumbnail.buffer.length);
  assert.deepEqual(await describe(thumbnail), {
    format: "webp",
    width: 640,
    height: 360,
    pages: 1,
    exif: undefined,
  });
});

test("a small picture is never enlarged", async () => {
  const thumbnail = await makeScreenshotThumbnailInSlot(
    await picture(300, 200).png().toBuffer(),
  );
  assert.deepEqual(
    { width: thumbnail.width, height: thumbnail.height },
    { width: 300, height: 200 },
  );
});

test("a portrait capture keeps 640 wide, and a very tall one is bounded", async () => {
  const portrait = await makeScreenshotThumbnailInSlot(
    await picture(720, 1080).webp().toBuffer(),
  );
  assert.deepEqual(
    { width: portrait.width, height: portrait.height },
    { width: 640, height: 960 },
  );
  // Legacy captures were never resized; a strip this tall is bounded by
  // the height, still inside the 2560 the database accepts.
  const strip = await makeScreenshotThumbnailInSlot(
    await picture(1000, 5000).jpeg().toBuffer(),
  );
  assert.equal(strip.height, SCREENSHOT_THUMBNAIL.height);
  assert.equal(strip.width, 256);
});

test("a legacy picture is oriented as it is shown, and loses its EXIF", async () => {
  const rotated = await picture(1600, 900)
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const thumbnail = await makeScreenshotThumbnailInSlot(rotated);
  // Shown upright as 900x1600, so 640 wide.
  assert.equal(thumbnail.width, 640);
  assert.equal(thumbnail.height, 1138);
  assert.equal((await describe(thumbnail)).exif, undefined);
});

test("an animated legacy picture gives its first frame", async () => {
  const pixels = Buffer.alloc(64 * 128 * 4, 200);
  const gif = await sharp(pixels, {
    raw: { width: 64, height: 128, channels: 4, pageHeight: 64 },
  })
    .gif({ delay: [100, 100] })
    .toBuffer();
  const thumbnail = await makeScreenshotThumbnailInSlot(gif);
  assert.deepEqual(
    { width: thumbnail.width, height: thumbnail.height },
    { width: 64, height: 64 },
  );
  assert.equal((await describe(thumbnail)).pages, 1);
});

test("what is not a picture the pipeline reads is refused as such", async () => {
  for (const source of [
    Buffer.alloc(0),
    Buffer.from("not an image at all"),
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"/>',
    ),
    // A PNG cut off after its header: nothing to decode.
    (await picture(64, 64).png().toBuffer()).subarray(0, 40),
  ])
    await assert.rejects(
      makeScreenshotThumbnailInSlot(source),
      InvalidUserImageError,
    );
});

test("the thumbnail is stored as a capture's own key, which 0133 accepts", async () => {
  const sent: PutObjectCommand[] = [];
  const transport = {
    send: async (command: unknown) => {
      assert.ok(command instanceof PutObjectCommand);
      sent.push(command);
      return {};
    },
  } as unknown as BlobTransport;
  const thumbnail = await makeScreenshotThumbnailInSlot(
    await picture(1920, 1080).png().toBuffer(),
  );
  const { key } = await createBlobStore(transport, "public").upload(
    thumbnail,
    OWNER,
    "screenshot",
  );
  // screenshots/<owner>/<uuid>.webp: the shape newMediaKey gives and the
  // column's check requires.
  assert.match(
    key,
    /^screenshots\/11111111-1111-4111-8111-111111111111\/[0-9a-f-]{36}\.webp$/,
  );
  assert.ok(MEDIA_KEY.test(key));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].input.ContentType, "image/webp");
  assert.equal(sent[0].input.Body, thumbnail.buffer);
});

test("at upload a thumbnail is stored and described for the insert", async () => {
  const source = await picture(1920, 1080).png().toBuffer();
  const uploaded: ScreenshotThumbnail[] = [];
  const stored = await storeScreenshotThumbnail(
    () => source,
    async (image) => {
      uploaded.push(image);
      return { key: `screenshots/${OWNER}/thumb.webp` };
    },
  );
  assert.deepEqual(stored, {
    key: `screenshots/${OWNER}/thumb.webp`,
    width: 640,
    height: 360,
  });
  assert.equal(uploaded.length, 1);
  assert.equal(uploaded[0].contentType, "image/webp");
});

test("a thumbnail that cannot be made or stored never stops the upload", async () => {
  let uploads = 0;
  const upload = async () => {
    uploads += 1;
    return { key: "never" };
  };
  // The draft's picture could not be read back.
  assert.equal(
    await storeScreenshotThumbnail(async () => {
      throw new Error("image unavailable or too large");
    }, upload),
    null,
  );
  // The picture did not decode, or the image slot was busy.
  assert.equal(
    await storeScreenshotThumbnail(
      () => Buffer.from("x"),
      upload,
      async () => {
        throw new InvalidUserImageError("image could not be decoded");
      },
    ),
    null,
  );
  assert.equal(uploads, 0, "nothing is uploaded without a thumbnail");
  // Storage refused the file.
  assert.equal(
    await storeScreenshotThumbnail(
      async () => picture(64, 64).png().toBuffer(),
      async () => {
        throw new Error("SlowDown");
      },
    ),
    null,
  );
});
