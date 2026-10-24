import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { clipDurationText } from "@/components/shared/clip-marks";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import { ScreenshotsBlock } from "@/features/profile/components/layout/blocks/media-blocks";
import { createBlock } from "@/features/profile/layout/layout-blocks";
import {
  shapeBlockData,
  shapeImageSource,
  type GalleryBlockItem,
  type ProfileBundle,
} from "@/features/profile/layout/block-data";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The profile's gallery block, stored as "screenshots": shots and clips
 * together. A clip is its poster with the play mark and its length, and
 * leads to its own page; the profile never plays a video by itself. An item
 * from a replica on the build before clips says no kind and is a shot.
 * Under each picture, the caption every card about a picture wears
 * (`card-caption.tsx`): the game, the facts, the words, their Markdown read
 * (caption) by the lazy `RichText`, which the server draws in full once its
 * renderer is loaded.
 */

await loadRichText();

const bundle = {
  profile: { id: "8f9a2c7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b", username: "ana" },
} as ProfileBundle;

function shot(extra: Partial<GalleryBlockItem> = {}): GalleryBlockItem {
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
    game_name: null,
    like_count: 0,
    liked_by_viewer: false,
    comment_count: 0,
    ...extra,
  };
}

const clip = (extra: Partial<GalleryBlockItem> = {}) =>
  shot({
    id: "2",
    public_id: "ClipOne123",
    kind: "clip",
    image_url: "/test/poster.avif",
    video_url: "https://media.test/clips/clip.webm",
    duration_ms: 42_000,
    ...extra,
  });

/** The same profile, read by somebody signed in. */
const signedIn = {
  ...bundle,
  viewerId: "3c1d9e2f-7a6b-4c5d-8e9f-0a1b2c3d4e5f",
} as ProfileBundle;

function render(
  data: GalleryBlockItem[],
  lang: UiLang = "pt-BR",
  reader: ProfileBundle = bundle,
) {
  const block = createBlock("screenshots", "gallery1");
  return renderToStaticMarkup(
    createElement(ScreenshotsBlock, {
      block,
      data,
      bundle: reader,
      lang,
      placement: { fullWidth: false, pageBanner: false },
    }),
  ).replace(/<!-- -->/g, "");
}

/** Each tile's picture: its link's opening tag and what is inside it. */
function tiles(html: string) {
  return [...html.matchAll(/<li[^>]*>(<a[\s\S]*?<\/a>)/g)].map(
    (match) => match[1],
  );
}

