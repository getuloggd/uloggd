import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { readProjectCss } from "../../../helpers/project-css";

/**
 * The game page's Details list.
 *
 * Release, genres and platforms always have a row ("-" when there is
 * nothing); the other rows appear only with something in them. Temas and
 * Modos asked whether the game had theme or mode names and then drew the
 * linked entries, which are another list: on a game with names and no
 * entries (every game of the browser fixtures) they were a label with nothing
 * beside it, under a Gêneros that said "-".
 */

const PAGE = "src/app/[lang]/(platform)/game/[slug]/page.tsx";

async function detailsBlock() {
  const page = await readFile(PAGE, "utf8");
  const start = page.indexOf('<dl className="game-details">');
  const end = page.indexOf("</dl>", start);
  assert.ok(start > 0 && end > start, "the details list moved");
  return page.slice(start, end);
}

test("each optional details row asks the list it draws", async () => {
  const block = await detailsBlock();
  for (const field of [
    "developers",
    "publishers",
    "themes",
    "modes",
    "engines",
  ]) {
    assert.match(
      block,
      new RegExp(
        `\\{game\\.searchFilters\\.${field}\\.length > 0 && \\([\\s\\S]*?game\\.searchFilters\\.${field}\\.map\\(`,
      ),
      field,
    );
    assert.doesNotMatch(
      block,
      new RegExp(`\\{game\\.${field}\\.length > 0 &&`),
      `${field} is guarded on a list it does not draw`,
    );
  }
  // The rows every game has say "-" when empty.
  for (const field of ["genres", "platforms"])
    assert.match(
      block,
      new RegExp(
        `game\\.searchFilters\\.${field}\\.length\\s*\\?[\\s\\S]*?: "-"`,
      ),
      field,
    );
});

test("the fixture games that showed the empty rows have names but no entries", async () => {
  // What the browser saw: with the rows guarded on the entries, these two
  // are left out instead of drawn empty. (Read, not imported: the stub is
  // server-only.)
  const stub = await readFile("src/integrations/igdb/igdb-e2e.ts", "utf8");
  assert.ok(stub.includes('themes: [adventure ? "Fantasy" : "Action"],'));
  assert.ok(
    stub.includes('modes: [number % 3 ? "Single player" : "Multiplayer"],'),
  );
  const filters = stub.slice(stub.indexOf("searchFilters: {"));
  assert.match(
    filters,
    /^searchFilters: \{[\s\S]*?themes: \[\],\s*modes: \[\],/,
  );
});

/**
 * The duration card at 768: three columns of about 60px, where "Campanha"
 * ran into the next icon and "Com extras" wrapped, its time a line lower.
 * The three columns were for a rail as wide as the page; the body's rules
 * keep the rail in its own column (240px from 761px, 280px above 960px) or
 * split in two under it, so the card keeps its rows at every width. Since
 * 2026-10-23 the card is a bar chart (`GameTimeToBeat`), a row per time at
 * every width: its list's three columns are the name, the bar and the time
 * of one row, never one time each.
 */
test("the duration card keeps its rows where the rail is narrow", async () => {
  const css = (
    await readProjectCss(path.join(process.cwd(), "src/styles/globals.css"))
  ).replace(/\r\n/g, "\n");
  assert.match(
    css,
    /\.game-body-layout \.game-wide-content,\n\.game-body-layout \.game-context-rail \{[^}]*grid-column: auto;/,
  );
  assert.match(
    css,
    /\.game-body-layout \{\n\s*grid-template-columns: minmax\(0, 1fr\) 240px;/,
  );
  assert.doesNotMatch(
    css,
    /(?:^|\n)\s*\.game-time-panel dl \{[^}]*grid-template-columns/,
  );
  // The card is in that rail, and its rows stay rows.
  const page = await readFile(PAGE, "utf8");
  const rail = page.slice(
    page.indexOf('<aside className="game-context-rail">'),
  );
  const card = rail.search(/<GameTimeToBeat\s/);
  assert.ok(card > 0 && card < rail.indexOf("</aside>"));
  const chart = await readFile(
    "src/features/games/components/game-time-to-beat.tsx",
    "utf8",
  );
  assert.match(
    chart,
    /timeToBeatListClass =\s*"[^"]*grid-cols-\[auto_minmax\(0,1fr\)_auto\]/,
  );
  assert.match(
    chart,
    /timeToBeatRowClass =\s*"col-span-3 grid[^"]*grid-cols-subgrid/,
  );
  assert.doesNotMatch(chart, /\b(?:sm|md|lg|max-sm|max-md):grid-cols-3\b/);
});
