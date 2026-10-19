import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  GameMediaGallery,
  GameMediaPreview,
  gameMediaItems,
} from "@/features/games/components/game-media-gallery";

const gallery = Array.from({ length: 12 }, (_, index) => ({
  id: String(index),
  // A local path: next/image refuses remote hosts outside a Next build.
  url: `/test/x${index}.jpg`,
  kind: index === 1 ? ("artwork" as const) : ("screenshot" as const),
}));
const videos = [
  { id: "oldTrailer1", name: "Reveal trailer" },
  { id: "newTrailer2", name: "Launch trailer" },
];

/**
 * The game gallery shows five images on a wide screen and seven on a phone,
 * so each layout's last image carries its own count of what is left. The
 * count used to sit only on the seventh, which the wide grid never shows.
 */
test("each gallery layout's last image says how many are left", () => {
  // React separates text pieces with comments in static markup.
  const html = renderToStaticMarkup(
    createElement(GameMediaGallery, { gallery, videos: [], lang: "pt-BR" }),
  ).replace(/<!-- -->/g, "");
  assert.match(html, /data-layout="wide"[^>]*>(<svg.*?<\/svg>)?\+7</);
  assert.match(html, /data-layout="narrow"[^>]*>(<svg.*?<\/svg>)?\+5</);
  // Five or fewer: nothing left to count.
  const few = renderToStaticMarkup(
    createElement(GameMediaGallery, {
      gallery: gallery.slice(0, 5),
      videos: [],
      lang: "pt-BR",
    }),
  );
  assert.doesNotMatch(few, /game-gallery-more/);
});

/**
 * Trailers used to be a grid of up to six live YouTube players, each one a
 * page loading inside the page, and the image viewer could not show them. They
 * are posters now, and play in the one viewer the pictures use.
 */
test("trailers are posters that open the viewer, not live players", () => {
  const html = renderToStaticMarkup(
    createElement(GameMediaGallery, { gallery, videos, lang: "pt-BR" }),
  );
  assert.doesNotMatch(html, /<iframe/);
  assert.match(html, /i\.ytimg\.com\/vi\/newTrailer2\/hqdefault\.jpg/);
  assert.match(html, /aria-label="Assistir Launch trailer"/);
  // Trailers first, then the pictures: the order the viewer walks.
  assert.ok(html.indexOf("Vídeos") < html.indexOf("Imagens"));
  // "Galeria" is the members' collection of shots and clips, never the
  // game's own media.
  assert.doesNotMatch(html, /Galeria/);
});

test("the viewer walks the newest trailer, the others, then the pictures", () => {
  const items = gameMediaItems(gallery.slice(0, 3), videos, "en");
  assert.deepEqual(
    items.map((item) => item.youtubeId ?? item.alt),
    ["newTrailer2", "oldTrailer1", "Screenshot 1", "Artwork 2", "Screenshot 3"],
  );
  assert.equal(items[0].label, "Launch trailer");
  // Spanish names its pictures in Spanish, not in English.
  assert.equal(gameMediaItems(gallery.slice(1, 2), [], "es")[0].alt, "Arte 1");
});

test("the overview preview leads with a trailer and fills in with pictures", () => {
  const html = renderToStaticMarkup(
    createElement(GameMediaPreview, { gallery, videos, lang: "en" }),
  ).replace(/<!-- -->/g, "");
  const labels = [...html.matchAll(/aria-label="([^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(labels.slice(0, 5), [
    "Watch Launch trailer",
    "Open Screenshot 1",
    "Open Artwork 2",
    "Open Screenshot 3",
    // The fourth picture also says how much more the tab holds: twelve
    // pictures and two trailers, five of them on screen.
    "Open Screenshot 4 (9 more)",
  ]);
  assert.match(html, /\+9</);
  assert.match(html, />See all</);
  // Nothing to preview: no empty panel.
  assert.equal(
    renderToStaticMarkup(
      createElement(GameMediaPreview, { gallery: [], videos: [], lang: "en" }),
    ),
    "",
  );
});
