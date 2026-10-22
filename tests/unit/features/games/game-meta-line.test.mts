import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readCatalogFilters } from "@/features/catalog/catalog-filters";
import {
  CATALOG_YEAR_MAX,
  CATALOG_YEAR_MIN,
} from "@/features/catalog/catalog-policy";
import {
  GameMetaLine,
  yearSearchPath,
} from "@/features/games/components/game-meta-line";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The line under a game's name as a card draws it (`GameMetaLine`): the
 * year, a link to the search for that year's games, and who made it, a link
 * to the company's page when the catalogue gave a slug for that name.
 *
 * The year-and-company cases were a string helper's (`gameMetaLine`), which
 * nothing drew any more once the line became links; they hold the component
 * to the same words.
 */

type MetaGame = Parameters<typeof GameMetaLine>[0]["game"];

const line = (game: MetaGame, lang: UiLang = "pt-BR", oneLine = false) =>
  renderToStaticMarkup(createElement(GameMetaLine, { game, lang, oneLine }));

/** What a reader sees, without the markup. */
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replaceAll("&amp;", "&")
    .replaceAll("&#x27;", "'");

const links = (html: string) =>
  [...html.matchAll(/<a\b([^>]*)>(.*?)<\/a>/g)].map(([, attributes, text]) => ({
    className: /class="([^"]*)"/.exec(attributes)?.[1] ?? "",
    href: (/href="([^"]*)"/.exec(attributes)?.[1] ?? "").replaceAll(
      "&amp;",
      "&",
    ),
    label: /aria-label="([^"]*)"/.exec(attributes)?.[1] ?? null,
    text,
  }));

test("the line is the year and who made it", () => {
  assert.equal(
    words(
      line({
        releaseYear: 1997,
        developers: ["Square"],
        publishers: ["Sony Computer Entertainment"],
      }),
    ),
    "1997 · Square",
  );
  // The publisher is the fallback, not a second line: IGDB has plenty of rows
  // that credit only one of the two.
  assert.equal(
    words(line({ releaseYear: 2011, publishers: ["Mojang"] })),
    "2011 · Mojang",
  );
});

test("nobody credited leaves the year alone", () => {
  // A genre used to stand in here, which is how the same card said different
  // things on different shelves. An author is not a category.
  assert.equal(words(line({ releaseYear: 2024 })), "2024");
  assert.equal(
    words(line({ releaseYear: 2024, developers: [], publishers: [] })),
    "2024",
  );
  assert.equal(words(line({ developers: ["Valve"] })), "Valve");
  assert.equal(line({}), "");
  assert.equal(line({ releaseYear: null, developers: null }), "");
});

test("the year leads to the search for that year's games, in each language", () => {
  const [pt] = links(line({ releaseYear: 1997 }));
  assert.deepEqual(pt, {
    className: "game-meta-link",
    href: "/pt-BR/search?yearFrom=1997&yearTo=1997",
    label: "Jogos lançados em 1997",
    text: "1997",
  });
  const [en] = links(line({ releaseYear: 1997 }, "en"));
  assert.equal(en.href, "/en/search?yearFrom=1997&yearTo=1997");
  assert.equal(en.label, "Games released in 1997");
  const [es] = links(line({ releaseYear: 1997 }, "es"));
  assert.equal(es.href, "/es/search?yearFrom=1997&yearTo=1997");
  assert.equal(es.label, "Juegos lanzados en 1997");
});

test("a year the filter does not take is printed, not linked", () => {
  assert.equal(CATALOG_YEAR_MIN, 1950);
  assert.equal(CATALOG_YEAR_MAX, 2100);
  for (const year of [1950, 2100]) {
    const [link] = links(line({ releaseYear: year }));
    assert.equal(link?.href, `/pt-BR/search?yearFrom=${year}&yearTo=${year}`);
  }
  for (const year of [1949, 2101]) {
    const html = line({ releaseYear: year, developers: ["Atari"] });
    assert.equal(words(html), `${year} · Atari`);
    assert.doesNotMatch(html, /search\?yearFrom/);
  }
});

