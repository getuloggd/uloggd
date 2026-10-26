import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  highlightMatch,
  searchResultKindBadge,
  searchResultMeta,
} from "@/features/games/components/game-search";
import type { GameSearchResult } from "@/integrations/igdb/igdb";

/**
 * The header search's result line. A game on four platforms used to print all
 * four in full ("1993 · Super Nintendo Entertainment System · Nintendo 3DS ·
 * Wii"); now the first platform as people say it and a count.
 */
const result = (over: Partial<GameSearchResult> = {}): GameSearchResult => ({
  id: 1,
  name: "Super Mario World",
  slug: "super-mario-world",
  coverUrl: "",
  releaseYear: 1990,
  releaseTimestamp: null,
  platforms: ["Super Nintendo Entertainment System", "Wii", "Nintendo 3DS"],
  platformLabel: "SNES",
  platformMore: 2,
  kind: "game",
  steamAppId: null,
  ...over,
});

test("the result line is the year and the first platform with a count", () => {
  assert.equal(searchResultMeta(result()), "1990 · SNES +2");
  assert.equal(
    searchResultMeta(result({ platformMore: 0 })),
    "1990 · SNES",
    "no count for one platform",
  );
  assert.equal(
    searchResultMeta(result({ platformLabel: null, platformMore: 0 })),
    "1990",
  );
  assert.equal(
    searchResultMeta(result({ releaseYear: null, platformLabel: null })),
    "",
    "nothing to say leaves the kind label to the caller",
  );
});

test("a result says its kind once, in normal case", async () => {
  // A DLC with a year and a platform: the line is those, the kind a badge.
  assert.equal(searchResultKindBadge(result({ kind: "dlc" })), true);
  // With neither, the line under the name falls back to the kind, so no
  // badge repeats it beside the name.
  assert.equal(
    searchResultKindBadge(
      result({ kind: "dlc", releaseYear: null, platformLabel: null }),
    ),
    false,
  );
  // A plain game needs no word.
  assert.equal(searchResultKindBadge(result()), false);
  // The badge is the site's status pill, written as the words are; the
  // popover's group labels and their "Limpar" lost their capitals with it.
  const source = await readFile(
    "src/features/games/components/game-search.tsx",
    "utf8",
  );
  assert.match(
    source,
    /\{searchResultKindBadge\(game\) && \(\s*<span className=\{statusPillClass\(\)\}>/,
  );
  assert.doesNotMatch(source, /search-result-kind/);
  const css = await readFile(
    "src/features/search/styles/global-search.css",
    "utf8",
  );
  assert.doesNotMatch(css, /\.search-result-kind/);
  const label = (selector: string) =>
    css.slice(css.indexOf(`${selector} {`)).split("}")[0];
  for (const selector of [
    ".search-results-label",
    ".search-results-label button",
  ])
    assert.doesNotMatch(
      label(selector),
      /text-transform|letter-spacing/,
      selector,
    );
});

const html = (node: unknown) =>
  renderToStaticMarkup(createElement(Fragment, null, node as never));

test("the typed words are marked where a word of the name starts", () => {
  assert.equal(
    html(highlightMatch("Mega Man X5", "mega man")),
    '<b class="search-result-hit">Mega</b> <b class="search-result-hit">Man</b> X5',
  );
  // Accents and case are ignored; the name keeps its own spelling.
  assert.equal(
    html(highlightMatch("Pokémon Emerald", "pokemon")),
    '<b class="search-result-hit">Pokémon</b> Emerald',
  );
  // A name whose folded form would not line up (a ligature) is left whole
  // rather than marked in the wrong place.
  assert.equal(html(highlightMatch("ﬁnal ﬁght", "final")), "ﬁnal ﬁght");
  assert.equal(
    html(highlightMatch("The Witcher 3: Wild Hunt", "WITCHER 3")),
    'The <b class="search-result-hit">Witcher</b> <b class="search-result-hit">3</b>: Wild Hunt',
  );
  // Inside a word is not a match: "man" in "Batman" stays plain.
  assert.equal(html(highlightMatch("Batman", "man")), "Batman");
  // A one-letter query marks nothing.
  assert.equal(html(highlightMatch("Mega Man", "m")), "Mega Man");
  assert.equal(html(highlightMatch("Mega Man", "zzz")), "Mega Man");
});
