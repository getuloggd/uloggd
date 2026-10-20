import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  VISIBILITY_MARKS,
  cardFactTimeClass,
  cardFactsLineClass,
} from "@/components/shared/card-caption";
import { VISIBILITY_MARKS as SELECT_MARKS } from "@/components/shared/visibility-select";
import { GalleryTile } from "@/features/screenshots/components/shots-gallery";
import type { ScreenshotPreview } from "@/features/screenshots/screenshot-types";
import type { Visibility } from "@/features/privacy/visibility";
import { cn } from "@/shared/utils/utils";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * Who a Galeria item is shown to, under its tile. The gallery's answer
 * carries the visibility to the owner alone, so the owner's tiles say it,
 * as a list card does: the first of the facts, the visibility control's mark
 * and its word, "Público" included. A visitor's tiles say nothing of it. The
 * picture's name says it after what the tile is, when it is not everybody.
 * It used to be a mark over the picture's corner, shown only when the item
 * was not public.
 */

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
    public_id: "ClipOne123",
    kind: "clip",
    video_url: "/test/clip.webm",
    duration_ms: 42_000,
    ...extra,
  });

function render(item: ScreenshotPreview, lang: UiLang = "pt-BR") {
  return renderToStaticMarkup(
    createElement(GalleryTile, {
      shot: item,
      name: "Hollow Knight",
      lang,
      removal: null,
      like: { like_count: 3, liked_by_viewer: false },
      comments: 2,
      revealed: false,
      gone: false,
      previews: false,
      paused: false,
      onOpen() {},
      onReveal() {},
      onGone() {},
    }),
  ).replace(/<!-- -->/g, "");
}

/** The row of facts and what it holds. */
function facts(html: string) {
  const row =
    /<div class="([^"]*\bscreenshot-gallery-meta\b[^"]*)">([\s\S]*?)<\/div>/.exec(
      html,
    );
  assert.ok(row, "the facts row");
  return { className: row[1], inner: row[2] };
}

/** What the picture is called. */
const pictureName = (html: string) =>
  /<button[^>]*aria-label="([^"]*)"/.exec(html)?.[1];

/** The mark the visibility control draws for an answer, as the fact draws it. */
const mark = (visibility: Visibility) =>
  renderToStaticMarkup(
    createElement(VISIBILITY_MARKS[visibility], {
      size: 11,
      className: "flex-none",
    }),
  );

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("the visibility control and the cards draw one set of marks", () => {
  assert.equal(SELECT_MARKS, VISIBILITY_MARKS);
  assert.deepEqual(Object.keys(VISIBILITY_MARKS).sort(), [
    "FOLLOWERS",
    "PRIVATE",
    "PUBLIC",
  ]);
});

test("the owner's tile says who sees it first, in its words", () => {
  const cases: [Visibility, UiLang, string][] = [
    ["PUBLIC", "pt-BR", "Público"],
    ["PRIVATE", "pt-BR", "Privado"],
    ["FOLLOWERS", "pt-BR", "Seguidores"],
    ["PUBLIC", "en", "Public"],
    ["PRIVATE", "en", "Private"],
    ["PUBLIC", "es", "Público"],
    ["PRIVATE", "es", "Privado"],
  ];
  for (const [visibility, lang, word] of cases) {
    const { inner } = facts(render(shot({ visibility }), lang));
    // The mark, then the word, then the time and the two counts.
    assert.match(
      inner,
      new RegExp(
        `^<span class="[^"]*">${escape(mark(visibility))}<span class="truncate">${escape(word)}</span></span><time [^>]*>[^<]*</time><a [^>]*>[\\s\\S]*</a><a [^>]*>[\\s\\S]*</a>$`,
      ),
      `${visibility} in ${lang}`,
    );
  }
});

test("a visitor's tile says nothing of who sees it", () => {
  for (const lang of ["pt-BR", "en", "es"] as const) {
    const html = render(shot(), lang);
    const { inner } = facts(html);
    // The time first, then the two counts.
    assert.match(
      inner,
      /^<time [^>]*>[^<]*<\/time><a [^>]*>[\s\S]*<\/a><a [^>]*>[\s\S]*<\/a>$/,
    );
    assert.doesNotMatch(
      html,
      /Público|Public|Privado|Private|Seguidores|Followers/,
    );
    for (const visibility of ["PUBLIC", "PRIVATE", "FOLLOWERS"] as const)
      assert.ok(!html.includes(mark(visibility)), visibility);
  }
});

test("the picture's name says who sees it, after what it is, when it is not everybody", () => {
  // Everybody is what a gallery is: nothing is added, for the owner either.
  assert.equal(
    pictureName(render(shot({ visibility: "PUBLIC" }))),
    "Ver shot de Hollow Knight em tela cheia",
  );
  assert.equal(
    pictureName(render(shot())),
    "Ver shot de Hollow Knight em tela cheia",
  );
  assert.equal(
    pictureName(render(shot({ visibility: "PRIVATE" }))),
    "Ver shot de Hollow Knight em tela cheia (Privado)",
  );
  // After the clip's length.
  assert.equal(
    pictureName(render(clip({ visibility: "FOLLOWERS" }), "en")),
    "Watch clip from Hollow Knight, duration 0:42 (Followers)",
  );
  assert.equal(
    pictureName(render(clip({ visibility: "PRIVATE" }), "es")),
    "Ver el clip de Hollow Knight, duración 0:42 (Privado)",
  );
});

test("the facts stay on one line, the time giving way first", () => {
  const html = render(shot({ visibility: "FOLLOWERS" }));
  const { className, inner } = facts(html);
  assert.equal(className, cn("screenshot-gallery-meta", cardFactsLineClass));
  assert.doesNotMatch(className, /\bflex-wrap\b/);
  assert.match(inner, new RegExp(`<time class="${escape(cardFactTimeClass)}"`));
  // The counts are never cut.
  assert.equal(inner.match(/<a [^>]*class="[^"]*\bflex-none\b/g)?.length, 2);
});