test("the year's search is the catalogue's own filter, bound for bound", () => {
  assert.equal(
    yearSearchPath("es", 2001),
    "/es/search?yearFrom=2001&yearTo=2001",
  );
  // Every year the line links, the catalogue reads back as that one year;
  // every year it leaves as a word, the catalogue would have refused.
  for (const year of [1949, 1950, 1997, 2100, 2101]) {
    const path = yearSearchPath("pt-BR", year);
    const filters = readCatalogFilters(
      new URLSearchParams(
        path?.split("?")[1] ?? `yearFrom=${year}&yearTo=${year}`,
      ),
    );
    assert.equal(filters.yearFrom, path ? year : null, `${year}`);
    assert.equal(filters.yearTo, path ? year : null, `${year}`);
  }
  assert.equal(yearSearchPath("pt-BR", 1949), null);
  assert.equal(yearSearchPath("pt-BR", 2101), null);
  for (const year of [null, undefined, 0, 1997.5])
    assert.equal(yearSearchPath("pt-BR", year), null, `${year}`);
});

test("no year: the company alone, with nothing before it", () => {
  const html = line({
    releaseYear: null,
    developers: ["Valve"],
    primaryCompany: { name: "Valve", slug: "valve" },
  });
  assert.equal(words(html), "Valve");
  assert.deepEqual(links(html), [
    {
      className: "game-meta-company",
      href: "/pt-BR/company/valve",
      label: null,
      text: "Valve",
    },
  ]);
});

test("the company is a link only to the page of the name the line prints", () => {
  const linked = line(
    {
      releaseYear: 2022,
      developers: ["FromSoftware"],
      publishers: ["Bandai Namco Entertainment"],
      primaryCompany: { name: "FromSoftware", slug: "fromsoftware" },
    },
    "en",
  );
  assert.equal(words(linked), "2022 · FromSoftware");
  assert.deepEqual(
    links(linked).map(({ className, href }) => [className, href]),
    [
      ["game-meta-link", "/en/search?yearFrom=2022&yearTo=2022"],
      ["game-meta-company", "/en/company/fromsoftware"],
    ],
  );
  // A slug for another company (the publisher's, say) is never used for the
  // studio the line credits: the name stays a word.
  const other = line({
    releaseYear: 2022,
    developers: ["FromSoftware"],
    publishers: ["Bandai Namco Entertainment"],
    primaryCompany: {
      name: "Bandai Namco Entertainment",
      slug: "bandai-namco",
    },
  });
  assert.equal(words(other), "2022 · FromSoftware");
  assert.doesNotMatch(other, /game-meta-company|\/company\//);
  // No slug from the catalogue: a word too.
  const none = line({ releaseYear: 2022, developers: ["FromSoftware"] });
  assert.equal(words(none), "2022 · FromSoftware");
  assert.doesNotMatch(none, /\/company\//);
});

test("held to one line, the year stays whole and the company gives way", () => {
  const html = line(
    {
      releaseYear: 2023,
      developers: ["Bandai Namco Entertainment"],
      primaryCompany: {
        name: "Bandai Namco Entertainment",
        slug: "bandai-namco-entertainment",
      },
    },
    "pt-BR",
    true,
  );
  assert.equal(words(html), "2023 · Bandai Namco Entertainment");
  assert.match(
    html,
    /^<span data-meta-line="true" class="flex min-w-0 [^"]*">/,
  );
  const [year, company] = links(html);
  assert.match(year.className, /^game-meta-link flex-none$/);
  // The cut is the company's own, so its focus ring is drawn whole.
  assert.match(company.className, /^game-meta-company min-w-0 truncate /);
  // Its dot keeps its spaces in the flex row.
  assert.match(html, /<span class="flex-none whitespace-pre"> · <\/span>/);
  // A name with no page is cut the same way.
  assert.match(
    line({ developers: ["Atlus"] }, "pt-BR", true),
    /<span class="min-w-0 truncate [^"]*">Atlus<\/span>/,
  );
  // Nothing to say, no line at all.
  assert.equal(line({}, "pt-BR", true), "");
  // The line that wraps keeps its words in the text, as before.
  assert.doesNotMatch(
    line({ releaseYear: 2023, developers: ["Atlus"] }),
    /data-meta-line|truncate/,
  );
});
