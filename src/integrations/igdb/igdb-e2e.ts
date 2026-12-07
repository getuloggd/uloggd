import "server-only";
import {
  CATALOG_PAGE_SIZE,
  CATALOG_MAX_PAGE,
} from "@/features/catalog/catalog-policy";
import type { Series } from "@/features/series/series-policy";
import type {
  CatalogWebsite,
  GameWebsites,
  OfficialHostGames,
} from "@/features/catalog/server/game-websites";
import type { CatalogFilterKey } from "@/features/catalog/catalog-filter-definitions";
import { ageRatingCodesUpTo } from "@/features/age/age-ratings";
import { ageRatingsOf } from "./catalog-age-ratings";
import type {
  CatalogGame,
  CatalogOption,
  CatalogSearchFilters,
  CatalogSearchOptions,
  CompanyCatalogue,
  CompanyProfile,
  CompanySearchResult,
  DiscoveryGames,
  Game,
  GameDetail,
  SeriesGame,
} from "./igdb";

/**
 * Where a fixture game's cover is served under the harness
 * (`app/api/e2e/cover/[id]/route.ts`, from `e2eCoverSvg`).
 *
 * Every fixture used to carry the site's logo as its cover, which reads as
 * the missing-cover fallback, so a shelf of fixtures looked like a shelf of
 * nothing in a screenshot. An address on the site rather than a data URI, as
 * an IGDB cover is an address: it travels wherever a cover does (a page's
 * og:image, the context menu's "Ver imagem", the viewer's link to the
 * original), and none of them takes a `data:` address.
 */
export const e2eCoverUrl = (id: number) => `/api/e2e/cover/${id}`;

/** The cover's colours: one hue per fixture, six apart, then again. */
const COVER_HUES = [262, 204, 158, 32, 342, 48];

export const e2eCatalogOptions: CatalogSearchOptions = {
  genres: [
    { id: 12, name: "RPG" },
    { id: 31, name: "Adventure" },
    { id: 5, name: "Shooter" },
  ],
  platforms: [
    { id: 6, name: "PC (Microsoft Windows)", abbreviation: "PC" },
    { id: 48, name: "PlayStation 4", abbreviation: "PS4" },
    { id: 130, name: "Nintendo Switch", abbreviation: "Switch" },
  ],
  themes: [
    { id: 1, name: "Action" },
    { id: 17, name: "Fantasy" },
  ],
  modes: [
    { id: 1, name: "Single player" },
    { id: 2, name: "Multiplayer" },
  ],
  engines: [
    { id: 1, name: "E2E Engine" },
    { id: 2, name: "E2E Engine Next" },
    { id: 3, name: "PowerPoint" },
  ],
  types: [
    { id: 0, name: "Main Game" },
    { id: 2, name: "Expansion" },
  ],
  perspectives: [
    { id: 1, name: "First person" },
    { id: 2, name: "Third person" },
    { id: 4, name: "Side view" },
  ],
  publishers: [{ id: 1, name: "E2E Publisher" }],
};

/** A stable stand-in for a community score, derived from the fixture id. */
const fixtureScore = (id: number) => 95 - ((id - 900_000) % 30);

/**
 * E2E Game 45 is an expansion of E2E Game 01, so the game page's "Base game"
 * and "Category" rows and the search card's category tag have something to
 * show under the harness. Every other fixture is a main game.
 */
const EXPANSION = { id: 900_045, of: 900_001 };

/**
 * Two fixtures carry a release date, for the rule that a session is not
 * dated before its game came out (`features/journal/session-dates.ts`):
 * E2E Game 61 came out on 2025-06-15, and E2E Game 60 comes out a year
 * from the day the harness starts, so it is never out yet. Every other
 * fixture has none, and none of its sessions is refused.
 */
const RELEASED = {
  900_061: Date.UTC(2025, 5, 15) / 1000,
  900_060:
    Date.UTC(
      new Date().getUTCFullYear() + 1,
      new Date().getUTCMonth(),
      new Date().getUTCDate(),
    ) / 1000,
} as Record<number, number>;

