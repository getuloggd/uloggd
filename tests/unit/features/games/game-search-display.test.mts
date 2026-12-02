import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { highlightMatch } from "@/features/games/components/game-search";
import {
  gameResultFacts,
  readGameResultDetails,
} from "@/features/catalog/game-result-details";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * A search result's lines, the header's and every game picker's
 * (`GameResult`). A game on four platforms used to print all four in full
 * ("1993 · Super Nintendo Entertainment System · Nintendo 3DS · Wii"); then
 * the first platform as people say it and a count; now the first three
 * short names and a count, oldest first, so a game and its port read apart.
 */
const row = (over: Record<string, unknown> = {}) =>
  readGameResultDetails({
    id: 1,
    name: "Super Mario World",
    releaseYear: 1990,
    platforms: ["Super Nintendo Entertainment System", "Wii", "Nintendo 3DS"],
    platformLabel: "SNES",
    platformShort: ["SNES", "Wii", "3DS"],
    ...over,
  });
const facts = (over: Record<string, unknown> = {}, lang: UiLang = "pt-BR") =>
  gameResultFacts(row(over), lang);

test("the result line is the year and the first platforms with a count", () => {
  assert.equal(facts().meta, "1990 · SNES, Wii, 3DS");
  assert.equal(
    facts({ platformShort: ["SNES", "Wii", "3DS", "GBA", "NES"] }).meta,
    "1990 · SNES, Wii, 3DS +2",
  );
  assert.equal(facts({ platformShort: ["SNES"] }).meta, "1990 · SNES");
  // A replica on the build before the short list sends its first platform.
  assert.equal(facts({ platformShort: undefined }).meta, "1990 · SNES");
  assert.equal(facts({ platformShort: [], platformLabel: null }).meta, "1990");
  assert.equal(
    facts({ releaseYear: null, platformShort: [], platformLabel: null }).meta,
    "",
    "nothing to say draws no line",
  );
  // The year from the timestamp when the row carries only that.
  assert.equal(
    row({ releaseYear: undefined, releaseTimestamp: Date.UTC(1994, 5) / 1000 })
      .year,
    1994,
  );
});

test("a result says its kind once, and what it is a version of", async () => {
  assert.equal(facts().kind, null, "a plain game needs no word");
  assert.equal(facts({ type: 0 }).kind, null);
  assert.equal(facts({ type: 1 }).kind, "DLC");
  assert.equal(facts({ type: 11 }).kind, "Port");
  // An edition IGDB files as a main game still says it is one.
  const edition = facts({ type: 0, parent: "The Lion King" });
  assert.equal(edition.kind, "Edição");
  assert.equal(edition.parent, "de The Lion King");
  assert.equal(
    facts({ type: 11, parent: "The Lion King" }, "en").parent,
    "of The Lion King",
  );
  assert.equal(
    facts({ type: 1, parent: "Elden Ring" }, "en").parent,
    "for Elden Ring",
  );
  assert.equal(
    facts({ developer: "Westwood Studios" }).credit,
    "Westwood Studios",
  );
  // The badge is the site's status pill, written as the words are, and the
  // header's group labels lost their capitals with it.
  const result = await readFile(
    "src/features/catalog/components/game-result.tsx",
    "utf8",
  );
  assert.match(
    result,
    /\{facts\?\.kind && \(\s*<span\s+className=\{statusPillClass\(/,
  );
  const source = await readFile(
    "src/features/games/components/game-search.tsx",
    "utf8",
  );
  assert.doesNotMatch(source, /search-result-kind|uppercase|tracking-/);
  const css = await readFile(
    "src/features/search/styles/global-search.css",
    "utf8",
  );
  assert.doesNotMatch(css, /\.search-result-kind/);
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
