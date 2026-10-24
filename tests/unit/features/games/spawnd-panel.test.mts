import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SpawndGamePanel,
  type SpawndGame,
} from "@/features/games/components/spawnd-game-panel";

/**
 * The game page's Spawnd.gg tab, as the server first draws it: a player
 * frame with the game's picture and one button when there is a demo, a
 * shorter banner when there is not, and nothing of spawnd's on the page
 * until somebody asks for it.
 */

const LANGS = ["pt-BR", "en", "es"] as const;
const EM_DASH = String.fromCharCode(0x2014);

const steam = "https://store.steampowered.com/app/4242/";
const demo: SpawndGame = {
  id: 42,
  steamAppId: 4242,
  name: "Neon Run",
  status: "active",
  released: true,
  releaseDate: "Q4 2026",
  gameType: "demo",
  platforms: ["windows", "mac_os"],
  stores: { steam, gog: "https://www.gog.com/game/neon_run" },
  wishlistUrl: steam,
  description: "Run through a neon city before the lights go out.",
};

type Props = ComponentProps<typeof SpawndGamePanel>;

// Local paths: next/image refuses remote hosts outside a Next build.
const playable: Props = {
  lang: "pt-BR",
  gameName: "Neon Run",
  available: true,
  gameUrl: "https://www.spawnd.gg/pt/games/neon-run",
  embedUrl: "https://www.spawnd.gg/pt/games/embed/42?description=true",
  catalogUrl: "https://www.spawnd.gg/pt",
  game: demo,
  status: "active",
  heroUrl: "/test/neon-hero.jpg",
  coverUrl: "/test/neon-cover.jpg",
};

function render(props: Partial<Props>) {
  // React separates text pieces with comments in static markup.
  return renderToStaticMarkup(
    createElement(SpawndGamePanel, { ...playable, ...props }),
  ).replace(/<!-- -->/g, "");
}

/** The element carrying `marker`, from its opening tag to the first close. */
function tagWith(html: string, marker: string) {
  const at = html.indexOf(marker);
  assert.ok(at >= 0, `${marker} is drawn`);
  return html.slice(html.lastIndexOf("<", at), html.indexOf(">", at) + 1);
}

