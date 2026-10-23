import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CatalogResultMeta } from "@/features/catalog/components/catalog-result-meta";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The small print under a catalogue result's name. It was one sentence
 * (year · studio · platform · "Comunidade 88/100") wrapped over the card's
 * two clamped lines, and a long studio or platform cut it off mid-line. It
 * is two lines now, each held to one line: the year and the studio, then
 * the platform. The community's score with its gold star led the second
 * line until the owner took it off the cards (2026-10-23).
 */

type Props = Parameters<typeof CatalogResultMeta>[0];

const game: Props["game"] = {
  releaseYear: 2023,
  platforms: ["PlayStation 5"],
  developers: ["Bandai Namco Entertainment"],
  publishers: [],
  primaryCompany: {
    name: "Bandai Namco Entertainment",
    slug: "bandai-namco-entertainment",
  },
};

const meta = (props: Partial<Props> = {}, lang: UiLang = "pt-BR") =>
  renderToStaticMarkup(
    createElement(CatalogResultMeta, {
      game,
      platformId: 167,
      lang,
      ...props,
    }),
  );

/** The two lines, each the markup inside its own `data-meta-line` row. */
const lines = (html: string) =>
  [...html.matchAll(/<span data-meta-line="true" class="([^"]*)">/g)].map(
    (match, index, all) => ({
      className: match[1],
      html: html.slice(
        match.index! + match[0].length,
        all[index + 1]?.index ?? html.length,
      ),
    }),
  );

test("two lines: the year and the studio, then the platform", () => {
  const [first, second, more] = lines(meta());
  assert.equal(more, undefined);
  for (const { className } of [first, second]) {
    assert.match(className, /\bflex\b.*\bmin-w-0\b.*\bwhitespace-nowrap\b/);
    // The lines are 12px tall and touch: a link's focus ring is drawn on its
    // own edge, not 3px out through the words of the other line.
    assert.match(className, /\[&amp;_a:focus-visible\]:outline-offset-0/);
  }
  assert.match(
    first.html,
    /href="\/pt-BR\/search\?yearFrom=2023&amp;yearTo=2023">2023<\/a>.* · .*href="\/pt-BR\/company\/bandai-namco-entertainment">Bandai Namco Entertainment<\/a>/,
  );
  // The platform has the line to itself, a link cut in its own words.
  assert.match(
    second.html,
    /^<a class="game-meta-link min-w-0 truncate [^"]*" aria-label="Jogos para PlayStation 5" href="\/pt-BR\/search\?platforms=167">PlayStation 5<\/a><\/span>$/,
  );
});

test("no card carries the community's score, in any language", () => {
  for (const [lang, said] of [
    ["pt-BR", "Comunidade"],
    ["en", "Community"],
    ["es", "Comunidad"],
  ] as const) {
    const html = meta({}, lang);
    assert.doesNotMatch(html, new RegExp(said), lang);
    assert.doesNotMatch(html, /\/100|text-gold|lucide-star|sr-only/, lang);
  }
});

test("the platform link speaks each language", () => {
  for (const [lang, said] of [
    ["pt-BR", "Jogos para PlayStation 5"],
    ["en", "Games on PlayStation 5"],
    ["es", "Juegos para PlayStation 5"],
  ] as const) {
    const [, second] = lines(meta({}, lang));
    assert.match(second.html, new RegExp(`aria-label="${said}"`), lang);
    assert.match(
      second.html,
      new RegExp(`href="/${lang}/search\\?platforms=167"`),
      lang,
    );
  }
});

test("a platform the filter does not know is a word, cut the same way", () => {
  const [, second] = lines(meta({ platformId: undefined }));
  assert.match(
    second.html,
    /<span class="min-w-0 truncate [^"]*">PlayStation 5<\/span>/,
  );
  assert.doesNotMatch(second.html, /platforms=/);
  // IGDB's parenthetical is left out.
  const [, pc] = lines(
    meta({ game: { ...game, platforms: ["PC (Microsoft Windows)"] } }),
  );
  assert.match(pc.html, />PC<\/a>/);
  assert.match(pc.html, /aria-label="Jogos para PC"/);
});

test("a line with nothing to say is not drawn", () => {
  const nobody = lines(
    meta({
      game: {
        releaseYear: null,
        platforms: ["PlayStation 5"],
        developers: [],
        publishers: [],
        primaryCompany: null,
      },
    }),
  );
  assert.equal(nobody.length, 1);
  assert.match(nobody[0].html, /PlayStation 5<\/a>/);
  const nowhere = lines(meta({ game: { ...game, platforms: [] } }));
  assert.equal(nowhere.length, 1);
  assert.match(nowhere[0].html, /Bandai Namco Entertainment/);
});

test("the card does not clip these lines, so no link's focus ring is cut", async () => {
  const css = (
    await readFile("src/features/search/styles/global-search.css", "utf8")
  ).replaceAll("\r\n", "\n");
  // The card's clamp stays for every other card's line.
  assert.match(
    css,
    /\n\.quick-card-meta > span \{[^}]*overflow: hidden;[^}]*max-height: 2\.2em;/,
  );
  assert.match(
    css,
    /\n\.quick-card-meta:has\(> span > \[data-meta-line\]\),\n\.quick-card-meta > span:has\(> \[data-meta-line\]\) \{\n {2}overflow: visible;\n\}/,
  );
  const workspace = await readFile(
    "src/features/catalog/components/catalog-search-workspace.tsx",
    "utf8",
  );
  assert.match(workspace, /meta=\{\s*<CatalogResultMeta\b/);
});

test("the search no longer asks for the scores it stopped printing", async () => {
  const workspace = await readFile(
    "src/features/catalog/components/catalog-search-workspace.tsx",
    "utf8",
  );
  assert.doesNotMatch(workspace, /\/games\/ratings/);
  assert.doesNotMatch(workspace, /\brating=\{/);
  assert.doesNotMatch(workspace, /notas da comunidade/);
});
