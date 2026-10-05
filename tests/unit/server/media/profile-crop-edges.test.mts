import test from "node:test";
import assert from "node:assert/strict";
import sharp, { type Metadata } from "sharp";
import {
  cropFromPercent,
  parseProfileCrop,
  profileCropPixels,
  PROFILE_IMAGE_ASPECT,
  type ProfileImageKind,
} from "@/features/media/profile-crop";
import { processUserImageInSlot } from "@/server/media/user-image";

/**
 * What the cropper draws, the server must cut. The cropper reports its
 * selection both in pixels of the displayed image and in percent of it; the
 * displayed size is a layout box the browser rounds, so only the percent is
 * a faithful description of the selection.
 */

/** A selection the way react-image-crop reports it, clamped to the image. */
function cropper(
  kind: ProfileImageKind,
  natural: { width: number; height: number },
  rendered: number,
  place: { width: number; x: number; y: number },
) {
  const aspect = PROFILE_IMAGE_ASPECT[kind];
  const renderedHeight = (rendered * natural.height) / natural.width;
  let width = Math.min(rendered, renderedHeight * aspect) * place.width;
  let height = width / aspect;
  width = Math.min(width, rendered);
  height = Math.min(height, renderedHeight);
  const x = (rendered - width) * place.x;
  const y = (renderedHeight - height) * place.y;
  return {
    pixel: { x, y, width, height },
    percent: {
      x: (x / rendered) * 100,
      y: (y / renderedHeight) * 100,
      width: (width / rendered) * 100,
      height: (height / renderedHeight) * 100,
    },
    // HTMLImageElement.width / height: the layout box, rounded.
    layout: { width: Math.round(rendered), height: Math.round(renderedHeight) },
  };
}

function assertCut(
  box: { left: number; top: number; width: number; height: number },
  kind: ProfileImageKind,
  natural: { width: number; height: number },
  selection: { x: number; y: number; width: number; height: number },
) {
  assert(Number.isInteger(box.left) && Number.isInteger(box.top));
  assert(box.width > 0 && box.height > 0);
  if (kind === "banner") assert.equal(box.width * 3, box.height * 8, "8:3");
  else assert.equal(box.width, box.height, "1:1");
  assert(box.left >= 0 && box.top >= 0, "inside the image");
  assert(box.left + box.width <= natural.width, "inside the image");
  assert(box.top + box.height <= natural.height, "inside the image");
  const tolerance = 1e-6;
  assert(
    box.left >= selection.x * natural.width - tolerance,
    "inside the selection",
  );
  assert(
    box.top >= selection.y * natural.height - tolerance,
    "inside the selection",
  );
  assert(
    box.left + box.width <=
      (selection.x + selection.width) * natural.width + tolerance,
    "inside the selection",
  );
  assert(
    box.top + box.height <=
      (selection.y + selection.height) * natural.height + tolerance,
    "inside the selection",
  );
}

test("the reported bug: a valid selection against an edge sums past 1 when divided by the rounded layout size", () => {
  // A 1000 x 375 banner shown 333.4 px wide: the layout box rounds to 333.
  const natural = { width: 1000, height: 375 };
  const drawn = cropper("banner", natural, 333.4, { width: 1, x: 1, y: 0 });
  const legacy = {
    x: drawn.pixel.x / drawn.layout.width,
    y: drawn.pixel.y / drawn.layout.height,
    width: drawn.pixel.width / drawn.layout.width,
    height: drawn.pixel.height / drawn.layout.height,
  };
  assert(
    legacy.x + legacy.width > 1.000001,
    "the old normalisation overflowed",
  );
  const geometry = parseProfileCrop(cropFromPercent(drawn.percent));
  assertCut(
    profileCropPixels(geometry, natural.width, natural.height, "banner"),
    "banner",
    natural,
    geometry,
  );
});

