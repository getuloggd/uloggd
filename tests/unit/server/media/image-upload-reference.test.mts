import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { RESOURCES } from "@/features/docs/api-reference.ts";
import {
  IMAGE_MIME_TYPES,
  IMAGE_PRESETS,
  MAX_IMAGE_INPUT_BYTES,
} from "@/server/media/user-image.ts";
import { SCREENSHOT_THUMBNAIL } from "@/server/media/screenshot-thumbnail.ts";
import {
  CLIP_ERROR_CODES,
  MAX_CLIP_BYTES,
  MAX_CLIP_DURATION_MS,
  MAX_CLIP_FRAME_RATE,
  MAX_CLIP_KEYFRAME_INTERVAL_MS,
  MAX_CLIP_SIDE,
  MIN_CLIP_SIDE,
} from "@/features/media/clip-limits.ts";

/**
 * What the reference promises about the image uploads, held to the numbers
 * and codes the code uses. The layout media quota came down from 40 images
 * and 100 MB to 15 and 10 MB, and the bound from 2048 to 1600, while the
 * reference and the docs pages kept the old numbers; nothing tied them
 * together.
 */

const root = new URL("../../../../", import.meta.url);
const read = (file: string) => readFile(new URL(file, root), "utf8");

function endpoint(slug: string, method: string, path: string) {
  const found = RESOURCES.find(
    (resource) => resource.slug === slug,
  )?.endpoints.find((entry) => entry.method === method && entry.path === path);
  assert.ok(found, `${method} ${path} is in the reference`);
  return found;
}

/** The quota as profile-layout-media.ts states it (the module is server-only). */
async function layoutQuota() {
  const source = await read(
    "src/features/profile/server/api/profile-layout-media.ts",
  );
  const limit = Number(/LAYOUT_MEDIA_LIMIT = (\d+);/.exec(source)?.[1]);
  const megabytes = Number(
    /LAYOUT_MEDIA_BYTES_LIMIT = (\d+) \* 1024 \* 1024;/.exec(source)?.[1],
  );
  assert.ok(limit > 0 && megabytes > 0, "the quota constants are readable");
  return { limit, bytes: megabytes * 1024 * 1024 };
}