const allGames: CatalogGame[] = Array.from({ length: 61 }, (_, index) => {
  const number = index + 1;
  const adventure = number % 2 === 1;
  return {
    id: 900_000 + number,
    name: `E2E Game ${String(number).padStart(2, "0")}`,
    slug: `e2e-game-${number}`,
    summary: "Deterministic catalog fixture used by browser tests.",
    releaseYear: RELEASED[900_000 + number]
      ? new Date(RELEASED[900_000 + number] * 1000).getUTCFullYear()
      : 2026 - (number % 12),
    releaseTimestamp: RELEASED[900_000 + number] ?? null,
    coverUrl: e2eCoverUrl(900_000 + number),
    heroUrl: null,
    genres: [adventure ? "Adventure" : "RPG"],
    platforms: [adventure ? "Nintendo Switch" : "PC (Microsoft Windows)"],
    platformList: [
      adventure
        ? { id: 130, name: "Nintendo Switch" }
        : { id: 6, name: "PC (Microsoft Windows)" },
    ],
    developers: ["uloggd E2E"],
    publishers: ["E2E Publisher"],
    companySlugs: ["uloggd-e2e", "e2e-publisher"],
    companies: [
      {
        name: "uloggd E2E",
        slug: "uloggd-e2e",
        developer: true,
        publisher: false,
      },
      {
        name: "E2E Publisher",
        slug: "e2e-publisher",
        developer: false,
        publisher: true,
      },
    ],
    primaryCompany: { name: "uloggd E2E", slug: "uloggd-e2e" },
    steamAppId: null,
    type: 900_000 + number === EXPANSION.id ? 2 : 0,
    themes: [adventure ? "Fantasy" : "Action"],
    modes: [number % 3 ? "Single player" : "Multiplayer"],
    engines: [number % 2 ? "E2E Engine" : "E2E Engine Next"],
    typeName: 900_000 + number === EXPANSION.id ? "Expansion" : "Main Game",
    spawndAvailable: number === 1,
  };
});

/**
 * A fixture game's cover: a gradient in its own hue with its number, drawn
 * here so nothing is fetched and no file is added to `public/`. 3:4, the
 * shape every cover frame on the site crops to. Null for an id that is not a
 * fixture game, which the route answers with a 404 like a missing cover.
 */
export function e2eCoverSvg(id: number): string | null {
  if (!allGames.some((game) => game.id === id)) return null;
  const number = id - 900_000;
  const hue = COVER_HUES[number % COVER_HUES.length];
  const deep = (hue + 24 + ((number * 7) % 30)) % 360;
  const label = String(number).padStart(2, "0");
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="264" height="352" viewBox="0 0 264 352">',
    '<defs><linearGradient id="c" x1="0" y1="0" x2="1" y2="1">',
    `<stop offset="0" stop-color="hsl(${hue}, 72%, 60%)"/>`,
    `<stop offset="1" stop-color="hsl(${deep}, 64%, 22%)"/>`,
    "</linearGradient></defs>",
    '<rect width="264" height="352" fill="url(#c)"/>',
    '<text x="22" y="42" fill="#fff" fill-opacity=".72" font-family="system-ui,sans-serif" font-size="17" font-weight="600" letter-spacing="2">E2E GAME</text>',
    `<text x="18" y="322" fill="#fff" fill-opacity=".94" font-family="system-ui,sans-serif" font-size="120" font-weight="700">${label}</text>`,
    "</svg>",
  ].join("");
}

type E2ECompany = Pick<
  CompanyProfile,
  | "id"
  | "name"
  | "slug"
  | "description"
  | "countryCode"
  | "foundedTimestamp"
  | "status"
  | "websites"
> & {
  /** The games credited to it in each role, as `catalog.companies` holds them. */
  developed: number[];
  published: number[];
};

const FIXTURE_IDS = allGames.map((game) => game.id);

/**
 * The companies the fixture games credit, with what their pages and the
 * companies search read under the harness. "uloggd E2E" develops every
 * fixture and "E2E Publisher" publishes every one (its id is the publisher
 * option's, so a filter chip names it). "E2E Archive" is credited with two
 * games the catalogue cannot shelve (ids with no fixture, as a game without a
 * cover is absent from a shelf), which keeps the page's empty state, "credited
 * but nothing to show", reachable.
 */
const E2E_COMPANIES: E2ECompany[] = [
  {
    id: 900_100,
    name: "uloggd E2E",
    slug: "uloggd-e2e",
    description: "Company fixture for catalogue navigation.",
    countryCode: 76,
    foundedTimestamp: Date.UTC(2015, 0, 1) / 1000,
    status: "active",
    websites: ["https://uloggd-e2e.example.com/"],
    developed: FIXTURE_IDS,
    published: [],
  },
  {
    id: 1,
    name: "E2E Publisher",
    slug: "e2e-publisher",
    description: "Publisher fixture for catalogue navigation.",
    countryCode: null,
    foundedTimestamp: null,
    status: null,
    websites: [],
    developed: [],
    published: FIXTURE_IDS,
  },
  {
    id: 900_102,
    name: "E2E Archive",
    slug: "e2e-archive",
    description: "Company fixture whose games no shelf can show.",
    countryCode: null,
    foundedTimestamp: null,
    status: "defunct",
    websites: [],
    developed: [900_901, 900_902],
    published: [],
  },
];

