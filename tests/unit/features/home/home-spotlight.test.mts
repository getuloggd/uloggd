import assert from "node:assert/strict";
import test from "node:test";

import { chooseSpotlight } from "@/features/home/home-spotlight.ts";
import type { Game } from "@/integrations/igdb/igdb.ts";
import { calendarDateFromSeconds } from "@/shared/utils/dates.ts";

/**
 * What the band at the top of the home page says.
 *
 * It is picked from reads the page already does, so the thing worth pinning is
 * the anticipated pool and the honesty of the empty case: a band with
 * nothing in it is the one outcome that would put the page back where it was.
 */

const DAY = 24 * 60 * 60;
const game = (id: number, over: Partial<Game> = {}): Game =>
  ({
    id,
    name: `Game ${id}`,
    slug: `game-${id}`,
    summary: "",
    releaseYear: null,
    releaseTimestamp: null,
    coverUrl: "",
    heroUrl: null,
    genres: [],
    platforms: [],
    platformList: [],
    developers: [],
    publishers: [],
    companySlugs: [],
    companies: [],
    ...over,
  }) as Game;

const soon = Math.floor(Date.now() / 1000) + 30 * DAY;
const noRatings = new Map<number, { rating: number; count: number }>();

test("the spotlight uses the most anticipated shelf, and says when under the name", () => {
  const spotlight = chooseSpotlight(
    "pt-BR",
    {
      upcoming: [game(1, { heroUrl: "art" })],
      anticipated: [game(2, { heroUrl: "art", releaseTimestamp: soon })],
      popular: [game(3, { heroUrl: "art" })],
    },
    new Map([[2, { rating: 0, count: 0, wishlist: 1234 }]]),
  );
  assert.equal(spotlight?.game.id, 2);
  // The date leads the one line under the name; there is no line over it.
  // uloggd's own wishlist count follows, never IGDB's hype, in the shelf's
  // words, short enough to fit a phone's line.
  assert.equal(
    spotlight!.fact,
    `Chega em ${calendarDateFromSeconds(soon, "pt-BR", "long")} · 1.234 na lista de desejos`,
  );
  assert.equal("kicker" in spotlight!, false);
});

test("a game still to come says when even with nobody waiting on it yet", () => {
  const spotlight = chooseSpotlight(
    "en",
    {
      upcoming: [],
      anticipated: [game(5, { releaseTimestamp: soon })],
      popular: [],
    },
    noRatings,
  );
  assert.equal(
    spotlight!.fact,
    `Out on ${calendarDateFromSeconds(soon, "en", "long")}`,
  );
});

test("different openings can choose different illustrated awaited games", () => {
  const candidates = {
    upcoming: [game(1, { heroUrl: "art" })],
    anticipated: [game(2, { heroUrl: "art" }), game(3, { heroUrl: "art" })],
    popular: [],
  };
  assert.equal(
    chooseSpotlight("en", candidates, noRatings, () => 0)?.game.id,
    2,
  );
  assert.equal(
    chooseSpotlight("en", candidates, noRatings, () => 0.99)?.game.id,
    3,
  );
});

test("an awaited game with artwork is preferred to one without", () => {
  const spotlight = chooseSpotlight(
    "en",
    {
      upcoming: [game(1, { heroUrl: "art" })],
      anticipated: [game(2), game(3, { heroUrl: "art" })],
      popular: [],
    },
    noRatings,
  );
  assert.equal(spotlight?.game.id, 3);
});

test("with nothing upcoming it falls back, with uloggd's rating under the name", () => {
  const spotlight = chooseSpotlight(
    "en",
    { upcoming: [], anticipated: [], popular: [game(9, { heroUrl: "art" })] },
    new Map([[9, { rating: 84, count: 212 }]]),
  );
  assert.equal(spotlight?.game.id, 9);
  // Nothing says it is "big right now": being in the band says it.
  assert.equal("kicker" in spotlight!, false);
  assert.equal(spotlight!.fact, "84/100 on uloggd · 212 ratings");
});

test("a game out already that nobody here rated says its year and studio", () => {
  // The line under the name is always there, so the band is the height its
  // placeholder draws: without it, on a phone everything under the band rose
  // a line when the page came in. What it says is the card's own small print,
  // the studio before the publisher, never a figure uloggd does not have.
  const released = {
    releaseYear: 2023,
    releaseTimestamp: Math.floor(Date.now() / 1000) - 400 * DAY,
    developers: ["FromSoftware"],
    publishers: ["Bandai Namco"],
  };
  for (const [lang, ratings] of [
    ["pt-BR", noRatings],
    ["en", new Map([[4, { rating: 0, count: 0, wishlist: 0 }]])],
    ["es", new Map([[4, { rating: 0, count: 0 }]])],
  ] as const) {
    const spotlight = chooseSpotlight(
      lang,
      { upcoming: [], anticipated: [game(4, released)], popular: [] },
      ratings,
    );
    assert.equal(spotlight?.game.id, 4);
    assert.equal(spotlight!.fact, "2023 · FromSoftware");
  }
  // No developer named: the publisher, as a card credits it.
  assert.equal(
    chooseSpotlight(
      "en",
      {
        upcoming: [],
        anticipated: [game(4, { ...released, developers: [] })],
        popular: [],
      },
      noRatings,
    )!.fact,
    "2023 · Bandai Namco",
  );
});

test("a game the catalogue said nothing else about still has its line", () => {
  // No date, no company: the line says there is no date rather than leave
  // the band a line short.
  const spotlight = (lang: "pt-BR" | "en" | "es") =>
    chooseSpotlight(
      lang,
      { upcoming: [], anticipated: [game(4)], popular: [] },
      noRatings,
    )!.fact;
  assert.equal(spotlight("pt-BR"), "Sem data de lançamento");
  assert.equal(spotlight("en"), "No release date");
  assert.equal(spotlight("es"), "Sin fecha de lanzamiento");
  assert.equal(
    chooseSpotlight(
      "en",
      {
        upcoming: [],
        anticipated: [game(4, { developers: ["Team Cherry"] })],
        popular: [],
      },
      noRatings,
    )!.fact,
    "No release date · Team Cherry",
  );
});

test("no catalogue, no band: the page keeps its sentence", () => {
  assert.equal(
    chooseSpotlight(
      "pt-BR",
      { upcoming: [], anticipated: [], popular: [] },
      noRatings,
    ),
    null,
  );
});