/** Every code the decoder can refuse an image with. */
async function imageErrorCodes() {
  const source = await read("src/server/media/user-image.ts");
  const union = /export type UserImageErrorCode =([\s\S]*?);/.exec(source)?.[1];
  assert.ok(union, "UserImageErrorCode is readable");
  return [...union.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
}

const mb = (bytes: number) => new RegExp(`\\b${bytes / 1024 / 1024} MB\\b`);
const seconds = (ms: number) =>
  new RegExp(`\\b${ms / 1000} (segundos|seconds)\\b`);

test("the layout media reference states the quota the code keeps", async () => {
  const { limit, bytes } = await layoutQuota();
  const list = endpoint("profile", "GET", "/api/v1/profile/layout/media");
  for (const text of list.summary) {
    assert.match(text, new RegExp(`limit \\(${limit}\\)`), text);
    assert.ok(text.includes(String(bytes)), `${bytes} in "${text}"`);
  }
  const example = JSON.parse(list.example ?? "null");
  assert.equal(example?.quota?.limit, limit);
  assert.equal(example?.quota?.bytes_limit, bytes);

  const upload = endpoint("profile", "POST", "/api/v1/profile/layout/media");
  for (const text of upload.summary) {
    assert.match(text, new RegExp(`\\b${limit} im[aá]g`), text);
    assert.match(text, mb(bytes), text);
  }

  for (const page of ["profile.mdx", "profile.en.mdx", "profile.es.mdx"]) {
    const text = await read(`content/docs/resources/${page}`);
    assert.match(text, new RegExp(`\\b${limit} im[aá]g`), page);
    assert.match(text, mb(bytes), page);
    assert.ok(text.includes(`\`${bytes}\``), `${bytes} in ${page}`);
  }
});

test("the layout media reference states how an image is processed", async () => {
  const preset = IMAGE_PRESETS.layout;
  const upload = endpoint("profile", "POST", "/api/v1/profile/layout/media");
  const pages = await Promise.all(
    ["profile.mdx", "profile.en.mdx", "profile.es.mdx"].map((page) =>
      read(`content/docs/resources/${page}`),
    ),
  );
  for (const text of [...upload.summary, ...pages]) {
    assert.ok(text.includes(`${preset.width}x${preset.height}`), text);
    assert.ok(text.includes(`${preset.target / 1024} KB`), text);
    assert.match(text, mb(preset.hard));
    assert.match(text, mb(preset.animatedHard));
    assert.match(text, seconds(preset.duration));
  }
});

// The capture reference said WebP inside 2560 by 2560, 160 pixels at least
// and 12 MB at most long after the code stored an AVIF inside 1920 by 1080
// and read up to 15 MB.
test("the screenshot reference states how a capture is processed and what it reads", async () => {
  const preset = IMAGE_PRESETS.screenshot;
  const upload = endpoint("screenshots", "POST", "/api/v1/screenshots");
  for (const text of upload.summary) {
    assert.match(
      text,
      new RegExp(`\\b${preset.width} (por|by) ${preset.height}\\b`),
      text,
    );
    assert.ok(text.includes(`${preset.target / 1024} KB`), text);
    assert.match(text, mb(preset.hard), text);
    assert.match(text, /\bAVIF\b/, text);
    assert.match(
      text,
      new RegExp(`\\b${SCREENSHOT_THUMBNAIL.width} p[ií]x`),
      text,
    );
  }
  const image = upload.body?.find((param) => param.name === "image");
  assert.ok(image, "the image field is documented");
  for (const text of image.note) {
    assert.match(text, mb(MAX_IMAGE_INPUT_BYTES), text);
    for (const type of IMAGE_MIME_TYPES)
      assert.match(
        text,
        new RegExp(`\\b${type.replace("image/", "")}\\b`, "i"),
        `${type} in "${text}"`,
      );
  }

  // Every capture listing names the thumbnail, at the width it is made.
  const people = RESOURCES.find((resource) => resource.slug === "people");
  const listings = [
    endpoint("screenshots", "GET", "/api/v1/screenshots"),
    people?.endpoints.find(
      (entry) => entry.path === "/api/v1/profiles/{username}/screenshots",
    ),
  ];
  for (const listing of listings) {
    assert.ok(listing, "the listing is in the reference");
    for (const text of listing.summary) {
      assert.match(text, /\bthumbnail_url\b/, text);
      assert.match(
        text,
        new RegExp(`\\b${SCREENSHOT_THUMBNAIL.width} p[ií]x`),
        text,
      );
    }
  }
  for (const page of [
    "screenshots.mdx",
    "screenshots.en.mdx",
    "screenshots.es.mdx",
  ]) {
    const text = await read(`content/docs/resources/${page}`);
    assert.match(text, /`thumbnail_url`/, page);
    assert.match(
      text,
      new RegExp(`\\b${SCREENSHOT_THUMBNAIL.width} p[ií]x`),
      page,
    );
  }
});

test("every image refusal the uploads can give is in the reference", async () => {
  const codes = await imageErrorCodes();
  // A crop is only ever asked of an avatar or a banner the account crops
  // itself; neither route sends one.
  const reachable = codes.filter((code) => code !== "invalid_crop");
  const upload = endpoint("profile", "POST", "/api/v1/profile/layout/media");
  for (const text of upload.summary)
    for (const code of [...reachable, "sensitive_image"])
      assert.match(text, new RegExp(`\\b${code}\\b`), `${code} in "${text}"`);

  // The icon refuses an oversized file itself, before the decoder, and
  // without a reason; every other decoder code goes out as the reason.
  const icon = endpoint("account", "POST", "/api/v1/account/apps/{id}/icon");
  const avatar = IMAGE_PRESETS.avatar;
  for (const text of icon.summary) {
    for (const code of reachable.filter((code) => code !== "too_large"))
      assert.match(text, new RegExp(`\\b${code}\\b`), `${code} in "${text}"`);
    assert.ok(text.includes(`${avatar.width}x${avatar.height}`), text);
    assert.ok(text.includes(`${avatar.hard / 1024} KB`), text);
    assert.match(text, mb(avatar.animatedHard));
    assert.match(text, seconds(avatar.duration));
  }
});

/** The clip quotas as migration 0136 counts them (the database is their only home). */
async function clipQuota() {
  const source = await read("db/migrations/0136_gallery_clips.sql");
  const today = Number(/select published\.n, (\d+),/.exec(source)?.[1]);
  const held = /held\.n, (\d+), held\.total, (\d+)::bigint/.exec(source);
  const clips = Number(held?.[1]);
  const bytes = Number(held?.[2]);
  assert.ok(
    today > 0 && clips > 0 && bytes > 0,
    "the clip quotas are readable",
  );
  return { today, clips, gibibytes: bytes / 1024 ** 3 };
}

const word = (value: string | number) => new RegExp(`\\b${value}\\b`);

// A clip's rules live in three places (the native probe, the browser
// encoder, migration 0136), and the reference is a fourth that nothing else
// would hold to them.
test("the gallery reference states what a clip may be, every refusal, and the quotas", async () => {
  const { today, clips, gibibytes } = await clipQuota();
  const upload = endpoint("screenshots", "POST", "/api/v1/screenshots");
  const refusals = [
    ...CLIP_ERROR_CODES,
    "clip_poster",
    "clip_quota_daily",
    "clip_quota_total",
    "busy",
    "too_large",
    "screening_unavailable",
    "upload_failed",
  ];
  for (const text of upload.summary) {
    for (const code of refusals)
      assert.match(text, word(code), `${code} in "${text}"`);
    assert.match(text, mb(MAX_CLIP_BYTES), text);
    assert.match(text, word(`${today} clips`), text);
    assert.match(text, word(`${clips} clips`), text);
    assert.match(text, word(`${gibibytes} GiB`), text);
    assert.match(text, word(MIN_CLIP_SIDE), `the smallest side in "${text}"`);
    assert.match(text, /\bposter_ms\b/, text);
  }
  const video = upload.body?.find((param) => param.name === "video");
  assert.ok(video, "the video field is documented");
  const keyframes = String(MAX_CLIP_KEYFRAME_INTERVAL_MS / 1000);
  for (const text of video.note) {
    assert.match(text, mb(MAX_CLIP_BYTES), text);
    assert.ok(text.includes(String(MAX_CLIP_BYTES)), text);
    assert.match(text, seconds(MAX_CLIP_DURATION_MS), text);
    assert.ok(text.includes(`${MAX_CLIP_SIDE} p`), text);
    assert.match(text, word(MAX_CLIP_FRAME_RATE), text);
    assert.ok(
      text.includes(keyframes) || text.includes(keyframes.replace(".", ",")),
      `${keyframes} s between keyframes in "${text}"`,
    );
    for (const name of ["VP9", "Opus", "WebM", "H.264", "AAC", "MP4"])
      assert.ok(text.includes(name), `${name} in "${text}"`);
  }
  assert.ok(
    upload.body?.some((param) => param.name === "poster_ms"),
    "poster_ms is documented",
  );

  // Every read of the Gallery says what an item is and where a clip's video is.
  const people = RESOURCES.find((resource) => resource.slug === "people");
  const gallery = people?.endpoints.find(
    (entry) => entry.path === "/api/v1/profiles/{username}/screenshots",
  );
  assert.ok(gallery, "the gallery is in the reference");
  for (const listing of [
    endpoint("screenshots", "GET", "/api/v1/screenshots"),
    endpoint("screenshots", "GET", "/api/v1/screenshots/{id}"),
    gallery,
  ])
    for (const text of listing.summary)
      for (const field of ["kind", "video_url", "frame_rate", "video_bytes"])
        assert.match(text, word(field), `${field} in "${text}"`);
  for (const text of gallery.summary) {
    assert.match(text, /\bshot_count\b/, text);
    assert.match(text, /\bclip_count\b/, text);
    assert.ok(text.includes("kind (shots/clips)"), text);
  }

  for (const page of [
    "screenshots.mdx",
    "screenshots.en.mdx",
    "screenshots.es.mdx",
  ]) {
    const text = await read(`content/docs/resources/${page}`);
    assert.ok(
      text.includes(`\`${MAX_CLIP_BYTES}\``),
      `${MAX_CLIP_BYTES} in ${page}`,
    );
    assert.match(text, seconds(MAX_CLIP_DURATION_MS), page);
    assert.match(text, word(`${today} clips`), page);
    assert.match(text, word(`${clips} clips`), page);
    assert.match(text, word(`${gibibytes} GiB`), page);
    for (const code of ["clip_quota_daily", "clip_quota_total"])
      assert.ok(text.includes(`\`${code}\``), `${code} in ${page}`);
  }
});
