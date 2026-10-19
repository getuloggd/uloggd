import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { clipDurationText } from "@/components/shared/clip-marks";
import { ScreenshotsBlock } from "@/features/profile/components/layout/blocks/media-blocks";
import { createBlock } from "@/features/profile/layout/layout-blocks";
import type { ProfileBundle } from "@/features/profile/layout/block-data";
import type { ScreenshotPreview } from "@/features/screenshots/screenshot-types";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The profile's gallery block, stored as "screenshots": shots and clips
 * together. A clip is its poster with the play mark and its length, and
 * leads to its own page; the profile never plays a video by itself. An item
 * from a replica on the build before clips says no kind and is a shot.
 */

const bundle = {
  profile: { id: "8f9a2c7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b", username: "ana" },
} as ProfileBundle;

function shot(extra: Partial<ScreenshotPreview> = {}): ScreenshotPreview {
  return {
    id: "1",
    public_id: "ShotOne123",
    igdb_id: 1,
    game_slug: "hollow-knight",
    // A local path: next/image refuses remote hosts outside a Next build.
    image_url: "/test/shot.avif",
    thumbnail_url: null,
    thumbnail_width: null,
    thumbnail_height: null,
    description: null,
    contains_spoilers: false,
    sensitive: false,
    width: 1920,
    height: 1080,
    created_at: "2026-10-19T00:00:00.000Z",
    ...extra,
  };
}

const clip = (extra: Partial<ScreenshotPreview> = {}) =>
  shot({
    id: "2",
    public_id: "ClipOne123",
    kind: "clip",
    image_url: "/test/poster.avif",
    video_url: "https://media.test/clips/clip.webm",
    duration_ms: 42_000,
    ...extra,
  });

function render(data: ScreenshotPreview[], lang: UiLang = "pt-BR") {
  const block = createBlock("screenshots", "gallery1");
  return renderToStaticMarkup(
    createElement(ScreenshotsBlock, {
      block,
      data,
      bundle,
      lang,
      placement: "main",
    } as Parameters<typeof ScreenshotsBlock>[0]),
  ).replace(/<!-- -->/g, "");
}

/** Each tile's link, as its opening tag and what is inside it. */
function tiles(html: string) {
  return [...html.matchAll(/<li[^>]*>(<a[\s\S]*?<\/a>)<\/li>/g)].map(
    (match) => match[1],
  );
}

test("a clip's length reads as a player writes it", () => {
  assert.equal(clipDurationText(42_000), "0:42");
  assert.equal(clipDurationText(60_000), "1:00");
  assert.equal(clipDurationText(9_400), "0:09");
  // Never a length of nothing.
  assert.equal(clipDurationText(300), "0:01");
});

test("the block is the gallery, and leads to it", () => {
  const html = render([shot()]);
  assert.match(html, /<h2[^>]*>Galeria<\/h2>/);
  assert.match(html, /href="\/pt-BR\/gallery\/ana"[^>]*>Ver tudo</);
  assert.match(render([shot()], "en"), /<h2[^>]*>Gallery<\/h2>/);
  assert.match(render([shot()], "es"), /<h2[^>]*>Galería<\/h2>/);
  assert.doesNotMatch(html, /captur|\/shots\//i);
});

test("a clip is its poster, the play mark and its length, and opens its page", () => {
  const [plain, video] = tiles(render([shot(), clip()]));
  assert.match(plain, /href="\/pt-BR\/shot\/ShotOne123"/);
  assert.match(plain, /aria-label="Abrir shot de Hollow Knight"/);
  assert.doesNotMatch(plain, /lucide-play|0:42/);

  assert.match(video, /href="\/pt-BR\/clip\/ClipOne123"/);
  assert.match(video, /aria-label="Abrir clip de Hollow Knight"/);
  assert.match(video, /poster\.avif/);
  assert.match(video, /lucide-play/);
  assert.match(video, />0:42</);
  // Never a player on the profile.
  assert.doesNotMatch(video, /<video/);
});

test("a veiled clip keeps its length but leaves the centre to the veil", () => {
  const [video] = tiles(render([clip({ contains_spoilers: true })]));
  assert.match(video, /data-veil="spoiler"/);
  assert.match(video, />0:42</);
  assert.doesNotMatch(video, /lucide-play/);
});

test("an item that says no kind is a shot", () => {
  const [item] = tiles(
    render([shot({ kind: undefined, video_url: undefined })]),
  );
  assert.match(item, /href="\/pt-BR\/shot\//);
  assert.doesNotMatch(item, /lucide-play/);
});