const creditedGames = (company: E2ECompany) =>
  allGames.filter(
    (game) =>
      company.developed.includes(game.id) ||
      company.published.includes(game.id),
  );

/**
 * A company shelf as `companyShelf` reads it: main games only (the expansion
 * is an add-on), the most kept first, as uloggd's own engagement orders the
 * real one, then the newest. The library count stands in for engagement, as
 * it does for the search's "trending" sort.
 */
function e2eShelf(ids: number[], limit = 10): Game[] {
  return allGames
    .filter((game) => ids.includes(game.id) && game.type !== 2)
    .toSorted(
      (a, b) =>
        e2eFacts(b).libraries - e2eFacts(a).libraries ||
        (b.releaseYear ?? 0) - (a.releaseYear ?? 0) ||
        a.id - b.id,
    )
    .slice(0, limit);
}

export function e2eCompanyBySlug(slug: string): CompanyProfile | null {
  const company = E2E_COMPANIES.find((one) => one.slug === slug);
  if (!company) return null;
  const { developed, published, ...profile } = company;
  return {
    ...profile,
    logoUrl: null,
    logoGround: "light",
    parent: null,
    igdbUrl: null,
    publishedCount: published.length,
    developedCount: developed.length,
    published: e2eShelf(published),
    developed: e2eShelf(developed),
  };
}

/**
 * `companyCatalogue` under the harness: releases per year, genres and
 * platforms over every credited fixture. The fixtures carry a year rather
 * than a date, so the year is what is counted.
 */
export function e2eCompanyCatalogue(companyId: number): CompanyCatalogue {
  const company = E2E_COMPANIES.find((one) => one.id === companyId);
  const games = company
    ? creditedGames(company).filter((game) => game.releaseYear !== null)
    : [];
  // Most common first, then by name, as the SQL orders them.
  const tally = (slices: { id: number; name: string }[]) => {
    const counts = new Map<
      number,
      { id: number; name: string; count: number }
    >();
    for (const slice of slices) {
      const held = counts.get(slice.id);
      if (held) held.count += 1;
      else counts.set(slice.id, { ...slice, count: 1 });
    }
    return [...counts.values()].toSorted(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );
  };
  const years = new Map<number, number>();
  for (const game of games)
    years.set(game.releaseYear!, (years.get(game.releaseYear!) ?? 0) + 1);
  return {
    timeline: [...years]
      .map(([year, count]) => ({ year, count }))
      .toSorted((a, b) => a.year - b.year),
    genres: tally(
      games.flatMap((game) =>
        e2eCatalogOptions.genres.filter((genre) =>
          game.genres.includes(genre.name),
        ),
      ),
    ),
    platforms: tally(games.flatMap((game) => game.platformList)),
    counted: games.length,
  };
}

/**
 * `getCompanyUpcoming` under the harness: the credited games not out yet,
 * nearest first, which among the fixtures is E2E Game 60 alone.
 */
export function e2eCompanyUpcoming(companyId: number, now = Date.now()) {
  const company = E2E_COMPANIES.find((one) => one.id === companyId);
  if (!company) return [];
  return creditedGames(company)
    .filter(
      (game) =>
        game.type !== 2 &&
        game.releaseTimestamp !== null &&
        game.releaseTimestamp * 1000 > now,
    )
    .toSorted(
      (a, b) => a.releaseTimestamp! - b.releaseTimestamp! || a.id - b.id,
    )
    .slice(0, 8);
}

/**
 * Folded as `catalog.fold` folds: lowercase, accents dropped, and the
 * compatibility forms (a fullwidth "％" or "＿") made plain, as unaccent
 * makes them.
 */
