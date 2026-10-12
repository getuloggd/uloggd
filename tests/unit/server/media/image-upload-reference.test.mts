import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { RESOURCES } from "@/features/docs/api-reference.ts";
import { IMAGE_PRESETS } from "@/server/media/user-image.ts";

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
