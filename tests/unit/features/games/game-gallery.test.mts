import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GameMediaGallery } from "@/features/games/components/game-media-gallery";

/**
 * The game gallery shows five images on a wide screen and seven on a phone,
 * so each layout's last image carries its own count of what is left. The
 * count used to sit only on the seventh, which the wide grid never shows.
 */
test("each gallery layout's last image says how many are left", () => {
  const items = Array.from({ length: 12 }, (_, index) => ({
    id: String(index),
    // A local path: next/image refuses remote hosts outside a Next build.
    url: `/test/x${index}.jpg`,
    kind: "screenshot" as const,
  }));
  // React separates text pieces with comments in static markup.
  const html = renderToStaticMarkup(
    createElement(GameMediaGallery, { items, lang: "pt-BR" }),
  ).replace(/<!-- -->/g, "");
  assert.match(html, /data-layout="wide"[^>]*>(<svg.*?<\/svg>)?\+7</);
  assert.match(html, /data-layout="narrow"[^>]*>(<svg.*?<\/svg>)?\+5</);
  // Five or fewer: nothing left to count.
  const few = renderToStaticMarkup(
    createElement(GameMediaGallery, {
      items: items.slice(0, 5),
      lang: "pt-BR",
    }),
  );
  assert.doesNotMatch(few, /game-gallery-more/);
});
