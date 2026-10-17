import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  gameTabFromQuery,
  gameTabHref,
} from "@/features/games/components/game-page-tabs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  GameLineageRows,
  gameTypeLabel,
} from "@/features/games/components/game-lineage";

/**
 * The active tab was local state: Media or Community could not be linked, and
 * coming back to the page reopened the overview.
 */
test("the game page tab is read from the address", () => {
  assert.equal(gameTabFromQuery("media"), "media");
  assert.equal(gameTabFromQuery("community"), "community");
  assert.equal(gameTabFromQuery(null), "overview");
  // Anything else is the overview, never a tab that does not exist.
  assert.equal(gameTabFromQuery("constructor"), "overview");
});

test("switching tabs keeps the rest of the address", () => {
  const location = {
    pathname: "/pt-BR/game/celeste",
    search: "?journey=abc&tab=media",
    hash: "",
  };
  assert.equal(
    gameTabHref(location, "community"),
    "/pt-BR/game/celeste?journey=abc&tab=community",
  );
  // The overview is the page itself: no parameter for it.
  assert.equal(
    gameTabHref(location, "overview"),
    "/pt-BR/game/celeste?journey=abc",
  );
  assert.equal(
    gameTabHref({ ...location, search: "?tab=media" }, "overview"),
    "/pt-BR/game/celeste",
  );
});

test("an edition or a DLC is tagged by its type in every language", () => {
  assert.equal(gameTypeLabel(1, "pt-BR"), "DLC");
  assert.equal(gameTypeLabel(11, "en"), "Port");
  assert.equal(gameTypeLabel(9, "es"), "Remaster");
  assert.equal(gameTypeLabel(2, "es"), "Expansión");
  // A main game carries no tag, and neither does an id IGDB may add later.
  assert.equal(gameTypeLabel(0, "pt-BR"), null);
  assert.equal(gameTypeLabel(99, "pt-BR"), null);
  assert.equal(gameTypeLabel(null, "pt-BR"), null);
});

test("an edition links back to its base game from the details", () => {
  const html = renderToStaticMarkup(
    createElement(GameLineageRows, {
      type: 10,
      parent: { name: "Elden Ring", slug: "elden-ring" },
      lang: "pt-BR",
    }),
  );
  assert.match(
    html,
    /<dt>Jogo base<\/dt><dd><a href="\/pt-BR\/game\/elden-ring">Elden Ring<\/a>/,
  );
  assert.match(html, /href="\/pt-BR\/search\?types=10">Edição expandida</);
  // A main game with nothing above it adds no rows.
  assert.equal(
    renderToStaticMarkup(
      createElement(GameLineageRows, { type: 0, parent: null, lang: "en" }),
    ),
    "",
  );
});

/**
 * The community tab's placeholder drew a second heading (a 32px title bar
 * under the real "Comunidade") and the section changed shape when the stream
 * arrived. It draws entry cards now.
 */
test("the community stream waits in the shape of its entries", async () => {
  const page = await readFile(
    new URL(
      "../../../../src/app/[lang]/(platform)/game/[slug]/page.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  // From the section's title (the shared section title now, so the anchor
  // is its words and its closing tag).
  const heading = page.indexOf("{t.community}</h2>");
  assert.ok(heading > 0, "the community section has its title");
  const fallback = page.slice(heading);
  assert.doesNotMatch(page, /skeleton-title/);
  assert.match(fallback, /skeleton-block aspect-3\/4 w-18/);
  assert.match(fallback, /role="status"/);
});