/** Each tile's caption: what follows its picture. */
function captions(html: string) {
  return [...html.matchAll(/<li[^>]*><a[\s\S]*?<\/a>([\s\S]*?)<\/li>/g)].map(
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
  const html = render([shot(), clip()]);
  const [plain, video] = tiles(html);
  assert.match(plain, /href="\/pt-BR\/shot\/ShotOne123"/);
  assert.match(plain, /aria-label="Abrir shot de Hollow Knight"/);
  assert.doesNotMatch(plain, /lucide-play|0:42/);

  assert.match(video, /href="\/pt-BR\/clip\/ClipOne123"/);
  assert.match(video, /aria-label="Abrir clip de Hollow Knight"/);
  assert.match(video, /poster\.avif/);
  assert.match(video, /lucide-play/);
  assert.match(video, />0:42</);
  // No video in the page as the server sends it: a preview's element is
  // added in the browser, for a pointer that hovers, and holds no source
  // until it is pointed at (`ClipHoverPreview`).
  assert.doesNotMatch(html, /<video/);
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

test("under each picture, the game, then the facts with the like and the comment, then the words", () => {
  const [plain, liked] = captions(
    render(
      [
        shot({
          game_name: "Hollow Knight: Silksong",
          description: "Um chefe",
          like_count: 3,
          comment_count: 2,
        }),
        clip({ like_count: 1, liked_by_viewer: true }),
      ],
      "pt-BR",
      signedIn,
    ),
  );
  // The game first, a link to its page, by the catalogue's name.
  assert.match(
    plain,
    /^<a [^>]*href="\/pt-BR\/game\/hollow-knight"[^>]*>Hollow Knight: Silksong<\/a>/,
  );
  // Then when it was posted, and at the end of that line the site's like
  // and comment buttons (`Reactions`): the like pressed here, named for the
  // shot, its count beside the heart; the comment a link to the thread. The
  // reader's own like is pressed and its heart filled.
  assert.match(plain, /<time[^>]*dateTime="2026-10-19T00:00:00.000Z"/);
  assert.match(
    plain,
    /<button (?=[^>]*aria-label="Curtir o shot de Hollow Knight: Silksong")(?=[^>]*aria-pressed="false")[^>]*><svg[^>]*fill="none"[^>]*lucide-heart/,
  );
  assert.match(plain, /<span aria-hidden="true">3<\/span>/);
  assert.match(
    plain,
    /<a (?=[^>]*aria-label="2 comentários no shot de Hollow Knight: Silksong")[^>]*href="\/pt-BR\/shot\/ShotOne123#content-comments-title"/,
  );
  assert.doesNotMatch(plain, /data-liked=/);
  assert.match(
    liked,
    /<button (?=[^>]*data-liked="true")(?=[^>]*aria-pressed="true")/,
  );
  assert.match(liked, /aria-label="Curtir o clip de Hollow Knight"/);
  assert.match(liked, /fill="currentColor"/);
  // Nothing interactive inside the picture's link.
  for (const tile of tiles(render([shot(), clip()], "pt-BR", signedIn)))
    assert.doesNotMatch(tile.slice(2), /<(?:a|button)\b/);
  // Then its words, last, two lines at most, drawn by `RichText`.
  assert.match(
    plain,
    /<\/div><div data-rich-text="" class="[^"]*\bline-clamp-2\b[^"]*"><p>Um chefe<\/p><\/div>$/,
  );
  // Named from its slug when the catalogue has no name for it, and the
  // picture is named by the same name.
  assert.match(
    liked,
    /^<a [^>]*href="\/pt-BR\/game\/hollow-knight"[^>]*>Hollow Knight<\/a>/,
  );
  assert.match(
    render([shot({ game_name: "Silksong" })]),
    /aria-label="Abrir shot de Silksong"/,
  );
  assert.match(
    render([shot({ like_count: 2 })], "en", signedIn),
    /aria-label="Like the shot from Hollow Knight"/,
  );
  assert.match(
    render([shot({ comment_count: 2 })], "es"),
    /aria-label="2 comentarios en el shot de Hollow Knight"/,
  );
  // Signed out, the like is the way in to sign in, saying what it would like.
  assert.match(
    render([shot()]),
    /<a (?=[^>]*aria-label="Entre para curtir o shot de Hollow Knight")[^>]*href="\/pt-BR\/login\?next=/,
  );
});

test("who sees it is said to the owner alone, and a spoiler keeps its words", () => {
  // The answer names the visibility to the owner only.
  const [visitor] = captions(render([shot()]));
  assert.doesNotMatch(visitor, /Público|Privado|Seguidores/);
  const [mine, hidden] = captions(
    render([
      shot({ visibility: "PRIVATE" }),
      shot({ id: "3", contains_spoilers: true, description: "o chefe cai" }),
    ]),
  );
  assert.match(
    mine,
    /^<a [^>]*>[^<]*<\/a><div[^>]*><span[^>]*><span[^>]*><svg[^>]*lucide-lock[\s\S]*?<span class="truncate">Privado<\/span><\/span><time/,
  );
  assert.doesNotMatch(hidden, /o chefe cai/);
});

test("the block reads the caption from the gallery's own answer", () => {
  const block = createBlock("screenshots", "gallery2");
  const data = shapeBlockData(
    block,
    {
      shots: {
        data: [shot({ id: "a", igdb_id: 7 }), shot({ id: "b", igdb_id: 8 })],
        games: [
          {
            igdb_id: 7,
            game_slug: "hollow-knight",
            name: "Hollow Knight",
            count: 1,
          },
          { igdb_id: 8, game_slug: "celeste", name: null, count: 1 },
        ],
        likes: [{ content_id: "a", like_count: 4, liked_by_viewer: true }],
        comments: [{ content_id: "b", comment_count: 6 }],
      },
    },
    bundle,
  );
  assert.deepEqual(
    data?.map((item) => [
      item.game_name,
      item.like_count,
      item.liked_by_viewer,
      item.comment_count,
    ]),
    [
      ["Hollow Knight", 4, true, 0],
      [null, 0, false, 6],
    ],
  );
  // An answer without them (a replica on an older build) still draws, at
  // zero, its games named from their slugs.
  const bare = shapeBlockData(block, { shots: { data: [shot()] } }, bundle);
  assert.deepEqual(
    bare?.map((item) => [item.game_name, item.like_count, item.comment_count]),
    [[null, 0, 0]],
  );
});

test("the words read their Markdown, and the picture is named by their plain words", () => {
  const [marked] = captions(
    render([
      shot({
        description: "**Um** chefe\n\nE outro",
        description_text: "Um chefe E outro",
      }),
    ]),
  );
  // Bold is drawn, the markers are gone, and each paragraph is a line of the
  // two the caption holds, with no blank line between them.
  assert.match(marked, /<p><strong>Um<\/strong> chefe<\/p>/);
  assert.match(marked, /<p>E outro<\/p><\/div>$/);
  assert.doesNotMatch(marked, /\*\*/);
  const [tile] = tiles(
    render([
      shot({
        description: "**Um** chefe",
        description_text: "Um chefe",
      }),
    ]),
  );
  assert.match(tile, /<img [^>]*alt="Um chefe"/);
  // An answer from a replica on the build before has no plain words: the
  // picture is named by its game, never by the Markdown.
  const [older] = tiles(render([shot({ description: "**Um** chefe" })]));
  assert.match(older, /<img [^>]*alt="Hollow Knight"/);
  assert.doesNotMatch(older, /\*\*/);
});

test("an image block's picture from a shot is named by the shot's plain words", () => {
  const record = (extra: Record<string, unknown>) => ({
    data: {
      ...shot(),
      profile_id: bundle.profile.id,
      description: "**Um** chefe",
      ...extra,
    },
  });
  const source = { kind: "screenshot", id: "ShotOne123" } as const;
  assert.equal(
    shapeImageSource(source, record({ description_text: "Um chefe" }), bundle)
      ?.alt,
    "Um chefe",
  );
  assert.equal(
    shapeImageSource(source, record({}), bundle)?.alt,
    "Hollow Knight",
  );
  // A spoiler's words stay on its page.
  assert.equal(
    shapeImageSource(
      source,
      record({ description_text: "Um chefe", contains_spoilers: true }),
      bundle,
    )?.alt,
    "Hollow Knight",
  );
  // The owner's own words come first.
  assert.equal(
    shapeImageSource(source, record({}), bundle, "A minha")?.alt,
    "A minha",
  );
});