const fold = (text: string) =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * `searchCompanyRows` and `countCompanyRows` under the harness, with their
 * rules: a company with no credit in the role is never listed, the term is
 * found anywhere in the folded name as typed (a `%` or `_` means itself, as
 * the SQL's escaped pattern makes it), and the exact name ranks before a
 * prefix before the rest. The SQL's trigram match for a misspelt name has no
 * stand-in here.
 */
export function e2eSearchCompanies(options: {
  query: string;
  role: "any" | "publisher" | "developer";
  status: "any" | "active";
  sort: "relevance" | "name" | "oldest" | "newest" | "catalog";
  page: number;
  pageSize: number;
}): { companies: CompanySearchResult[]; total: number } {
  const term = fold(options.query);
  const found = E2E_COMPANIES.flatMap((company) => {
    const name = fold(company.name);
    const credited =
      options.role === "publisher"
        ? company.published.length > 0
        : options.role === "developer"
          ? company.developed.length > 0
          : company.published.length + company.developed.length > 0;
    if (!credited) return [];
    if (options.status === "active" && company.status !== "active") return [];
    if (term && !name.includes(term)) return [];
    const rank = !term ? 3 : name === term ? 0 : name.startsWith(term) ? 1 : 2;
    return [{ company, rank }];
  });
  const catalog = (company: E2ECompany) =>
    company.published.length + company.developed.length;
  const started = (company: E2ECompany) => company.foundedTimestamp;
  const byName = (a: E2ECompany, b: E2ECompany) => a.name.localeCompare(b.name);
  // Nulls last both ways, as `nulls last` orders them.
  const byStart = (a: E2ECompany, b: E2ECompany, direction: 1 | -1) =>
    started(a) === started(b)
      ? 0
      : started(a) === null
        ? 1
        : started(b) === null
          ? -1
          : (started(a)! - started(b)!) * direction;
  const sorted = found.toSorted(
    ({ company: a, rank: rankA }, { company: b, rank: rankB }) =>
      (options.sort === "relevance"
        ? rankA - rankB || catalog(b) - catalog(a) || byName(a, b)
        : options.sort === "name"
          ? byName(a, b)
          : options.sort === "oldest"
            ? byStart(a, b, 1) || byName(a, b)
            : options.sort === "newest"
              ? byStart(a, b, -1) || byName(a, b)
              : catalog(b) - catalog(a) || byName(a, b)) || a.id - b.id,
  );
  const offset = (Math.max(1, options.page) - 1) * options.pageSize;
  return {
    companies: sorted
      .slice(offset, offset + options.pageSize)
      .map(({ company }) => ({
        id: company.id,
        name: company.name,
        slug: company.slug,
        logoUrl: null,
        logoImageId: null,
        status: company.status,
        foundedYear:
          company.foundedTimestamp === null
            ? null
            : new Date(company.foundedTimestamp * 1000).getUTCFullYear(),
        publishedCount: company.published.length,
        developedCount: company.developed.length,
      })),
    total: sorted.length,
  };
}

/** `companiesByIds` under the harness, for the chips a shared link names. */
export function e2eCompaniesByIds(ids: number[]): CatalogOption[] {
  return E2E_COMPANIES.filter((company) => ids.includes(company.id))
    .map(({ id, name }) => ({ id, name }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

export function e2ePopularGames(): Game[] {
  return allGames.slice(0, 16);
}

export function e2eDiscoveryGames(): DiscoveryGames {
  return {
    anticipated: allGames.slice(16, 28),
    upcoming: allGames.slice(28, 40),
    hiddenGems: allGames.slice(40, 52),
  };
}

/**
 * A series the fixture games belong to.
 *
 * The first eight are one saga and the rest are standalone, which is what the
 * series readings need to be testable at all: a progress bar over a library is
 * only meaningful if some of the library is in a series and some of it is not.
 *
 * No remakes, ports or editions here. The equivalence rules are a judgement
 * with their own unit tests against fixed rows; what a browser test can say is
 * that the section draws, counts the right number of slots and marks the games
 * that are in the library.
 */
export const e2eSeries: Series = {
  id: 90_001,
  name: "E2E Saga",
  slug: "e2e-saga",
  kind: "collection",
};
const SAGA = [1, 2, 3, 4, 5, 6, 7, 8].map((number) => 900_000 + number);

// Eight additional series exercise the global workspace without changing the saga.
const WORKSPACE_SERIES = Array.from({ length: 8 }, (_, index) => ({
  id: 91_000 + index,
  name:
    index === 0
      ? "Resident E2E"
      : index === 1
        ? "Persona E2E"
        : `Workspace Saga ${index + 1}`,
  slug: `workspace-saga-${index + 1}`,
  kind: "collection" as const,
  ids: [900_010 + index * 3, 900_011 + index * 3, 900_012 + index * 3],
}));

/**
 * The series the search filters offer under the harness: the fixture series
 * are IGDB collections, and no fixture belongs to a franchise.
 */
export function e2eSeriesOptions(
  kind: "franchises" | "collections",
): CatalogOption[] {
  if (kind === "franchises") return [];
  return [e2eSeries, ...WORKSPACE_SERIES].map(({ id, name }) => ({
    id,
    name,
  }));
}

export function e2eSeriesOf(ids: number[]): Map<number, Series> {
  const held = new Map<number, Series>();
  for (const id of ids) if (SAGA.includes(id)) held.set(id, e2eSeries);
  for (const series of WORKSPACE_SERIES)
    for (const id of ids)
      if (series.ids.includes(id) || (series.id === 91_000 && id === 900_060))
        held.set(id, series);
  return held;
}

export function e2eSeriesGames(seriesId: number): SeriesGame[] {
  if (seriesId === e2eSeries.id)
    return SAGA.flatMap((id) => allGames.filter((game) => game.id === id));
  const series = WORKSPACE_SERIES.find((row) => row.id === seriesId);
  if (!series) return [];
  return series.ids
    .flatMap((id) => allGames.filter((game) => game.id === id))
    .map((game, index) => ({
      ...game,
      ...(seriesId === 91_000 && index === 0
        ? {
            remakes: [{ id: 900_060 }],
            variantNames: { 900060: "Resident E2E Remake" },
          }
        : {}),
    }));
}

const DAY_MS = 86_400_000;

/** A fixture link as `catalog.game_websites` would hold it, observed `daysAgo`. */
type E2EWebsite = {
  igdbWebsiteId: number;
  url: string;
  host: string;
  type: number;
  trusted: boolean;
  daysAgo: number;
};

type E2EOfficialGame = {
  id: number;
  slug: string;
  name: string;
  officialUrl: string;
  officialHost: string;
  websites: E2EWebsite[];
};

/**
 * Two fixture games whose official site the catalogue has known for long and
 * for a few days, for the website readers under the harness
 * (`readGameWebsites` and `readOfficialGamesByHost` in game-websites.ts).
 * Both links were observed with their type, not assumed, and each date is
 * counted back from the moment of the read, so the ages never drift.
 * Nothing ever requests these addresses.
 */
export const E2E_OFFICIAL_GAME_OLD: E2EOfficialGame = {
  id: 900_057,
  slug: "e2e-game-57",
  name: "E2E Game 57",
  officialUrl: "https://old-game.example.com/",
  officialHost: "old-game.example.com",
  websites: [
    {
      igdbWebsiteId: 957_001,
      url: "https://old-game.example.com/",
      host: "old-game.example.com",
      type: 1,
      trusted: true,
      daysAgo: 400,
    },
    {
      // Steam: a store page, never the official site.
      igdbWebsiteId: 957_002,
      url: "https://store.steampowered.com/app/957057/",
      host: "store.steampowered.com",
      type: 13,
      trusted: true,
      daysAgo: 400,
    },
  ],
};

export const E2E_OFFICIAL_GAME_YOUNG: E2EOfficialGame = {
  id: 900_058,
  slug: "e2e-game-58",
  name: "E2E Game 58",
  officialUrl: "https://young-game.example.com/",
  officialHost: "young-game.example.com",
  websites: [
    {
      igdbWebsiteId: 958_001,
      url: "https://young-game.example.com/",
      host: "young-game.example.com",
      type: 1,
      trusted: true,
      daysAgo: 5,
    },
  ],
};

const OFFICIAL_FIXTURES = [E2E_OFFICIAL_GAME_OLD, E2E_OFFICIAL_GAME_YOUNG];

function e2eWebsite(website: E2EWebsite, now: number): CatalogWebsite {
  const seen = new Date(now - website.daysAgo * DAY_MS).toISOString();
  const official = website.type === 1;
  return {
    url: website.url,
    host: website.host,
    igdbWebsiteId: website.igdbWebsiteId,
    type: website.type,
    official,
    trusted: website.trusted,
    firstSeenAt: seen,
    firstSeenBasis: "observed",
    presentSince: seen,
    officialSince: official ? seen : null,
    officialSinceAssumed: false,
    typeObservedAt: seen,
  };
}

/** `readGameWebsites` under the harness: every fixture game, typed. */
export function e2eGameWebsites(
  igdbId: number,
  now = Date.now(),
): GameWebsites {
  const game = allGames.find((item) => item.id === igdbId);
  if (!game) return { available: true, game: null };
  const fixture = OFFICIAL_FIXTURES.find((item) => item.id === igdbId);
  return {
    available: true,
    game: {
      id: game.id,
      slug: game.slug,
      name: game.name,
      gameType: game.type ?? null,
      deleted: false,
      coverUrl: game.coverUrl,
      developers: game.developers,
      publishers: game.publishers,
    },
    typesKnown: true,
    typeTableVerified: true,
    websites: (fixture?.websites ?? []).map((website) =>
      e2eWebsite(website, now),
    ),
  };
}

/** `readOfficialGamesByHost` under the harness, for hosts already normalised. */
export function e2eOfficialGamesByHost(hosts: string[], now = Date.now()) {
  const byHost = new Map<string, OfficialHostGames>();
  for (const host of hosts) {
    const games = OFFICIAL_FIXTURES.flatMap((fixture) =>
      fixture.websites
        .filter((website) => website.type === 1 && website.host === host)
        .slice(0, 1)
        .map((website) => {
          const listed = e2eWebsite(website, now);
          return {
            id: fixture.id,
            slug: fixture.slug,
            name: fixture.name,
            url: listed.url,
            presentSince: listed.presentSince,
            officialSince: listed.officialSince!,
            officialSinceAssumed: false,
            typeObservedAt: listed.typeObservedAt!,
          };
        }),
    );
    if (games.length) byHost.set(host, { total: games.length, games });
  }
  return { verified: true, byHost };
}

/**
 * How many fixture games the search's "Jogos" tab counts for these words,
 * capped as the real count is: the whole fixture catalogue, as the search
 * reads it. The count used to read a list of sixty ids, so the tab said 60
 * over "61 encontrados".
 */
export function e2eCountGames(query: string, cap: number) {
  const needle = query.toLocaleLowerCase();
  return Math.min(
    cap,
    allGames.filter(
      (game) =>
        query.length < 2 || game.name.toLocaleLowerCase().includes(needle),
    ).length,
  );
}

export function e2eGamesByIds(ids: number[]): Game[] {
  return allGames.filter((game) => ids.includes(game.id));
}

export function e2eGamesBySlugs(slugs: string[]): Game[] {
  const wanted = new Set(slugs);
  return allGames.filter((game) => wanted.has(game.slug));
}

/**
 * E2E Game 04's age ratings as IGDB sends them under field policy 5, read by
 * the same mapping as a stored document: more boards than the page's rail
 * shows, one with descriptors and a synopsis (ESRB), one with descriptors
 * only (ClassInd, in Portuguese as the board writes them) and two with
 * neither, so the ratings dialog has every case to draw. ClassInd L keeps
 * the page out of the age check. Its filter facts (`e2eFacts`) carry the
 * same codes.
 */
const E2E_AGE_RATINGS = [
  {
    organization: { name: "ESRB" },
    rating_category: { rating: "E10" },
    rating_content_descriptions: [
      { description: "Fantasy Violence" },
      { description: "Mild Blood" },
    ],
    synopsis:
      "This is an adventure game in which players explore a fixture kingdom and help its inhabitants. Players use swords and magic to defeat fantastical creatures in melee combat; some enemies emit small splashes of red blood when struck.",
  },
  {
    organization: { name: "PEGI" },
    rating_category: { rating: "3" },
  },
  {
    organization: { name: "CLASS_IND" },
    rating_category: { rating: "L" },
    rating_content_descriptions: [{ description: "Violência Fantasiosa" }],
  },
  {
    organization: { name: "USK" },
    rating_category: { rating: "6" },
    rating_content_descriptions: [],
  },
];

/**
 * E2E Game 06's supported languages, as IGDB names them (in English, with
 * its locale and native name), for the language table and its dialog
 * (`game-languages.spec.ts`). Portuguese and English agree with what the
 * game's filter facts say (`e2eFacts`: a Portuguese interface and
 * subtitles, English everywhere); every other game keeps none.
 */
const E2E_LANGUAGES: GameDetail["languages"] = [
  {
    name: "English",
    nativeName: "English (US)",
    locale: "en-US",
    support: ["Interface", "Audio", "Subtitles"],
  },
  {
    name: "Japanese",
    nativeName: "日本語",
    locale: "ja-JP",
    support: ["Audio"],
  },
  {
    name: "Portuguese (Brazil)",
    nativeName: "Português (Brasil)",
    locale: "pt-BR",
    support: ["Interface", "Subtitles"],
  },
  {
    name: "Spanish (Mexico)",
    nativeName: "Español (México)",
    locale: "es-MX",
    support: ["Interface", "Subtitles"],
  },
];

export function e2eGameBySlug(slug: string): GameDetail | null {
  const game = allGames.find((item) => item.slug === slug);
  if (!game) return null;
  const base =
    game.id === EXPANSION.id
      ? allGames.find((item) => item.id === EXPANSION.of)
      : undefined;
  return {
    ...game,
    parent: base ? { name: base.name, slug: base.slug } : null,
    series: e2eSeriesOf([game.id]).get(game.id) ?? null,
    ageRatings: game.id === 900_004 ? ageRatingsOf(E2E_AGE_RATINGS) : [],
    alternativeCovers:
      game.id === 900_002
        ? [
            // The default is the game's own cover, as IGDB's is.
            { url: game.coverUrl, source: "default" },
            { url: "/logo.jpg?edition=localized", source: "localized" },
          ]
        : [],
    gallery:
      game.id === 900_001
        ? [
            { id: "e2e-shot", url: "/logo.jpg", kind: "screenshot" },
            { id: "e2e-art", url: "/logo.jpg", kind: "artwork" },
          ]
        : [],
    videos: [],
    events: [],
    publishers: [],
    searchFilters: {
      genres: [],
      // The platforms the stub's games carry, so anything that offers a
      // platform to pick has something to offer under the harness.
      platforms: game.platformList,
      themes: [],
      modes: [],
      engines: [{ id: 1, name: "E2E Engine" }],
      developers: [{ id: 2, name: "uloggd E2E", slug: "uloggd-e2e" }],
      publishers: [{ id: 1, name: "E2E Publisher", slug: "e2e-publisher" }],
    },
    engines: ["E2E Engine"],
    websites: [],
    languages: game.id === 900_006 ? E2E_LANGUAGES : [],
    related:
      game.id === 900_039 ? [{ kind: "similar", games: [allGames[1]] }] : [],
    // Game 4's rail draws the whole time-to-beat chart: three bars on one
    // scale and a count, its main story the 14 hours its filter facts say
    // (`e2eFacts`). The rest keep the empty state.
    timeToBeat:
      game.id === 900_004
        ? {
            source: "igdb",
            hastily: 14 * 3600,
            normally: 21 * 3600 + 20 * 60,
            completely: 38 * 3600 + 40 * 60,
            count: 1234,
          }
        : null,
  };
}

/**
 * What the fixture games say about the newer filters, derived from the
 * fixture number so every run sees the same catalogue: every third game has
 * a Portuguese interface, every even one Portuguese subtitles, every fourth
 * a ClassInd L (game 4 also the ESRB and USK ratings its page shows) and
 * every fourth after that a ClassInd 14, a main story of 2 to 29 hours
 * except every seventh (unknown), every ninth is in early access, and the
 * library count runs 0 to 4.
 */
function e2eFacts(game: CatalogGame) {
  const number = game.id - 900_000;
  return {
    interface:
      number % 3 === 0 ? ["en", "en-US", "pt", "pt-BR"] : ["en", "en-US"],
    audio: ["en", "en-US"],
    subtitles:
      number % 2 === 0 ? ["en", "en-US", "pt", "pt-BR"] : ["en", "en-US"],
    ageRatings:
      number === 4
        ? ["CLASS_IND:L", "ESRB:E10", "PEGI:3", "USK:6"]
        : number % 4 === 0
          ? ["CLASS_IND:L", "PEGI:3"]
          : number % 4 === 1
            ? ["CLASS_IND:14"]
            : [],
    hours: number % 7 === 0 ? null : (number % 10) * 3 + 2,
    status: number % 9 === 0 ? ("early_access" as const) : null,
    libraries: number % 5,
  };
}

type E2eMatch = (
  game: CatalogGame,
  filters: CatalogSearchFilters,
  facts: ReturnType<typeof e2eFacts>,
) => boolean;

const named =
  (list: "genres" | "platforms", field: "genres" | "platforms") =>
  (game: CatalogGame, ids: number[]) =>
    ids.some((id) =>
      game[field].includes(
        e2eCatalogOptions[list].find((option) => option.id === id)?.name ?? "",
      ),
    );

const languagesMatch = (wanted: string[], held: string[]) =>
  !wanted.length || wanted.some((tag) => held.includes(tag));

/**
 * The test catalogue's reading of each filter, keyed like the SQL
 * (`catalog-postgres/filter-clauses.ts`), so a new filter cannot be left
 * out here either. Every fixture game counts as rated, reviewed and
 * anticipated by the community, as it did when these read IGDB numbers; the
 * community filters narrow nothing.
 */
const E2E_MATCHES: Record<CatalogFilterKey, E2eMatch> = {
  genres: (game, f) =>
    !f.genres.length ||
    (f.genresMode === "all"
      ? f.genres.every((id) => named("genres", "genres")(game, [id]))
      : named("genres", "genres")(game, f.genres)),
  genresMode: () => true,
  platforms: (game, f) =>
    !f.platforms.length || named("platforms", "platforms")(game, f.platforms),
  themes: () => true,
  themesMode: () => true,
  modes: () => true,
  perspectives: (game, f) =>
    !f.perspectives.length ||
    f.perspectives.some((id) =>
      id === 1 ? game.id % 2 === 0 : id === 2 ? game.id % 2 === 1 : false,
    ),
  engines: (game, f) =>
    !f.engines.length || f.engines.some((name) => game.engines.includes(name)),
  types: (game, f) => !f.types.length || f.types.includes(game.type ?? 0),
  publishers: () => true,
  publisherRole: () => true,
  franchises: (_game, f) => !f.franchises.length,
  collections: (game, f) =>
    !f.collections.length ||
    f.collections.includes(e2eSeriesOf([game.id]).get(game.id)?.id ?? -1),
  releaseStatus: (game, f) => {
    const currentYear = new Date().getUTCFullYear();
    return (
      f.releaseStatus === "all" ||
      (f.releaseStatus === "released"
        ? (game.releaseYear ?? 0) <= currentYear
        : (game.releaseYear ?? 0) > currentYear)
    );
  },
  // The fixtures carry a year, not a date: only "this year" can be told.
  releasePeriod: (game, f) =>
    f.releasePeriod === "any" ||
    (f.releasePeriod === "this-year" &&
      game.releaseYear === new Date().getUTCFullYear()),
  yearFrom: () => true,
  yearTo: () => true,
  statuses: (_game, f, facts) =>
    !f.statuses.length ||
    (facts.status !== null && f.statuses.includes(facts.status)),
  hideCancelled: () => true,
  includeObscure: () => true,
  demo: (game, f) => !f.demo || game.spawndAvailable === true,
  onSteam: (game, f) => !f.onSteam || game.steamAppId !== null,
  languages: (_game, f, facts) =>
    languagesMatch(f.languages, [
      ...facts.interface,
      ...facts.audio,
      ...facts.subtitles,
    ]),
  interfaceLanguages: (_game, f, facts) =>
    languagesMatch(f.interfaceLanguages, facts.interface),
  audioLanguages: (_game, f, facts) =>
    languagesMatch(f.audioLanguages, facts.audio),
  subtitleLanguages: (_game, f, facts) =>
    languagesMatch(f.subtitleLanguages, facts.subtitles),
  ageRating: (_game, f, facts) => {
    if (!f.ageRating) return true;
    const [board, rating] = f.ageRating.toLowerCase().split(":");
    const codes = ageRatingCodesUpTo(board, rating);
    return facts.ageRatings.some((code) => codes.includes(code));
  },
  hoursMin: (_game, f, facts) =>
    f.hoursMin === null || (facts.hours !== null && facts.hours >= f.hoursMin),
  hoursMax: (_game, f, facts) =>
    f.hoursMax === null || (facts.hours !== null && facts.hours <= f.hoursMax),
  ratedOnly: () => true,
  reviewedOnly: () => true,
  anticipatedOnly: () => true,
  ratingMin: () => true,
  ratingCountMin: () => true,
  libraryCountMin: (_game, f, facts) =>
    f.libraryCountMin === null || facts.libraries >= f.libraryCountMin,
  // The viewer's games come from the test database through the same reader
  // as production; without them the filter matches nothing, as the SQL does.
  played: (game, f) =>
    !f.played || (f.viewer?.played.includes(game.id) ?? false),
  inLibrary: (game, f) =>
    !f.inLibrary || (f.viewer?.library.includes(game.id) ?? false),
  wishlist: (game, f) =>
    !f.wishlist || (f.viewer?.wishlist.includes(game.id) ?? false),
  unplayed: (game, f) =>
    !f.unplayed || (f.viewer ? !f.viewer.played.includes(game.id) : false),
  hideIgnored: (game, f) =>
    !f.hideIgnored || (f.viewer ? !f.viewer.ignored.includes(game.id) : false),
};

export async function searchE2eCatalog(filters: CatalogSearchFilters) {
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  const matches = Object.values(E2E_MATCHES);
  let games = allGames.filter((game) => {
    if (!game.name.toLowerCase().includes(filters.query.toLowerCase()))
      return false;
    const facts = e2eFacts(game);
    return matches.every((match) => match(game, filters, facts));
  });
  if (filters.sort === "name")
    games = games.toSorted((a, b) => a.name.localeCompare(b.name));
  if (filters.sort === "rating" || filters.sort === "votes")
    games = games.toSorted(
      (a, b) => fixtureScore(b.id) - fixtureScore(a.id) || a.id - b.id,
    );
  if (filters.sort === "trending")
    games = games.toSorted(
      (a, b) => e2eFacts(b).libraries - e2eFacts(a).libraries || a.id - b.id,
    );
  const total = games.length;
  const totalPages = Math.min(
    CATALOG_MAX_PAGE,
    Math.max(1, Math.ceil(total / CATALOG_PAGE_SIZE)),
  );
  const offset = (filters.page - 1) * CATALOG_PAGE_SIZE;
  return {
    games: games.slice(offset, offset + CATALOG_PAGE_SIZE),
    hasMore: filters.page < totalPages,
    page: filters.page,
    total,
    totalPages,
  };
}
