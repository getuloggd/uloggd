import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

/**
 * Every game card's facts lead somewhere, as the catalogue's results do
 * (2026-10-23; the owner: every word of the card is a link there, the year
 * included, and every other card should be the same). The year goes to the
 * search for that year's games, the studio to its page, a platform to the
 * search for its games (`game-meta-line.tsx`, whose own tests hold the
 * links). These hold the cards that draw them by hand to that line, and to
 * no link inside another.
 */

const read = async (file: string) =>
  (await readFile(file, "utf8")).replaceAll("\r\n", "\n");

test("the home page's lanes link the year of the date or of the game", async () => {
  const page = await read("src/app/[lang]/(platform)/(home)/page.tsx");
  // The date of the "coming soon" and "most anticipated" lanes, its year a
  // link; the hidden gems say their year and studio, as every card does,
  // and no score (the owner took it off the cards, 2026-10-23).
  assert.match(
    page,
    /<ReleaseDate seconds=\{game\.releaseTimestamp\} lang=\{lang\} \/>/,
  );
  assert.match(page, /meta: releaseDate,/);
  assert.match(page, /<GameMetaLine game=\{game\} lang=\{lang\} oneLine \/>/);
  assert.doesNotMatch(page, /\/100|ratings on uloggd/);
  // No date printed as a plain string any more.
  assert.doesNotMatch(page, /releaseFormatter|String\(game\.releaseYear\)/);
});

test("a company's announced games: the year over the card's own link, not in it", async () => {
  const page = await read(
    "src/app/[lang]/(platform)/publisher/[slug]/page.tsx",
  );
  const upcoming = /async function UpcomingGames[\s\S]*?\n\}\n/.exec(page)?.[0];
  assert.ok(upcoming, "UpcomingGames");
  // The card is no longer one link from edge to edge.
  assert.doesNotMatch(upcoming, /<Link[^>]*\n?[^>]*companyUpcomingCardClass/);
  assert.match(
    upcoming,
    /<div\s+className=\{cn\(\s*companyUpcomingCardClass,\s*"relative /,
  );
  // Its name's link is stretched across it, and draws the ring around it.
  assert.match(
    upcoming,
    /className="[^"]*after:absolute after:inset-0 after:rounded-12[^"]*focus-visible:after:outline-2[^"]*"/,
  );
  // The date's year is a link of its own, beside the name's, not inside it.
  const name = upcoming.indexOf("{game.name}");
  const close = upcoming.indexOf("</Link>", name);
  const dateAt = upcoming.indexOf("<ReleaseDate", close);
  assert.ok(name > 0 && close > name && dateAt > close, "date after the link");
  // The trailers' dates the same way.
  const trailers = /async function RecentTrailers[\s\S]*?\n\}\n/.exec(
    page,
  )?.[0];
  assert.match(
    trailers ?? "",
    /<ReleaseDate\s+seconds=\{trailer\.releaseTimestamp\}/,
  );
});

test("a series' row prints its year beside the game's link, a link itself", async () => {
  const view = await read(
    "src/features/series/components/series-progress-view.tsx",
  );
  const row = view.slice(view.indexOf("<li"), view.indexOf("</li>"));
  const linkEnd = row.indexOf("</Link>");
  assert.ok(linkEnd > 0);
  // The cover and the name inside the game's link; the year after it.
  assert.ok(row.indexOf("<strong>{slot.name}</strong>") < linkEnd);
  assert.ok(row.indexOf("<GameMetaLine") > linkEnd);
  assert.match(row, /game=\{\{ releaseYear: slot\.year \}\}/);
  // A game with no year yet says so in the reader's language: "TBA" was the
  // same English word in all three.
  assert.match(row, /tri\(lang, "A anunciar", "TBA", "Por anunciar"\)/);
  assert.doesNotMatch(row, /: "TBA"/);
  // The row keeps its 5px between the cover, the name and the year.
  assert.match(row, /className="grid content-start gap-1\.25"/);
  // The rules for the game's link no longer reach the year's: one made every
  // link in the row a grid, the other took its underline away.
  const shelves = await read("src/features/series/styles/shelves.css");
  assert.match(
    shelves,
    /\n\.series-progress-list li > a \{\n {2}display: grid;\n {2}gap: 5px;\n\}/,
  );
  assert.doesNotMatch(shelves, /\.series-progress-list a \{/);
  const controls = await read("src/styles/controls.css");
  assert.match(controls, /\n {2}\.series-progress-list li > a,\n/);
  assert.doesNotMatch(controls, /\.series-progress-list a,/);
});

test("a showcase's game card links each platform it names", async () => {
  const markdown = await read(
    "src/components/shared/markdown/markdown-content.tsx",
  );
  const card = /function MdGameCard[\s\S]*?\n\}\n/.exec(markdown)?.[0];
  assert.ok(card, "MdGameCard");
  assert.match(
    card,
    /<small className="md-gc-platforms">[\s\S]*<PlatformFact[\s\S]*<\/small>/,
  );
  assert.doesNotMatch(card, /platforms\.slice\(0, 4\)\.join\(/);
  // The ids come with the game the batch lookup answers (`Game.platformList`).
  assert.match(markdown, /platformList\?: \{ id: number; name: string \}\[\];/);
});
