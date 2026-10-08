/**
 * npm run qirvox:validate -- [base URL, default http://localhost:3100]
 *
 * Catalogue search through the application's own endpoints, checked for
 * what a person sees: the right game first for the hard queries, pages that
 * neither repeat nor skip, filters that hold on every row, sorts that sort,
 * and counts. Then /api/health/search says which engine answered and how
 * often it fell back. Read-only; safe against production.
 */
const base = (process.argv[2] ?? "http://localhost:3100").replace(/\/$/, "");
const failures: string[] = [];
const check = (ok: boolean, message: string) => {
  console.log(`${ok ? "pass" : "FAIL"}  ${message}`);
  if (!ok) failures.push(message);
};

async function get<T>(path: string): Promise<T> {
  const response = await fetch(base + path, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

type Game = {
  id: number;
  name: string;
  release_year: number | null;
  platforms: unknown[];
};
type Page = {
  data: Game[];
  page: {
    number: number;
    size: number;
    total_items: number;
    total_pages: number;
  };
};
const games = (query: string, extra = "") =>
  get<Page>(`/api/v1/games?q=${encodeURIComponent(query)}${extra}`);
const names = (list: { name: string }[]) => list.map((g) => g.name);
const platformNames = (game: Game) =>
  game.platforms.map((p) =>
    typeof p === "string" ? p : (p as { name: string }).name,
  );

// The hard queries, through the global search (autocomplete).
const expected: [string, RegExp][] = [
  ["megaman x5", /^Mega Man X5$/],
  ["mega man x5", /^Mega Man X5$/],
  ["mega man x 5", /^Mega Man X5$/],
  ["megamn x5", /^Mega Man X5$/],
  ["witcher 3", /^The Witcher 3: Wild Hunt$/],
  ["the witcher 3", /^The Witcher 3: Wild Hunt$/],
  ["ff7", /^Final Fantasy VII$/],
  ["final fantasy vii", /^Final Fantasy VII$/],
  ["gta 5", /^Grand Theft Auto V$/],
  ["gta v", /^Grand Theft Auto V$/],
  ["resident evil 4", /^Resident Evil 4$/],
  ["re4", /^Resident Evil 4$/],
  ["dark souls 3", /^Dark Souls III$/],
  ["dark souls iii", /^Dark Souls III$/],
  ["minecraft", /^Minecraft/],
  ["counter strike 2", /^Counter-Strike 2$/],
  ["cs2", /^Counter-Strike 2$/],
  ["pokemon", /^Pok[eé]mon/],
  ["pokemon emerald", /^Pok[eé]mon Emerald/],
];
for (const [query, pattern] of expected) {
  const { results } = await get<{ results: { name: string }[] }>(
    `/api/igdb/search?q=${encodeURIComponent(query)}`,
  );
  check(
    pattern.test(results[0]?.name ?? ""),
    `search "${query}" -> ${results[0]?.name ?? "nothing"}`,
  );
}

// Pages: consecutive, no repeats, the same total on every page.
{
  const pages = await Promise.all(
    [1, 2, 3, 4].map((page) => games("mega man", `&page=${page}`)),
  );
  const ids = pages.flatMap((p) => p.data.map((g) => g.id));
  check(
    new Set(ids).size === ids.length,
    `"mega man" pages 1-4: ${ids.length} games, no repeats`,
  );
  check(
    pages.every((p) => p.data.length === 24),
    `"mega man" pages 1-4 are full (24 each)`,
  );
  check(
    new Set(pages.map((p) => p.page.total_items)).size === 1,
    `"mega man" total is stable across pages (${pages[0].page.total_items})`,
  );
  const last = pages[0].page.total_pages;
  const tail = await games("mega man", `&page=${last}`);
  check(
    tail.data.length > 0 && tail.data.length <= 24,
    `"mega man" last page ${last} has ${tail.data.length}`,
  );
  check(
    names(pages[0].data)[0] === "Mega Man",
    `"mega man" first is Mega Man (${names(pages[0].data)[0]})`,
  );
}

// Filters hold on every row.
{
  const pc = await games("final fantasy", "&platforms=6");
  check(
    pc.data.length > 0 &&
      pc.data.every((g) => platformNames(g).some((n) => /PC/.test(n))),
    `"final fantasy" on PC: ${pc.data.length} rows, all on PC`,
  );
  const years = await games("mario", "&yearFrom=2015&yearTo=2020");
  check(
    years.data.length > 0 &&
      years.data.every(
        (g) =>
          g.release_year !== null &&
          g.release_year >= 2015 &&
          g.release_year <= 2020,
      ),
    `"mario" 2015-2020: ${years.data.length} rows, all in range`,
  );
  const few = await games("hollow knight", "&platforms=6");
  check(
    few.page.total_items === few.data.length || few.page.total_items > 0,
    `"hollow knight" on PC: ${few.page.total_items} total`,
  );
}

// Sorts.
{
  const newest = await games("zelda", "&sort=newest");
  const years = newest.data.map((g) => g.release_year ?? 0);
  check(
    years.every((year, i) => i === 0 || year <= years[i - 1]),
    `"zelda" newest first: ${years.slice(0, 5).join(", ")}...`,
  );
}

// Counts.
{
  const counts = await get<{ data: { games: number } }>(
    "/api/v1/search/counts?q=mega%20man",
  );
  check(counts.data.games > 0, `"mega man" count: ${counts.data.games}`);
}

const health = await get<{
  engine: string;
  index: { state: string; documents: number } | null;
  counts: Record<string, number>;
  fallbacks: Record<string, number>;
}>("/api/health/search");
console.log(
  "\nworker that answered /api/health/search:",
  JSON.stringify({
    engine: health.engine,
    index: health.index?.state,
    documents: health.index?.documents,
    counts: health.counts,
    fallbacks: health.fallbacks,
  }),
);
console.log(
  `\n${failures.length ? `${failures.length} failed` : "all passed"}`,
);
if (failures.length) process.exitCode = 1;
