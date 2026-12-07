import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { releaseChart } from "@/features/catalog/company-timeline.ts";
import type {
  CompanyCatalogue,
  CompanyProfile,
  CompanySearchResult,
} from "@/integrations/igdb/igdb";

/**
 * What the end-to-end harness serves for the companies and the covers.
 *
 * The company search answered nothing under the harness, so the search's
 * "Empresas" tab read 0 although every fixture game credits "uloggd E2E";
 * the company page's shelves, chart and "Em breve" were never drawn with
 * data; and every fixture's cover was the site's logo, which reads as the
 * missing-cover fallback. The readers are asked here as the pages and the
 * API ask them (`igdb-e2e-probe.mts`).
 */

type Served = { status: number; type: string | null; body: string };
type Probe = {
  search: Record<string, string[]> & {
    uloggd: {
      companies: CompanySearchResult[];
      total: number;
      totalPages: number;
    };
  };
  counts: { uloggd: number; everything: number; capped: number };
  company: CompanyProfile & {
    developed: { id: number; type: number | null; coverUrl: string }[];
  };
  archive: { developedCount: number; shelves: number };
  publisher: { id: number; publishedCount: number; shelf: number };
  catalogue: CompanyCatalogue;
  unknownCatalogue: CompanyCatalogue;
  upcoming: string[];
  chips: { id: number; name: string }[];
  covers: { first: string; second: string; unknown: string | null };
  served: Record<"fixtureCover" | "missing" | "malformed" | "outside", Served>;
  pictured: number;
  accessArt: unknown;
};

let probe: Probe | undefined;
function runProbe(): Probe {
  if (probe) return probe;
  const environment: NodeJS.ProcessEnv = { ...process.env, ULOGGD_E2E: "1" };
  const result = spawnSync(
    process.execPath,
    [
      "--conditions=react-server",
      "--import",
      "tsx",
      "tests/unit/fixtures/igdb-e2e-probe.mts",
    ],
    { encoding: "utf8", timeout: 30_000, env: environment },
  );
  assert.equal(result.status, 0, result.stderr);
  probe = JSON.parse(result.stdout.trim().split("\n").at(-1)!) as Probe;
  return probe;
}

test("the companies search finds the company the fixtures credit", () => {
  const { search, counts } = runProbe();
  assert.equal(search.uloggd.total, 1);
  assert.deepEqual(search.uloggd.companies, [
    {
      id: 900_100,
      name: "uloggd E2E",
      slug: "uloggd-e2e",
      logoUrl: null,
      logoImageId: null,
      status: "active",
      foundedYear: 2015,
      publishedCount: 0,
      developedCount: 61,
    },
  ]);
  assert.equal(search.uloggd.totalPages, 1);
  // Folded as the SQL folds the term, and its count is the tab's count.
  assert.deepEqual(search.shouted, ["uloggd-e2e"]);
  assert.equal(counts.uloggd, 1);
  assert.equal(counts.everything, 3);
  assert.equal(counts.capped, 2);
  assert.deepEqual(search.nothing, []);
});

test("the fixture company search keeps the SQL's filters and order", () => {
  const { search } = runProbe();
  // A prefix before a match inside the name, the larger catalogue first.
  assert.deepEqual(search.e2e, ["e2e-publisher", "e2e-archive", "uloggd-e2e"]);
  assert.deepEqual(search.publishers, ["e2e-publisher"]);
  assert.deepEqual(search.active, ["uloggd-e2e"]);
  assert.deepEqual(search.byName, [
    "e2e-archive",
    "e2e-publisher",
    "uloggd-e2e",
  ]);
});

test("the fixture company has shelves of main games with covers", () => {
  const { company, archive, publisher } = runProbe();
  assert.equal(company.developedCount, 61);
  assert.equal(company.publishedCount, 0);
  assert.equal(company.developed.length, 10);
  assert.deepEqual(company.published, []);
  // A shelf holds games, not add-ons: the expansion (E2E Game 45) is not on it.
  assert.ok(company.developed.every((game) => game.type === 0));
  for (const game of company.developed)
    assert.equal(game.coverUrl, `/api/e2e/cover/${game.id}`);
  // No logo: the hero draws its building mark in the plate.
  assert.equal(company.logoUrl, null);
  // Credited, with nothing a shelf can show: the empty state's company.
  assert.deepEqual(archive, { developedCount: 2, shelves: 0 });
  assert.deepEqual(publisher, { id: 1, publishedCount: 61, shelf: 10 });
});

test("the fixture company's catalogue draws the release chart and the breakdowns", () => {
  const { catalogue, unknownCatalogue, upcoming, chips } = runProbe();
  assert.equal(catalogue.counted, 61);
  assert.equal(
    catalogue.timeline.reduce((sum, year) => sum + year.count, 0),
    61,
  );
  const years = catalogue.timeline.map((entry) => entry.year);
  assert.deepEqual(
    years,
    years.toSorted((a, b) => a - b),
  );
  assert.ok(releaseChart(catalogue.timeline), "no chart for the fixtures");
  assert.deepEqual(
    catalogue.genres.map(({ id, count }) => [id, count]),
    [
      [31, 31],
      [12, 30],
    ],
  );
  assert.deepEqual(
    catalogue.platforms.map(({ id, count }) => [id, count]),
    [
      [130, 31],
      [6, 30],
    ],
  );
  assert.equal(unknownCatalogue.counted, 0);
  // E2E Game 60 comes out a year after the harness starts.
  assert.deepEqual(upcoming, ["e2e-game-60"]);
  // A company page's counters open the search with its id, and the chip
  // names it.
  assert.deepEqual(chips, [
    { id: 1, name: "E2E Publisher" },
    { id: 900_100, name: "uloggd E2E" },
  ]);
});

test("each fixture game has its own cover, served only under the harness", () => {
  const { covers, served } = runProbe();
  assert.match(covers.first, /^<svg [^>]*viewBox="0 0 264 352"/);
  assert.match(covers.first, />01<\/text>/);
  assert.notEqual(covers.first, covers.second);
  assert.equal(covers.unknown, null);
  assert.equal(served.fixtureCover.status, 200);
  assert.equal(served.fixtureCover.type, "image/svg+xml; charset=utf-8");
  assert.equal(served.fixtureCover.body, covers.first);
  assert.equal(served.missing.status, 404);
  assert.equal(served.malformed.status, 404);
  assert.equal(served.outside.status, 404);
});

test("the covers give the sign-in pages no picture", () => {
  // The access art is drawn from a popular game's artwork; covers are not
  // artwork, so under the harness the frame keeps the accent's gradient.
  const { pictured, accessArt } = runProbe();
  assert.equal(pictured, 0);
  assert.equal(accessArt, null);
});