test("float noise at the edges is clamped; anything really outside is refused", () => {
  assert.deepEqual(
    parseProfileCrop({ x: -0.0000001, y: 0, width: 1.0000001, height: 0.5 }),
    { x: 0, y: 0, width: 1, height: 0.5 },
  );
  const right = parseProfileCrop({ x: 0.5, y: 0, width: 0.5000001, height: 1 });
  assert.equal(right.x + right.width, 1);
  for (const value of [
    null,
    "crop",
    { x: NaN, y: 0, width: 1, height: 1 },
    { x: 0, y: 0, width: Infinity, height: 1 },
    { x: -0.01, y: 0, width: 0.5, height: 0.5 },
    { x: 0.6, y: 0, width: 0.5, height: 0.5 },
    { x: 0, y: 0.2, width: 0.5, height: 0.81 },
    { x: 0, y: 0, width: 0, height: 1 },
    { x: 0, y: 0, width: 0.5, height: -0.1 },
  ])
    assert.throws(
      () => parseProfileCrop(value),
      /invalid_crop/,
      JSON.stringify(value),
    );
});

test("a selection that is not the required shape is still refused", () => {
  assert.throws(() =>
    profileCropPixels({ x: 0, y: 0, width: 1, height: 1 }, 200, 100, "avatar"),
  );
  assert.throws(() =>
    profileCropPixels({ x: 0, y: 0, width: 1, height: 1 }, 300, 300, "banner"),
  );
});

const placements = {
  "touching the left": { width: 0.6, x: 0, y: 0.5 },
  "touching the right": { width: 0.6, x: 1, y: 0.5 },
  "the full width": { width: 1, x: 0, y: 0.5 },
  "touching the top": { width: 0.7, x: 0.3, y: 0 },
  "touching the bottom": { width: 0.7, x: 0.3, y: 1 },
  "in a corner": { width: 0.5, x: 1, y: 1 },
};
const sources = {
  "portrait source": { width: 900, height: 1600 },
  "landscape source": { width: 3000, height: 1200 },
  "odd dimensions": { width: 1001, height: 377 },
  "small odd source": { width: 127, height: 93 },
};
for (const kind of ["banner", "avatar"] as const)
  for (const [sourceName, natural] of Object.entries(sources))
    for (const [placeName, place] of Object.entries(placements))
      test(`${kind}, ${sourceName}, ${placeName}: cut exactly in shape, inside the selection`, () => {
        for (const rendered of [343.5, 360, 412.8, 640, 777.7]) {
          const drawn = cropper(kind, natural, rendered, place);
          const geometry = parseProfileCrop(cropFromPercent(drawn.percent));
          assertCut(
            profileCropPixels(geometry, natural.width, natural.height, kind),
            kind,
            natural,
            geometry,
          );
        }
      });

test("any selection the cropper can draw is accepted, on any layout size", () => {
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
  };
  for (let index = 0; index < 5000; index++) {
    const kind = random() < 0.5 ? "banner" : "avatar";
    const natural = {
      width: 40 + Math.floor(random() * 4000),
      height: 40 + Math.floor(random() * 4000),
    };
    // Phone to desktop widths, fractional as CSS produces them.
    const rendered = 280 + random() * 900 + random();
    const drawn = cropper(kind, natural, rendered, {
      width: 0.15 + random() * 0.85,
      x: random() < 0.2 ? 0 : random() < 0.25 ? 1 : random(),
      y: random() < 0.2 ? 0 : random() < 0.25 ? 1 : random(),
    });
    // The cropper's own minimum: one block of the shape in source pixels.
    const blocks =
      kind === "banner"
        ? Math.min(
            ((drawn.percent.width / 100) * natural.width) / 8,
            ((drawn.percent.height / 100) * natural.height) / 3,
          )
        : Math.min(
            (drawn.percent.width / 100) * natural.width,
            (drawn.percent.height / 100) * natural.height,
          );
    if (blocks < 2) continue;
    const geometry = parseProfileCrop(cropFromPercent(drawn.percent));
    assertCut(
      profileCropPixels(geometry, natural.width, natural.height, kind),
      kind,
      natural,
      geometry,
    );
  }
});

/* The pipeline itself: original -> crop -> resize -> encode, with real bytes. */

const banner = (meta: Metadata) => {
  const height = meta.pageHeight ?? meta.height!;
  assert.equal(meta.width! * 3, height * 8, "8:3 out");
  assert(meta.width! <= 1600 && height <= 600);
};

async function solid(
  width: number,
  height: number,
  format: "jpeg" | "png" | "webp",
) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 30, g: 120, b: 200 },
    },
  })
    [format]()
    .toBuffer();
}

