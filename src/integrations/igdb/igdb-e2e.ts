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
import type {
  CatalogGame,
  CatalogOption,
  CatalogSearchFilters,
  CatalogSearchOptions,
  CompanyProfile,
  DiscoveryGames,
  Game,
  GameDetail,
  SeriesGame,
} from "./igdb";

export function e2eCompanyBySlug(slug: string): CompanyProfile | null {
  if (slug !== "uloggd-e2e") return null;
  return {
    id: 900_100,
    name: "uloggd E2E",
    slug,
    description: "Company fixture for catalogue navigation.",
    countryCode: null,
    foundedTimestamp: null,
    logoUrl: null,
    websites: [],
    parent: null,
    status: null,
    igdbUrl: null,
    publishedCount: 0,
    developedCount: 47,
    published: [],
    developed: [],
  };
}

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
    coverUrl: "/logo.jpg",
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
 * for a few days, for the Arcade's Oficial flows under the harness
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
    ageRatings: [],
    alternativeCovers:
      game.id === 900_002
        ? [
            { url: "/logo.jpg", source: "default" },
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
    languages: [],
    related:
      game.id === 900_039 ? [{ kind: "similar", games: [allGames[1]] }] : [],
    timeToBeat: null,
  };
}

/**
 * What the fixture games say about the newer filters, derived from the
 * fixture number so every run sees the same catalogue: every third game has
 * a Portuguese interface, every even one Portuguese subtitles, every fourth
 * a ClassInd L and every fourth after that a ClassInd 14, a main story of
 * 2 to 29 hours except every seventh (unknown), every ninth is in early
 * access, and the library count runs 0 to 4.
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
      number % 4 === 0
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