test("a playable demo opens on a player frame with the game's art, not on the player", () => {
  const html = render({});
  // Nothing of spawnd's until the button is pressed.
  assert.doesNotMatch(html, /<iframe/);

  const frame = tagWith(html, 'data-spawnd-frame="idle"');
  assert.match(frame, /aspect-video/);
  // The words over the picture keep the dark tone in every theme.
  assert.match(frame, /data-tone="dark"/);
  // What the frame holds is sized by the frame, so it stays 16:9 on a
  // narrow phone and on a landscape one, whose window is wide but short.
  assert.match(frame, /@container\/demo/);
  const title = tagWith(html, 'id="spawnd-panel-title"');
  assert.match(title, /@xl\/demo:text-24/);
  assert.doesNotMatch(title, /(^|[\s"])sm:/);
  // The tab's whole width (the owner, 2026-10-24), its height by 16:9, and
  // nothing sized by the dynamic viewport, which a phone's toolbar moves.
  assert.doesNotMatch(html, /max-w-\[calc\(/);
  assert.doesNotMatch(html, /dvh/);

  const art = tagWith(html, "data-spawnd-art");
  assert.match(art, /neon-hero\.jpg/);
  assert.match(art, /alt=""/);
  // A real picture of the game is drawn sharp; only a cover is blurred.
  assert.doesNotMatch(art, /blur-2xl/);

  assert.match(
    html,
    /<h2 id="spawnd-panel-title"[^>]*>Jogue a demo de Neon Run<\/h2>/,
  );
  assert.match(html, /Roda no navegador, sem instalar nada/);
  // The privacy notice beside the button: what pressing it connects to.
  assert.match(
    html,
    /A demo é servida pelo spawnd\.gg\. Ao jogar, seu navegador se conecta a esse serviço externo\./,
  );

  // The site's own primary button, a real button.
  const play = html.match(
    /<button[^>]*>(?:(?!<\/button>).)*Jogar agora<\/button>/,
  );
  assert.ok(play, "the play button is drawn");
  assert.match(play[0], /type="button"/);
  assert.match(play[0], /data-ui/);
  assert.match(play[0], /bg-brand/);
  // The regular size in a phone's frame, the large one in a desktop's.
  assert.match(play[0], /min-h-10/);
  assert.match(play[0], /@xl\/demo:min-h-11/);

  // The way out to spawnd itself opens in a new tab.
  const open = html.match(/<a[^>]*>Abrir no spawnd/);
  assert.ok(open, "the spawnd link is drawn");
  assert.match(
    open[0],
    /href="https:\/\/www\.spawnd\.gg\/pt\/games\/neon-run"/,
  );
  assert.match(open[0], /target="_blank"/);
  assert.match(open[0], /rel="noopener noreferrer"/);

  // The bar under the frame belongs to a player that is up.
  assert.doesNotMatch(html, /Tela cheia/);
});

test("a game without a playable demo gets a banner over its art and no player", () => {
  const html = render({
    available: false,
    gameUrl: null,
    embedUrl: null,
    game: null,
    status: "coming_soon",
    heroUrl: null,
  });
  assert.doesNotMatch(html, /<iframe/);
  assert.doesNotMatch(html, /data-spawnd-frame/);
  assert.doesNotMatch(html, /Jogar agora/);

  const banner = tagWith(html, "data-spawnd-banner");
  assert.match(banner, /data-tone="dark"/);
  // Without a picture of its own, the cover is a blurred wash.
  const art = tagWith(html, "data-spawnd-art");
  assert.match(art, /neon-cover\.jpg/);
  assert.match(art, /blur-2xl/);

  assert.match(html, /<h2 id="spawnd-panel-title"[^>]*>Demo em breve<\/h2>/);
  assert.match(html, /O spawnd anunciou uma demo para este jogo/);
  const explore = html.match(/<a[^>]*>Explorar demos/);
  assert.ok(explore, "the way to spawnd's demos is drawn");
  assert.match(explore[0], /href="https:\/\/www\.spawnd\.gg\/pt"/);

  // What spawnd is, still; the demo's facts, not (there is no demo).
  assert.match(html, /O que é o spawnd\?/);
  assert.doesNotMatch(html, /Sobre a demo/);
});

test("the demo's facts sit under the player: status, platforms, stores", () => {
  const html = render({});
  assert.match(html, /<h3 id="spawnd-facts-title"[^>]*>Sobre a demo<\/h3>/);
  assert.match(html, /Run through a neon city before the lights go out\./);
  assert.match(html, /Jogo completo já lançado<span[^>]*> · Q4 2026<\/span>/);
  assert.match(html, /Windows · macOS/);

  const stores = [
    ...html.matchAll(
      /<a[^>]*rel="noopener noreferrer nofollow"[^>]*>([^<]*)</g,
    ),
  ].map((match) => match[1]);
  assert.deepEqual(stores, ["Steam", "GOG"]);
  // The wishlist is the Steam page already listed: not a second link to it.
  assert.doesNotMatch(html, /Adicionar à lista de desejos/);

  const elsewhere = render({
    game: { ...demo, wishlistUrl: "https://www.spawnd.gg/pt/wishlist/42" },
  });
  assert.match(
    elsewhere,
    /<a[^>]*href="https:\/\/www\.spawnd\.gg\/pt\/wishlist\/42"[^>]*>Adicionar à lista de desejos/,
  );

  // Nothing the catalogue knows: no facts card, only the explainer.
  const bare = render({
    game: {
      ...demo,
      released: null,
      releaseDate: null,
      platforms: [],
      stores: {},
      wishlistUrl: null,
      description: null,
    },
  });
  assert.doesNotMatch(bare, /Sobre a demo/);
  assert.match(bare, /O que é o spawnd\?/);
});

test("every state reads in the three languages, with no long dash", () => {
  const words = {
    "pt-BR": ["Jogar agora", "Abrir no spawnd", "Sobre a demo", "Onde comprar"],
    en: ["Play now", "Open on spawnd", "About the demo", "Where to buy"],
    es: ["Jugar ahora", "Abrir en spawnd", "Sobre la demo", "Dónde comprar"],
  };
  const consent = {
    "pt-BR": "seu navegador se conecta",
    en: "connects your browser",
    es: "tu navegador se conecta",
  };
  for (const lang of LANGS) {
    const html = render({ lang });
    for (const word of words[lang])
      assert.ok(html.includes(word), `${lang}: ${word}`);
    assert.ok(html.includes(consent[lang]), `${lang}: the consent note`);
    assert.ok(!html.includes(EM_DASH), `${lang}: no em dash`);
    const none = render({
      lang,
      available: false,
      embedUrl: null,
      gameUrl: null,
      game: null,
      status: "temporarily_unavailable",
    });
    assert.ok(!none.includes(EM_DASH), `${lang}: no em dash without a demo`);
    assert.doesNotMatch(none, /<iframe/);
  }
});
