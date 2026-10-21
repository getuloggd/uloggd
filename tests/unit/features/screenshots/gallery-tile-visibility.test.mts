import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  VISIBILITY_MARKS,
  cardFactTimeClass,
  cardFactsLineClass,
  cardFactsRowClass,
} from "@/components/shared/card-caption";
import { reactionsClass } from "@/components/shared/reaction-classes";
import { VISIBILITY_MARKS as SELECT_MARKS } from "@/components/shared/visibility-select";
import { StaffProvider } from "@/features/moderation/components/staff-context";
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

function render(
  item: ScreenshotPreview,
  lang: UiLang = "pt-BR",
  {
    viewerId = null,
    like = { like_count: 3, liked_by_viewer: false },
  }: {
    viewerId?: string | null;
    like?: { like_count: number; liked_by_viewer: boolean };
  } = {},
) {
  // The site's frame says who is reading, as it does on the page.
  return renderToStaticMarkup(
    createElement(
      StaffProvider,
      { signedIn: Boolean(viewerId), viewerId } as Parameters<
        typeof StaffProvider
      >[0],
      createElement(GalleryTile, {
        shot: item,
        name: "Hollow Knight",
        lang,
        removal: null,
        like,
        comments: 2,
        revealed: false,
        gone: false,
        previews: false,
        paused: false,
        onOpen() {},
        onReveal() {},
        onGone() {},
      }),
    ),
  ).replace(/<!-- -->/g, "");
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The line of facts: its own class, the facts' class and what they hold,
 * and the like and the comment at its end.
 */
function facts(html: string) {
  const row = new RegExp(
    `<div class="([^"]*\\bscreenshot-gallery-meta\\b[^"]*)"><span class="([^"]*)">([\\s\\S]*?)</span>(<span class="${escape(reactionsClass("card"))}">[\\s\\S]*?</span>)</div>`,
  ).exec(html);
  assert.ok(row, "the facts row");
  return {
    className: row[1],
    factsClass: row[2],
    inner: row[3],
    reactions: row[4],
  };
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
    const { inner, reactions } = facts(
      render(shot({ visibility }), lang, { viewerId: "owner" }),
    );
    // The mark, then the word, then the time; the like and the comment at
    // the line's end.
    assert.match(
      inner,
      new RegExp(
        `^<span class="[^"]*">${escape(mark(visibility))}<span class="truncate">${escape(word)}</span></span><time [^>]*>[^<]*</time>$`,
      ),
      `${visibility} in ${lang}`,
    );
    assert.match(
      reactions,
      /^<span [^>]*><button [^>]*>[\s\S]*<\/button><a [^>]*>[\s\S]*<\/a><\/span>$/,
    );
  }
});

test("a visitor's tile says nothing of who sees it", () => {
  for (const lang of ["pt-BR", "en", "es"] as const) {
    const html = render(shot(), lang);
    const { inner } = facts(html);
    // The time alone, the like and the comment after it.
    assert.match(inner, /^<time [^>]*>[^<]*<\/time>$/);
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
  const { className, factsClass, inner, reactions } = facts(html);
  assert.equal(className, cn(cardFactsRowClass, "screenshot-gallery-meta"));
  assert.equal(factsClass, cn(cardFactsLineClass, "min-w-0 flex-1"));
  assert.doesNotMatch(className, /\bflex-wrap\b/);
  assert.doesNotMatch(factsClass, /\bflex-wrap\b/);
  assert.match(inner, new RegExp(`<time class="${escape(cardFactTimeClass)}"`));
  // The buttons are never cut: neither they nor their group shrink.
  assert.match(reactions, /^<span class="[^"]*\bflex-none\b/);
  assert.equal(
    reactions.match(/<a [^>]*class="[^"]*\bflex-none\b/g)?.length,
    2,
  );
});

test("the tile's like and comment are the site's buttons, beside the picture rather than in it", () => {
  for (const [lang, like, comments] of [
    [
      "pt-BR",
      "Curtir o shot de Hollow Knight",
      "2 comentários no shot de Hollow Knight",
    ],
    [
      "en",
      "Like the shot from Hollow Knight",
      "2 comments on the shot from Hollow Knight",
    ],
    [
      "es",
      "Dar me gusta al shot de Hollow Knight",
      "2 comentarios en el shot de Hollow Knight",
    ],
  ] as const) {
    const { reactions } = facts(render(shot(), lang, { viewerId: "reader" }));
    assert.match(
      reactions,
      new RegExp(
        `<button (?=[^>]*aria-label="${escape(like)}")(?=[^>]*aria-pressed="false")(?=[^>]*data-reaction="like")`,
      ),
      lang,
    );
    assert.match(reactions, /<span aria-hidden="true">3<\/span>/);
    assert.match(
      reactions,
      new RegExp(
        `<a (?=[^>]*aria-label="${escape(comments)}")[^>]*href="/${lang}/shot/ShotOne123#content-comments-title"`,
      ),
      lang,
    );
  }
  // The reader's own like: pressed, in the liked colour, its heart filled.
  const { reactions } = facts(
    render(shot(), "pt-BR", {
      viewerId: "reader",
      like: { like_count: 1, liked_by_viewer: true },
    }),
  );
  assert.match(
    reactions,
    /<button (?=[^>]*aria-pressed="true")(?=[^>]*data-liked="true")/,
  );
  assert.match(reactions, /fill="currentColor"/);
  // A clip's are named for the clip.
  assert.match(
    facts(render(clip(), "pt-BR", { viewerId: "reader" })).reactions,
    /aria-label="Curtir o clip de Hollow Knight"/,
  );
  // The picture's button holds no other control.
  const html = render(shot(), "pt-BR", { viewerId: "reader" });
  const picture =
    /<button[^>]*data-context-action="image"[\s\S]*?<\/button>/.exec(html)?.[0];
  assert.ok(picture, "the picture's button");
  assert.doesNotMatch(picture.slice(7), /<(?:a|button)\b/);
});
