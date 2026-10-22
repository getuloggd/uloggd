import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Everything on a company page that names a slice of its catalogue opens it.
 *
 * The rail said what a company mostly makes and where their games ship, and
 * the chart said how many came out each year, and none of it went anywhere:
 * the reader was told "396 on the 3DS" and left to go and build that search
 * by hand. The catalogue search already takes exactly these filters, so the
 * counts carry IGDB's ids rather than only names, and each one is a link.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

test("the catalogue sweep keeps the ids the search filters by", async () => {
  const igdb = await read("src/integrations/igdb/igdb.ts");
  // Counted in SQL over the stored documents, keeping each genre's and
  // platform's id beside its name, so every slice is a search link.
  const readers = await read("src/features/catalog/server/catalog-readers.ts");
  const start = readers.indexOf("export function companyCatalogue");
  assert.ok(start >= 0, "companyCatalogue is in the readers");
  const sweep = readers.slice(start);
  assert.match(sweep, /genres: \{ id: number; name: string; count: number \}/);
  assert.match(
    sweep,
    /platforms: \{ id: number; name: string; count: number \}/,
  );
  assert.equal((sweep.match(/\(x->>'id'\)::integer as id/g) ?? []).length, 2);
  assert.match(
    igdb,
    /export type CompanySlice = \{ id: number; name: string; count: number \};/,
  );
  assert.match(
    igdb,
    /genres: CompanySlice\[\];\s*\r?\n\s*platforms: CompanySlice\[\];/,
  );
});

// The page draws the rail and the header; the chart is a component of its
// own since 2026-10-21, a client one for its keyboard.
const PAGE = "src/app/[lang]/(platform)/publisher/[slug]/page.tsx";
const PLOT = "src/features/catalog/components/company-release-plot.tsx";

test("the rail and the chart link to the search that reproduces them", async () => {
  const page = await read(PAGE);
  const plot = await read(PLOT);
  // Genres and platforms, the two the rail counts.
  assert.match(
    page,
    /\/\$\{lang\}\/search\?publishers=\$\{companyId\}&\$\{filter\}=\$\{id\}/,
  );
  assert.match(page, /slice\("genres", genre\.id\)/);
  assert.match(page, /slice\("platforms", platform\.id\)/);
  // One year of the chart.
  assert.match(
    plot,
    /search\?publishers=\$\{companyId\}&yearFrom=\$\{entry\.year\}&yearTo=\$\{entry\.year\}/,
  );
  // And the two counts in the header.
  assert.match(page, /href=\{`\$\{searchHref\}&role=publisher`\}/);
  assert.match(page, /href=\{`\$\{searchHref\}&role=developer`\}/);
});

test("the chart is no longer one image with the bars inside it", async () => {
  const plot = await read(PLOT);
  // From the bars themselves to the axis under them, so a comment explaining
  // why the role is gone is not read as the role still being there.
  const start = plot.indexOf("data-company-bars");
  const end = plot.indexOf("data-company-axis");
  assert.ok(start >= 0 && end > start, "the bars come before their axis");
  const chart = plot.slice(start, end);
  // A reader walks past everything inside a role="img", links included.
  assert.doesNotMatch(chart, /role="img"/);
  // Each bar says its own year and count instead.
  assert.match(
    chart,
    /aria-label=\{yearLabel\(entry\.year, entry\.count, lang\)\}/,
  );
  // An empty year is a gap, not a link to nothing and not a focusable
  // element hidden from the reader: a plain span, hidden.
  assert.match(
    chart,
    /<span key=\{entry\.year\}\s+data-empty\s+aria-hidden\s*\/>/,
  );
  // The bars are one tab stop, the year with focus the one that takes it.
  assert.match(chart, /tabIndex=\{entry\.year === current \? 0 : -1\}/);
});
