import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The order the search panel offers its rows in.
 *
 * Arrow keys walked the games array alone, so the people a search surfaced
 * were reachable with a mouse and invisible to a keyboard. Fixing that put an
 * ordering in two
 * places: the key handler picks `options[activeIndex]`, and the renderer stamps
 * each row with an index computed from the section lengths. If those two ever
 * disagree, pressing Enter opens a different row than the one highlighted,
 * which is worse than no keyboard support at all.
 *
 * The renderer's offsets are asserted against the source, since rendering React
 * here would need a DOM this project does not test with. The ordering itself is
 * exercised directly.
 */
const source = await readFile(
  path.join(process.cwd(), "src/features/games/components/game-search.tsx"),
  "utf8",
);

/**
 * Mirrors `navigableOptions` and `searchSections` without importing JSX into
 * the test runner.
 */
function options(
  query: string,
  recent: string[],
  results: string[],
  people: string[],
  companies: string[] = [],
) {
  if (query.trim().length < 2) return recent.map((slug) => `game:${slug}`);
  const rows = {
    games: results.map((slug) => `game:${slug}`),
    companies: companies.map((name) => `company:${name}`),
    people: people.map((username) => `person:${username}`),
  };
  const named = companies.some(
    (name) => name.toLowerCase() === query.trim().toLowerCase(),
  );
  const order = named
    ? (["companies", "games", "people"] as const)
    : (["games", "companies", "people"] as const);
  return order.flatMap((section) => rows[section]);
}

test("a short query offers recently viewed and nothing else", () => {
  const flat = options("a", ["zelda", "celeste"], ["ignored"], ["someone"]);
  assert.deepEqual(flat, ["game:zelda", "game:celeste"]);
});

test("a real query offers games, then people", () => {
  const flat = options("cel", ["ignored"], ["celeste"], ["celia"]);
  assert.deepEqual(flat, ["game:celeste", "person:celia"]);
});

test("companies come between the games and the people", () => {
  const flat = options("sega", [], ["sega rally"], ["segafan"], ["Sega Toys"]);
  assert.deepEqual(flat, [
    "game:sega rally",
    "company:Sega Toys",
    "person:segafan",
  ]);
});

test("a query that is a company's whole name opens on the company", () => {
  // "nintendo" finds a dozen games with the word in them, and Nintendo itself
  // was under all of them, past the bottom of the panel.
  const flat = options("nintendo", [], ["nintendogs"], [], ["Nintendo"]);
  assert.deepEqual(flat, ["company:Nintendo", "game:nintendogs"]);
  assert.match(
    source,
    /\? \["companies", "games", "people"\]\s*: \["games", "companies", "people"\]/,
    "the panel no longer puts a company named in full first",
  );
});

test("the header panel offers games, companies and people only", async () => {
  // Lists belong to the search page. Here they were a third section that made
  // the quick answer slower to read and cost a database query on every
  // keystroke, so nothing in this panel may reach for one again.
  assert.ok(
    !/lists\.map|SearchList|t\.lists/.test(source),
    "the header search is offering lists again",
  );
  const route = await readFile(
    path.join(process.cwd(), "src/app/api/igdb/search/route.ts"),
    "utf8",
  );
  assert.ok(
    !route.includes("game_lists"),
    "the search endpoint queries lists again, on every keystroke",
  );
});

test("the renderer offsets each section by the ones before it", () => {
  // Each section starts where the ones the panel put before it end, from the
  // same order the keys walk. Written as source assertions because a
  // mismatch here is silent: every row still renders, they just answer to the
  // wrong index.
  for (const [rows, row, section] of [
    ["results", "game", "games"],
    ["companies", "company", "companies"],
    ["people", "person", "people"],
  ])
    assert.match(
      source,
      new RegExp(
        String.raw`${rows}\.map\(\(${row}, offset\) => \{\s*const index = starts\.${section} \+ offset;`,
      ),
      `the ${section} section no longer offsets by the sections above it`,
    );
  assert.match(
    source,
    /const sections = searchSections\(query, companies\);\s*const starts = sectionStarts\(sections,/,
    "the renderer no longer orders its sections the way the keys walk them",
  );
  assert.match(
    source,
    /return searchSections\(query, companies\)\.flatMap\(/,
    "the keys no longer walk the sections in the panel's order",
  );
});

test("every section is one listbox with labelled groups", () => {
  // Separate listboxes cannot carry a single active option between them,
  // which is what aria-activedescendant on the input has to point at.
  assert.match(
    source,
    /className="search-results"\s*role="listbox"/,
    "the results panel is no longer a single listbox",
  );
  assert.equal(
    (source.match(/role="group"/g) ?? []).length,
    3,
    "expected exactly one group per section: games, companies and people",
  );
  assert.ok(
    !source.includes('role="list"'),
    "a section is still a plain list, so its rows are not options",
  );
});

test("the active descendant is dropped when it points past the end", () => {
  assert.match(
    source,
    /activeIndex >= 0 && activeIndex < optionCount/,
    "a shrinking result set can leave the input pointing at a missing option",
  );
});

test("clearing recently viewed actually sends the delete", async () => {
  // The Supabase query builder is lazy: it sends nothing until something
  // awaits it. This call was `void`ed, which discards it without executing, so
  // the list disappeared from the screen and came back on the next open, with
  // nothing failing and nothing logged because nothing had happened.
  const clear = source.match(
    /const clearRecent = useCallback\([\s\S]*?\}, \[[^\]]*\]\);/,
  )?.[0];
  assert.ok(clear, "the clear callback moved or was renamed");
  assert.ok(
    /await answered\(\s*api\.delete/.test(clear),
    "the delete is not awaited, so it never reaches the database",
  );
  assert.ok(
    !/void api\.delete/.test(clear),
    "the delete is discarded without executing again",
  );
  // The screen must not claim a history was cleared that is still there.
  assert.ok(
    /if \(error\) setRecent\(previous\)/.test(clear),
    "a failed delete leaves the list looking cleared",
  );
});
