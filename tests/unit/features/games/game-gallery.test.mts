import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GameMediaGallery } from "@/features/games/components/game-media-gallery";
import { SteamPlayingCard } from "@/features/connections/components/steam-playing-card";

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

test("the Steam card links the game here, and Steam's button to Steam", () => {
  const html = renderToStaticMarkup(
    createElement(SteamPlayingCard, {
      game: "MiSide",
      appId: "2527500",
      steamId: "765",
      uloggd: { slug: "miside", name: "MiSide", coverUrl: "https://x/c.jpg" },
      lang: "pt-BR",
    }),
  );
  assert.match(
    html,
    /class="steam-playing-cover"[^>]*href="\/pt-BR\/game\/miside"/,
  );
  assert.match(html, /class="steam-playing-name" href="\/pt-BR\/game\/miside"/);
  assert.match(html, /Jogando agora/);
  assert.match(
    html,
    /class="steam-playing-open" href="https:\/\/store\.steampowered\.com\/app\/2527500" target="_blank" rel="noopener noreferrer"/,
  );
  assert.match(html, /Acesse no Steam/);
  // A game the catalogue does not know stays on Steam's side: no link here.
  const unknown = renderToStaticMarkup(
    createElement(SteamPlayingCard, {
      game: "Some Mod",
      appId: null,
      steamId: "765",
      uloggd: null,
      lang: "pt-BR",
    }),
  );
  assert.doesNotMatch(unknown, /\/pt-BR\/game\//);
  assert.match(unknown, /steamcommunity\.com\/profiles\/765/);
});