test("a banner from a portrait photo, full width, comes out 8:3", async () => {
  const source = await solid(900, 1600, "jpeg");
  const drawn = cropper("banner", { width: 900, height: 1600 }, 412.8, {
    width: 1,
    x: 0,
    y: 0.4,
  });
  const result = await processUserImageInSlot(source, "banner", "image/jpeg", {
    crop: parseProfileCrop(cropFromPercent(drawn.percent)),
  });
  banner(await sharp(result.buffer).metadata());
});

test("a wide banner against the bottom edge comes out at exactly 1600 x 600", async () => {
  const source = await solid(3000, 1200, "png");
  const drawn = cropper("banner", { width: 3000, height: 1200 }, 777.7, {
    width: 1,
    x: 0,
    y: 1,
  });
  const result = await processUserImageInSlot(source, "banner", "image/png", {
    crop: parseProfileCrop(cropFromPercent(drawn.percent)),
  });
  const meta = await sharp(result.buffer).metadata();
  assert.equal(meta.width, 1600);
  assert.equal(meta.height, 600);
});

test("a WebP banner with odd dimensions against the right edge", async () => {
  const source = await solid(1001, 377, "webp");
  const drawn = cropper("banner", { width: 1001, height: 377 }, 343.5, {
    width: 0.8,
    x: 1,
    y: 0.5,
  });
  const result = await processUserImageInSlot(source, "banner", "image/webp", {
    crop: parseProfileCrop(cropFromPercent(drawn.percent)),
  });
  banner(await sharp(result.buffer).metadata());
});

test("a rotated JPEG (EXIF 6) banner is cut in the orientation the browser showed", async () => {
  // Stored 1600 x 900, shown upright as 900 x 1600.
  const source = await sharp({
    create: { width: 1600, height: 900, channels: 3, background: "teal" },
  })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  const drawn = cropper("banner", { width: 900, height: 1600 }, 360, {
    width: 1,
    x: 0,
    y: 1,
  });
  const result = await processUserImageInSlot(source, "banner", "image/jpeg", {
    crop: parseProfileCrop(cropFromPercent(drawn.percent)),
  });
  const meta = await sharp(result.buffer).metadata();
  banner(meta);
  assert.equal(meta.orientation, undefined);
});

for (const format of ["gif", "webp"] as const)
  test(`an animated ${format} banner and avatar keep every frame in shape`, async () => {
    const width = 301,
      height = 151,
      frames = 3;
    // Each frame its own colour, so no encoder merges them as duplicates.
    const input = Buffer.alloc(width * height * frames * 4, 255);
    for (let frame = 0; frame < frames; frame++)
      input.fill(
        Buffer.from([frame * 100, 200 - frame * 80, 40, 255]),
        frame * width * height * 4,
        (frame + 1) * width * height * 4,
      );
    const source = await sharp(input, {
      raw: { width, height: height * frames, channels: 4, pageHeight: height },
    })
      [format]({ delay: [50, 50, 50], loop: 0 })
      .toBuffer();
    for (const kind of ["banner", "avatar"] as const) {
      const drawn = cropper(kind, { width, height }, 412.8, {
        width: 1,
        x: 1,
        y: 1,
      });
      const result = await processUserImageInSlot(
        source,
        kind,
        `image/${format}`,
        { crop: parseProfileCrop(cropFromPercent(drawn.percent)) },
      );
      const meta = await sharp(result.buffer).metadata();
      assert.equal(meta.pages, frames);
      if (kind === "banner") banner(meta);
      else assert.equal(meta.width, meta.pageHeight ?? meta.height);
    }
  });

test("an avatar from a small odd source in a corner is square", async () => {
  const source = await solid(127, 93, "png");
  const drawn = cropper("avatar", { width: 127, height: 93 }, 343.5, {
    width: 0.5,
    x: 1,
    y: 1,
  });
  const result = await processUserImageInSlot(source, "avatar", "image/png", {
    crop: parseProfileCrop(cropFromPercent(drawn.percent)),
  });
  const meta = await sharp(result.buffer).metadata();
  assert.equal(meta.width, meta.height);
});
