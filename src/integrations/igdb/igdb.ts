import "server-only";
import { cache } from "react";
import {
  pickSeries,
  seriesKey,
  seriesRowsFromIgdb,
  type Series,
} from "@/features/series/series-policy";
import { publicCatalogue } from "@/features/catalog/server/catalog-runtime";
import {
  ageRatingsOf,
  type GameAgeRating,
} from "@/integrations/igdb/catalog-age-ratings";
import {
  CATALOG_PAGE_SIZE,
  CATALOG_MAX_PAGE,
} from "@/features/catalog/catalog-policy";
import type { CatalogSearchFilters } from "@/features/catalog/catalog-filter-definitions";
import { E2E_ENABLED } from "@/server/testing/e2e";
import type { LogoGround } from "@/features/catalog/logo-ground";
import { companyLogoGround } from "@/features/catalog/server/company-logo-ground";
import {
  persistentCatalogue,
  localSearch,
} from "@/features/catalog/server/persistent-catalog";
import { localEntities } from "@/features/catalog/server/local-catalog-readers";
import {
  companiesByIds,
  companiesNamed,
  companyBySlug,
  companyCatalogue,
  companySections,
  companyShelf,
  discoveryShelf,
  durationOf,
  editionsOf,
  editionsOfMany,
  eventsOf,
  forYou,
  namesOf,
  countCompanyRows,
  searchCompanyRows,
  seriesMembers,
  topPublishers,
} from "@/features/catalog/server/catalog-readers";

/**
 * The catalogue as the site reads it.
 *
 * Every function here answers from the local catalog database
 * (`catalog.*`, see docs/architecture/catalog-and-community.md), or from the
 * fixtures under the end-to-end harness. None of them reaches IGDB: IGDB
 * feeds the catalog database through the bootstrap, reconciliation and
 * webhooks, out of any request. The names and shapes are the ones pages have
 * always used, so callers did not change when the source did.
 *
 * Without a catalog database configured (a bare development checkout), the
 * readers answer empty rather than fall back to IGDB.
 */
const catalogConfigured = () => Boolean(process.env.CATALOG_DATABASE_URL);

/** A document as the field policy stores it (relations are id arrays). */
type IgdbImage = { image_id: string };
type IgdbGameResponse = {
  id: number;
  name: string;
  slug: string;
  summary?: string;
  storyline?: string;
  first_release_date?: number;
  cover?: IgdbImage;
  artworks?: IgdbImage[];
  screenshots?: IgdbImage[];
  genres?: { id: number; name: string }[];
  platforms?: { id: number; name: string }[];
  alternative_names?: { name: string }[];
  game_type?: number | { id: number; type: string };
  game_localizations?: { cover?: IgdbImage }[];
  version_parent?: number;
  parent_game?: number;
  involved_companies?: {
    developer?: boolean;
    publisher?: boolean;
    company?: { id: number; name: string; slug?: string };
  }[];
  videos?: { video_id: string; name?: string }[];
  themes?: { id: number; name: string }[];
  game_modes?: { id: number; name: string }[];
  game_engines?: { id: number; name: string }[];
  age_ratings?: {
    organization?: { name: string };
    rating_category?: { rating: string };
    // Field policy 5; absent from documents stored before it.
    rating_content_descriptions?: { description?: string }[];
    synopsis?: string;
  }[];
  websites?: { url: string }[];
  external_games?: { uid?: string; external_game_source?: number }[];
  language_supports?: {
    language?: { name: string; native_name?: string; locale?: string };
    language_support_type?: { name: string };
  }[];
  collections?: { id: number; name: string; slug?: string }[];
  franchises?: { id: number; name: string; slug?: string }[];
  similar_games?: number[];
  dlcs?: number[];
  expansions?: number[];
  standalone_expansions?: number[];
  ports?: number[];
  remakes?: number[];
  remasters?: number[];
};

export type GameSearchResult = {
  id: number;
  name: string;
  slug: string;
  coverUrl: string;
  releaseYear: number | null;
  releaseTimestamp: number | null;
  platforms: string[];
  /**
   * The first platform as people say it (IGDB's abbreviation, or the name
   * without its parenthetical) and how many more there are, so a result line
   * reads "1993 · SNES +2" instead of four full names.
   */
  platformLabel?: string | null;
  platformMore?: number;
  kind: "game" | "dlc" | "expansion" | "edition";
  /** The second key spawnd is matched on; see `Game.steamAppId`. */
  steamAppId: number | null;
  spawndAvailable?: boolean;
  /**
   * What tells two results with the same name and cover apart, for the
   * search rows (`features/catalog/game-result-details.ts`): IGDB's
   * `game_type` id (as `Game.type`), the game a DLC belongs to or an
   * edition or port is a version of (`parent_game`, else
   * `version_parent`, as `baseGameOf` reads them; the search route looks
   * its name up), and the first developer credited.
   */
  type?: number | null;
  baseGameId?: number | null;
  developer?: string | null;
};

export type Game = {
  id: number;
  name: string;
  slug: string;
  summary: string;
  releaseYear: number | null;
  releaseTimestamp: number | null;
  coverUrl: string;
  heroUrl: string | null;
  genres: string[];
  platforms: string[];
  /**
   * The same platforms with their ids, for anything that has to store which
   * one somebody meant rather than print the list. A copy records the id and
   * the name together, the way every row here keeps `igdb_id` beside
   * `game_slug`.
   */
  platformList: { id: number; name: string }[];
  developers: string[];
  publishers: string[];
  /**
   * The slugs behind those names, for anything that has to link to a company
   * rather than print it. Every game query asks for these now: a card shows a
   * name, and the name is a link to the studio's page.
   */
  companySlugs: string[];
  /**
   * The same companies with the slug each name links to, and which side of
   * the credit they are on.
   *
   * `developers` and `publishers` are names, which is all a card prints, and
   * `companySlugs` is an unordered set. Anything that wants to turn one name
   * into a link needs the two together, and guessing which slug belongs to
   * which name is how a page credits one studio and links to another.
   */
  companies: {
    name: string;
    slug: string | null;
    developer: boolean;
    publisher: boolean;
  }[];
  /**
   * The one a card prints, with the address behind it.
   *
   * `developers` and `publishers` are names and `companySlugs` is an unordered
   * set of every slug on the game, so nothing paired the name a card shows
   * with the page it belongs to: the credit under a cover was the one piece
   * of a game card that led nowhere. Same choice `primaryGameCompany` makes,
   * the first developer or else the first publisher, resolved once here.
   */
  primaryCompany: { name: string; slug: string } | null;
  /**
   * What the entry is, as IGDB's `game_type` id: 0 a main game, 1 a DLC, 2 an
   * expansion, 8 a remake, 10 an expanded edition, and so on
   * (`gameTypeLabel` names them). Null when the catalogue does not say. A
   * card uses it to mark what is not the game itself.
   */
  type: number | null;
  /**
   * The game on Steam, when IGDB knows it.
   *
   * spawnd's catalogue carries a Steam app id for every one of its games and
   * an IGDB id for two thirds of them, so this is the second way to tell
   * whether a demo exists here: a quarter of the catalogue could never be
   * matched at all, and every one of those had a Steam id sitting in both
   * files. IGDB's `external_game_source` of 1 is Steam; the old `category`
   * field answers nothing on these rows any more.
   */
  steamAppId: number | null;
};

export type CatalogOption = {
  id: number;
  name: string;
  abbreviation?: string | null;
  group?: string | null;
  generation?: number | null;
};

/** Described, read and written in `features/catalog/catalog-filter-definitions.ts`. */
export type {
  CatalogSearchFilters,
  CatalogViewerSets,
} from "@/features/catalog/catalog-filter-definitions";

export type CatalogGame = Game & {
  themes: string[];
  modes: string[];
  engines: string[];
  typeName: string | null;
  spawndAvailable?: boolean;
};

export type CatalogSearchOptions = {
  genres: CatalogOption[];
  platforms: CatalogOption[];
  themes: CatalogOption[];
  modes: CatalogOption[];
  engines: CatalogOption[];
  types: CatalogOption[];
  perspectives: CatalogOption[];
  publishers: CatalogOption[];
};

function imageUrl(
  imageId: string,
  size: "cover_big" | "1080p" | "logo_med" | "thumb" | "original",
) {
  return `https://images.igdb.com/igdb/image/upload/t_${size}/${imageId}.jpg`;
}

/** IGDB answers Steam under `external_game_source = 1`. */
function steamAppIdOf(game: {
  external_games?: { uid?: string; external_game_source?: number }[];
}) {
  return (
    (game.external_games ?? [])
      .map((entry) =>
        entry.external_game_source === 1 && entry.uid
          ? Number(entry.uid)
          : null,
      )
      .find(
        (id): id is number => id !== null && Number.isSafeInteger(id) && id > 0,
      ) ?? null
  );
}

function normalize(game: IgdbGameResponse): Game {
  const hero = game.artworks?.[0] ?? game.screenshots?.[0];
  return {
    id: game.id,
    name: game.name,
    slug: game.slug,
    summary: game.summary ?? "",
    releaseYear: game.first_release_date
      ? new Date(game.first_release_date * 1000).getUTCFullYear()
      : null,
    releaseTimestamp: game.first_release_date ?? null,
    coverUrl: game.cover
      ? imageUrl(game.cover.image_id, "cover_big")
      : "https://images.igdb.com/igdb/image/upload/t_cover_big/nocover.png",
    heroUrl: hero ? imageUrl(hero.image_id, "1080p") : null,
    genres: game.genres?.map((genre) => genre.name).slice(0, 2) ?? [],
    platforms: game.platforms?.map((platform) => platform.name) ?? [],
    platformList: game.platforms?.map(({ id, name }) => ({ id, name })) ?? [],
    developers:
      game.involved_companies
        ?.filter((item) => item.developer && item.company?.name)
        .map((item) => item.company!.name) ?? [],
    publishers:
      game.involved_companies
        ?.filter((item) => item.publisher && item.company?.name)
        .map((item) => item.company!.name) ?? [],
    companySlugs: [
      ...new Set(
        game.involved_companies
          ?.map((item) => item.company?.slug)
          .filter((slug): slug is string => Boolean(slug)) ?? [],
      ),
    ],
    companies:
      game.involved_companies
        ?.filter((item) => item.company?.name)
        .map((item) => ({
          name: item.company!.name,
          slug: item.company?.slug ?? null,
          developer: Boolean(item.developer),
          publisher: Boolean(item.publisher),
        })) ?? [],
    steamAppId: steamAppIdOf(game),
    primaryCompany:
      (game.involved_companies ?? [])
        // A developer first, then anybody: the same order the name follows.
        .slice()
        .sort(
          (a, b) => Number(Boolean(b.developer)) - Number(Boolean(a.developer)),
        )
        .map((item) =>
          item.company?.name && item.company?.slug
            ? { name: item.company.name, slug: item.company.slug }
            : null,
        )
        .find((one): one is { name: string; slug: string } => one !== null) ??
      null,
    type: gameTypeId(game.game_type) ?? null,
  };
}

/**
 * The fallback for a read that decorates a page rather than being it. The
 * catalog database can be briefly unreachable like any service; a home page
 * or a list then shows less instead of an error, and the log says so once a
 * minute rather than once per render.
 */
const saidUnavailable = new Map<string, number>();

function unavailable<T>(what: string, fallback: T) {
  return (error: unknown): T => {
    const now = Date.now();
    if (now - (saidUnavailable.get(what) ?? 0) > 60_000) {
      saidUnavailable.set(what, now);
      console.error(
        `[catalog] ${what} unavailable: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return fallback;
  };
}

function gameTypeId(gameType?: IgdbGameResponse["game_type"]) {
  return typeof gameType === "number" ? gameType : gameType?.id;
}

function searchKind(
  gameType?: IgdbGameResponse["game_type"],
): GameSearchResult["kind"] {
  const id = gameTypeId(gameType);
  if (id === 1) return "dlc";
  if (id === 2 || id === 4) return "expansion";
  if (id === 10 || id === 11 || id === 14) return "edition";
  return "game";
}

const asResponse = (rows: unknown[]) => rows as IgdbGameResponse[];

/**
 * How many games a query reaches, capped, by the same source a search reads:
 * the fixture catalogue in end-to-end runs, the local catalogue otherwise.
 */
export async function countGames(rawQuery: string, cap: number) {
  const query = rawQuery.trim().replace(/\s+/g, " ").slice(0, 80);
  if (E2E_ENABLED) {
    const { e2eCountGames } = await import("@/integrations/igdb/igdb-e2e");
    return e2eCountGames(query, cap);
  }
  if (!catalogConfigured()) return 0;
  return localSearch.count(query.length >= 2 ? query : "", cap);
}

/**
 * The header search's games. Every platform is kept: the search route picks
 * the oldest one as the label and counts the rest as "+N", and a list cut to
 * three said "+2" for a game on twenty.
 */
export async function searchGames(
  rawQuery: string,
): Promise<GameSearchResult[]> {
  const query = rawQuery.trim().replace(/\s+/g, " ").slice(0, 80);
  if (query.length < 2) return [];
  if (E2E_ENABLED) {
    const { e2eGamesByIds } = await import("@/integrations/igdb/igdb-e2e");
    const needle = query.toLocaleLowerCase();
    return e2eGamesByIds(
      Array.from({ length: 60 }, (_, index) => 900_001 + index),
    )
      .filter((game) => game.name.toLocaleLowerCase().includes(needle))
      .slice(0, 12)
      .map((game) => ({
        id: game.id,
        name: game.name,
        slug: game.slug,
        coverUrl: game.coverUrl,
        releaseYear: game.releaseYear,
        releaseTimestamp: game.releaseTimestamp,
        platforms: game.platforms,
        kind: "game" as const,
        steamAppId: game.steamAppId,
        type: game.type,
        baseGameId: null,
        developer: game.developers[0] ?? null,
      }));
  }
  if (!catalogConfigured()) return [];
  const rows = asResponse(await localSearch.search(query));
  return rows.map((raw) => {
    const game = normalize(raw);
    return {
      id: game.id,
      name: game.name,
      slug: game.slug,
      coverUrl: game.coverUrl,
      releaseYear: game.releaseYear,
      releaseTimestamp: game.releaseTimestamp,
      platforms: game.platforms,
      kind: searchKind(raw.game_type),
      steamAppId: game.steamAppId,
      type: game.type,
      baseGameId: raw.parent_game ?? raw.version_parent ?? null,
      developer: game.developers[0] ?? null,
    };
  });
}

const NO_OPTIONS: CatalogSearchOptions = {
  genres: [],
  platforms: [],
  themes: [],
  modes: [],
  engines: [],
  types: [],
  perspectives: [],
  publishers: [],
};

/**
 * The search page's filters. A failing catalog database leaves them empty
 * rather than taking the page down with it.
 */
const catalogOptions = cache((): Promise<CatalogSearchOptions> =>
  readCatalogOptions().catch(
    unavailable("catalogue filter options", NO_OPTIONS),
  ),
);

async function readCatalogOptions(): Promise<CatalogSearchOptions> {
  type Named = { id: number; name: string };
  type Platform = Named & {
    abbreviation?: string;
    generation?: number;
    platform_family?: { name?: string };
    platform_type?: { name?: string };
  };
  if (!catalogConfigured()) return NO_OPTIONS;
  const [
    genres,
    platforms,
    themes,
    modes,
    engines,
    rawTypes,
    perspectives,
    publishers,
  ] = await Promise.all([
    localEntities("genres"),
    localEntities("platforms"),
    localEntities("themes"),
    localEntities("game_modes"),
    localEntities("game_engines"),
    localEntities("game_types"),
    localEntities("player_perspectives"),
    topPublishers(500),
  ]);
  const named = (items: Named[]): CatalogOption[] =>
    items.map(({ id, name }) => ({ id, name }));
  return {
    genres: named(genres as Named[]),
    platforms: (platforms as Platform[]).map((platform) => ({
      id: platform.id,
      name: platform.name,
      abbreviation: platform.abbreviation ?? null,
      generation: platform.generation ?? null,
      group:
        platform.platform_family?.name ?? platform.platform_type?.name ?? null,
    })),
    themes: named(themes as Named[]),
    modes: named(modes as Named[]),
    engines: named(engines as Named[]),
    types: (rawTypes as { id: number; type?: string; name?: string }[]).map(
      ({ id, type, name }) => ({ id, name: type ?? name ?? String(id) }),
    ),
    perspectives: named(perspectives as Named[]),
    publishers,
  };
}

export function getCatalogSearchOptions() {
  if (E2E_ENABLED)
    return import("@/integrations/igdb/igdb-e2e").then(
      ({ e2eCatalogOptions }) => e2eCatalogOptions,
    );
  return catalogOptions();
}

export async function getCatalogPublisherOptions(ids: number[]) {
  const safeIds = [...new Set(ids)]
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .slice(0, 24);
  if (!safeIds.length) return [];
  if (E2E_ENABLED) {
    // Any fixture company, as `companiesByIds` reads any company: a company
    // page's counters open the search with its id.
    const { e2eCompaniesByIds } = await import("@/integrations/igdb/igdb-e2e");
    return e2eCompaniesByIds(safeIds);
  }
  if (!catalogConfigured()) return [];
  return companiesByIds(safeIds).catch(
    unavailable("selected publishers", [] as CatalogOption[]),
  );
}

export async function searchCatalogPublishers(query: string) {
  const normalized = query.trim().replace(/\s+/g, " ").slice(0, 60);
  if (normalized.length < 2) return [];
  if (E2E_ENABLED) {
    const { e2eCatalogOptions } = await import("@/integrations/igdb/igdb-e2e");
    return e2eCatalogOptions.publishers.filter((option) =>
      option.name.toLocaleLowerCase().includes(normalized.toLocaleLowerCase()),
    );
  }
  if (!catalogConfigured()) return [];
  return companiesNamed(normalized, 30);
}

function safeEngineNames(names: string[]) {
  return [...new Set(names.map((name) => name.normalize("NFKC").trim()))]
    .filter((name) => name.length > 0 && name.length <= 80)
    .slice(0, 24);
}

export async function getCatalogEngineOptions(names: string[]) {
  const safeNames = safeEngineNames(names);
  if (!safeNames.length) return [];
  if (E2E_ENABLED) {
    const { e2eCatalogOptions } = await import("@/integrations/igdb/igdb-e2e");
    const wanted = new Set(safeNames.map((name) => name.toLocaleLowerCase()));
    return e2eCatalogOptions.engines.filter((option) =>
      wanted.has(option.name.toLocaleLowerCase()),
    );
  }
  if (!catalogConfigured()) return [];
  return (await localEntities("game_engines", { names: safeNames })).map(
    ({ id, name }) => ({ id, name }),
  );
}

export async function searchCatalogEngines(query: string) {
  const normalized = query
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 60);
  if (normalized.length < 2) return [];
  if (E2E_ENABLED) {
    const { e2eCatalogOptions } = await import("@/integrations/igdb/igdb-e2e");
    return e2eCatalogOptions.engines.filter((option) =>
      option.name.toLocaleLowerCase().includes(normalized.toLocaleLowerCase()),
    );
  }
  if (!catalogConfigured()) return [];
  return (await localEntities("game_engines", { query: normalized }))
    .slice(0, 30)
    .map(({ id, name }) => ({ id, name }));
}

/**
 * Franchises and series (IGDB collections) for the search filters: by id,
 * to name the ones a shared link carries, and by name, for the typeahead.
 * From `catalog.entities`, like engines; never from IGDB on a request.
 */
export type CatalogSeriesKind = "franchises" | "collections";

export async function getCatalogSeriesOptions(
  kind: CatalogSeriesKind,
  ids: number[],
): Promise<CatalogOption[]> {
  const safeIds = [...new Set(ids)]
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .slice(0, 24);
  if (!safeIds.length) return [];
  if (E2E_ENABLED) {
    const { e2eSeriesOptions } = await import("@/integrations/igdb/igdb-e2e");
    return e2eSeriesOptions(kind).filter((option) =>
      safeIds.includes(option.id),
    );
  }
  if (!catalogConfigured()) return [];
  return (await localEntities(kind, { ids: safeIds })).map(({ id, name }) => ({
    id,
    name,
  }));
}

export async function searchCatalogSeries(
  kind: CatalogSeriesKind,
  query: string,
): Promise<CatalogOption[]> {
  const normalized = query
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 60);
  if (normalized.length < 2) return [];
  if (E2E_ENABLED) {
    const { e2eSeriesOptions } = await import("@/integrations/igdb/igdb-e2e");
    return e2eSeriesOptions(kind).filter((option) =>
      option.name.toLocaleLowerCase().includes(normalized.toLocaleLowerCase()),
    );
  }
  if (!catalogConfigured()) return [];
  return (await localEntities(kind, { query: normalized }))
    .slice(0, 30)
    .map(({ id, name }) => ({ id, name }));
}

export type CompanySearchResult = {
  id: number;
  name: string;
  slug: string;
  logoUrl: string | null;
  /** IGDB's id for the logo, which its plate is measured by. */
  logoImageId: string | null;
  status: string | null;
  foundedYear: number | null;
  publishedCount: number;
  developedCount: number;
};

/** The companies tab's count for the search counts, stopping at `cap`. */
export async function countCompanies(rawQuery: string, cap: number) {
  const query = rawQuery.trim().replace(/\s+/g, " ").slice(0, 60);
  if (E2E_ENABLED) {
    // Counted by the tab's own reader with a page of one, so the count never
    // disagrees with the list under it.
    const { e2eSearchCompanies } = await import("@/integrations/igdb/igdb-e2e");
    return Math.min(
      cap,
      e2eSearchCompanies({
        query,
        role: "any",
        status: "any",
        sort: "relevance",
        page: 1,
        pageSize: 1,
      }).total,
    );
  }
  if (!catalogConfigured()) return 0;
  return countCompanyRows(query, cap);
}

export async function searchCompanies(options: {
  query: string;
  role: "any" | "publisher" | "developer";
  status: "any" | "active";
  sort: "relevance" | "name" | "oldest" | "newest" | "catalog";
  page: number;
  pageSize?: number;
}): Promise<{
  companies: CompanySearchResult[];
  total: number;
  totalPages: number;
}> {
  const pageSize = options.pageSize ?? 24;
  if (E2E_ENABLED) {
    // The fixtures credit companies on every game; answering none here left
    // the "Empresas" tab at 0 under the harness.
    const { e2eSearchCompanies } = await import("@/integrations/igdb/igdb-e2e");
    const { companies, total } = e2eSearchCompanies({
      ...options,
      query: options.query.trim().replace(/\s+/g, " ").slice(0, 60),
      pageSize,
    });
    return {
      companies,
      total,
      totalPages: total ? Math.ceil(total / pageSize) : 0,
    };
  }
  if (!catalogConfigured()) return { companies: [], total: 0, totalPages: 0 };
  const { rows, total } = await searchCompanyRows({
    ...options,
    query: options.query.trim().replace(/\s+/g, " ").slice(0, 60),
    pageSize,
  });
  return {
    companies: rows.map((company) => ({
      id: company.id,
      name: company.name,
      slug: company.slug,
      logoUrl: company.logo_image_id
        ? imageUrl(company.logo_image_id, "logo_med")
        : null,
      logoImageId: company.logo_image_id,
      status: company.status,
      foundedYear: company.start_date
        ? new Date(company.start_date * 1000).getUTCFullYear()
        : null,
      publishedCount: company.published_count,
      developedCount: company.developed_count,
    })),
    total,
    totalPages: total ? Math.ceil(total / pageSize) : 0,
  };
}

export async function searchCatalogGames(filters: CatalogSearchFilters) {
  if (E2E_ENABLED) {
    const { searchE2eCatalog } = await import("@/integrations/igdb/igdb-e2e");
    return searchE2eCatalog(filters);
  }
  if (!catalogConfigured())
    return {
      games: [],
      hasMore: false,
      page: filters.page,
      total: 0,
      totalPages: 1,
    };
  const result = await localSearch.browse(filters);
  const games: CatalogGame[] = asResponse(result.rows).map((raw) => ({
    ...normalize(raw),
    genres: raw.genres?.map((row) => row.name) ?? [],
    platforms: raw.platforms?.map((row) => row.name) ?? [],
    themes: raw.themes?.map((row) => row.name) ?? [],
    modes: raw.game_modes?.map((row) => row.name) ?? [],
    engines: raw.game_engines?.map((row) => row.name) ?? [],
    typeName: typeof raw.game_type === "object" ? raw.game_type.type : null,
  }));
  return {
    games,
    hasMore: filters.page * CATALOG_PAGE_SIZE < result.total,
    page: filters.page,
    total: result.total,
    totalPages: Math.min(
      CATALOG_MAX_PAGE,
      Math.max(1, Math.ceil(result.total / CATALOG_PAGE_SIZE)),
    ),
  };
}

export async function getPopularGames(): Promise<Game[]> {
  if (E2E_ENABLED) {
    const { e2ePopularGames } = await import("@/integrations/igdb/igdb-e2e");
    return e2ePopularGames();
  }
  if (!catalogConfigured()) return [];
  return discoveryShelf("popular")
    .then((rows) => asResponse(rows).map(normalize))
    .catch(unavailable("popular games", [] as Game[]));
}

/** Cards by id or slug, from the catalogue (shared cache, then PostgreSQL). */
async function lookupGames<K extends string | number>(
  wanted: K[],
  keyOf: (game: IgdbGameResponse) => K,
): Promise<Map<K, Game>> {
  if (!wanted.length || !catalogConfigured()) return new Map();
  const rows = asResponse(
    await persistentCatalogue.lookup(
      wanted,
      typeof wanted[0] === "number" ? "id" : "slug",
    ),
  );
  return new Map(rows.map((row) => [keyOf(row), normalize(row)]));
}

export async function getGamesByIds(ids: number[]): Promise<Game[]> {
  if (E2E_ENABLED) {
    const { e2eGamesByIds } = await import("@/integrations/igdb/igdb-e2e");
    return e2eGamesByIds(ids);
  }
  const safeIds = [...new Set(ids)]
    .filter((id) => Number.isInteger(id) && id > 0)
    .sort((a, b) => a - b);
  if (!safeIds.length) return [];
  try {
    return [...(await lookupGames(safeIds, (row) => row.id)).values()];
  } catch (error) {
    return unavailable("games by id", [] as Game[])(error);
  }
}

/**
 * What a pile of games is made of, for counting them: every genre, theme and
 * platform with the id the search filters take, who developed each game, when
 * it came out and the series it belongs to (`pickSeries`, the game page's
 * judgement). A card keeps two genres and no themes, which is too little to
 * count a list by, so a list's statistics read this. The rows are the ones
 * `getGamesByIds` reads, from the same lookup and its cache.
 */
export type GameFacts = {
  id: number;
  releaseYear: number | null;
  releaseTimestamp: number | null;
  genres: { id: number; name: string }[];
  themes: { id: number; name: string }[];
  platforms: { id: number; name: string }[];
  developers: { name: string; slug: string | null }[];
  series: Series | null;
};

export async function getGameFactsByIds(
  ids: number[],
): Promise<Map<number, GameFacts>> {
  const safeIds = [...new Set(ids)]
    .filter((id) => Number.isInteger(id) && id > 0)
    .sort((a, b) => a - b);
  if (E2E_ENABLED) {
    const { e2eGamesByIds, e2eCatalogOptions, e2eSeriesOf } =
      await import("@/integrations/igdb/igdb-e2e");
    const series = e2eSeriesOf(safeIds);
    // The fixtures are catalogue cards; their names are matched back to the
    // fixture filter options for the ids.
    const named = (options: CatalogOption[], names: string[] = []) =>
      names.flatMap((name) => {
        const option = options.find((one) => one.name === name);
        return option ? [{ id: option.id, name }] : [];
      });
    return new Map(
      (e2eGamesByIds(safeIds) as CatalogGame[]).map((game) => [
        game.id,
        {
          id: game.id,
          releaseYear: game.releaseYear,
          releaseTimestamp: game.releaseTimestamp,
          genres: named(e2eCatalogOptions.genres, game.genres),
          themes: named(e2eCatalogOptions.themes, game.themes),
          platforms: game.platformList,
          developers: game.companies
            .filter((company) => company.developer)
            .map(({ name, slug }) => ({ name, slug })),
          series: series.get(game.id) ?? null,
        },
      ]),
    );
  }
  if (!safeIds.length || !catalogConfigured()) return new Map();
  const listed = (rows: { id: number; name: string }[] | undefined) =>
    (rows ?? [])
      .filter((row) => row?.name)
      .map(({ id, name }) => ({ id, name }));
  try {
    const rows = asResponse(await persistentCatalogue.lookup(safeIds, "id"));
    return new Map(
      rows.map((row) => [
        row.id,
        {
          id: row.id,
          releaseYear: row.first_release_date
            ? new Date(row.first_release_date * 1000).getUTCFullYear()
            : null,
          releaseTimestamp: row.first_release_date ?? null,
          genres: listed(row.genres),
          themes: listed(row.themes),
          platforms: listed(row.platforms),
          developers: (row.involved_companies ?? [])
            .filter((item) => item.developer && item.company?.name)
            .map((item) => ({
              name: item.company!.name,
              slug: item.company?.slug ?? null,
            })),
          series: pickSeries(row.collections, row.franchises),
        },
      ]),
    );
  } catch (error) {
    return unavailable("facts of games", new Map<number, GameFacts>())(error);
  }
}

// Markdown game cards reference games by slug; cached per slug the same way.
export async function getGamesBySlugs(slugs: string[]): Promise<Game[]> {
  const safeSlugs = [...new Set(slugs.map((slug) => slug.trim().toLowerCase()))]
    .filter((slug) => /^[a-z0-9-]{1,80}$/.test(slug))
    .sort();
  if (!safeSlugs.length) return [];
  if (E2E_ENABLED) {
    const { e2eGamesBySlugs } = await import("@/integrations/igdb/igdb-e2e");
    return e2eGamesBySlugs(safeSlugs);
  }
  try {
    return [...(await lookupGames(safeSlugs, (row) => row.slug)).values()];
  } catch (error) {
    return unavailable("games by slug", [] as Game[])(error);
  }
}

/**
 * The games a set of rows points at, by id and, where the catalogue no longer
 * knows the id (an old IGDB id, a merged entry), by the slug the row kept. A
 * game found by slug is returned under the row's id, so a caller that maps its
 * rows by `igdb_id` needs no second lookup, and a page names the game instead
 * of showing its slug.
 */
export async function getGamesForRows(
  rows: Array<{ igdb_id: number | string | null; game_slug?: string | null }>,
): Promise<Game[]> {
  const ids = [
    ...new Set(rows.map((row) => Number(row.igdb_id)).filter(Boolean)),
  ];
  const byId = await getGamesByIds(ids);
  const found = new Set(byId.map((game) => game.id));
  const missing = rows.filter(
    (row) => !found.has(Number(row.igdb_id)) && row.game_slug,
  );
  if (!missing.length) return byId;
  const bySlug = new Map(
    (await getGamesBySlugs(missing.map((row) => row.game_slug as string))).map(
      (game) => [game.slug, game],
    ),
  );
  const recovered = new Map<number, Game>();
  for (const row of missing) {
    const game = bySlug.get(String(row.game_slug).toLowerCase());
    const id = Number(row.igdb_id);
    if (game && id > 0 && !recovered.has(id))
      recovered.set(id, { ...game, id });
  }
  return [...byId, ...recovered.values()];
}

export type DiscoveryGames = {
  anticipated: Game[];
  upcoming: Game[];
  hiddenGems: Game[];
};

export type GameDetail = Game & {
  searchFilters: {
    genres: { id: number; name: string }[];
    platforms: { id: number; name: string }[];
    themes: { id: number; name: string }[];
    modes: { id: number; name: string }[];
    engines: { id: number; name: string }[];
    // slug is what links a game to its company page; it is optional because
    // IGDB occasionally has a company row without one.
    developers: { id: number; name: string; slug?: string }[];
    publishers: { id: number; name: string; slug?: string }[];
  };
  ageRatings: GameAgeRating[];
  alternativeCovers: {
    url: string;
    source: "default" | "localized" | "edition";
  }[];
  gallery: { id: string; url: string; kind: "screenshot" | "artwork" }[];
  videos: { id: string; name: string }[];
  events: {
    id: number;
    name: string;
    slug: string;
    description: string | null;
    startTimestamp: number | null;
    endTimestamp: number | null;
    liveStreamUrl: string | null;
    imageUrl: string | null;
  }[];
  publishers: string[];
  themes: string[];
  modes: string[];
  engines: string[];
  websites: string[];
  languages: {
    name: string;
    nativeName: string | null;
    /**
     * IGDB's own, like `pt-BR` or `ja-JP`. The region half is the flag the
     * page draws: a language is not a place, so the country it is shown by
     * has to come from the catalogue rather than be guessed from the name.
     */
    locale: string | null;
    support: string[];
  }[];
  related: {
    kind: "expansions" | "editions" | "remakes" | "similar";
    games: Game[];
  }[];
  /**
   * The game this one belongs to, for the "Base game" row of the details:
   * see `baseGameOf`. Null for a main game, or when the catalogue does not
   * hold that game.
   */
  parent: { name: string; slug: string } | null;
  /**
   * The series this game belongs to, or nothing.
   *
   * IGDB has two ideas of a series and a game can be in several of each.
   * `collections` are the specific ones ("Mass Effect Trilogy", "Yakuza"),
   * `franchises` the broad ones ("Star Wars"), and the broad ones are
   * useless here: nobody is playing their way through Star Wars. So the
   * smallest collection wins, a franchise is the fallback, and a series of
   * one is not a series.
   */
  series: Series | null;
  /**
   * Completion times from IGDB, shown under that name. Never mixed with
   * anything uloggd derives from its own sessions.
   */
  timeToBeat: {
    source: "igdb";
    hastily: number | null;
    normally: number | null;
    completely: number | null;
    count: number;
  } | null;
};

/**
 * The game an entry belongs to, from the cards read beside it: the base game
 * of a DLC or an expansion (`parent_game`) first, else the game an edition is
 * a version of (`version_parent`). Null when it has neither, or when the
 * catalogue does not hold that game; never a guess from the other one.
 */
export function baseGameOf(
  raw: { parent_game?: number; version_parent?: number },
  cards: ReadonlyMap<number, { name: string; slug: string }>,
): GameDetail["parent"] {
  const base = cards.get(raw.parent_game ?? raw.version_parent ?? -1);
  return base ? { name: base.name, slug: base.slug } : null;
}

export const getGameBySlug = cache(async function getGameBySlug(
  slug: string,
): Promise<GameDetail | null> {
  if (!/^[a-z0-9-~]{1,255}$/.test(slug)) return null;
  if (E2E_ENABLED) {
    const { e2eGameBySlug } = await import("@/integrations/igdb/igdb-e2e");
    return e2eGameBySlug(slug);
  }
  if (!catalogConfigured()) return null;
  const raw = asResponse(
    await persistentCatalogue.lookup([slug], "slug", true),
  )[0];
  if (!raw) return null;

  const rootId = raw.version_parent ?? raw.id;
  const relatedIds = [
    ...(raw.dlcs ?? []),
    ...(raw.expansions ?? []),
    ...(raw.standalone_expansions ?? []),
    ...(raw.ports ?? []),
    ...(raw.remakes ?? []),
    ...(raw.remasters ?? []),
    ...(raw.similar_games ?? []),
    ...(raw.parent_game ? [raw.parent_game] : []),
    ...(raw.version_parent ? [raw.version_parent] : []),
  ];
  // Everything the page adds to the document, from the same database, at
  // once: other editions, the related games' cards, events and completion
  // times. A failure in one leaves its section out, never the page.
  const [siblings, related, events, time] = await Promise.all([
    editionsOf(rootId)
      .then(asResponse)
      .catch(() => [] as IgdbGameResponse[]),
    persistentCatalogue
      .lookup([...new Set(relatedIds)], "id")
      .then(asResponse)
      .catch(() => [] as IgdbGameResponse[]),
    eventsOf([raw.id], 12).catch(() => []),
    durationOf(raw.id).catch(() => null),
  ]);
  const byId = new Map(related.map((row) => [row.id, row]));
  const pickRelated = (ids: number[] | undefined) =>
    (ids ?? [])
      .map((id) => byId.get(id))
      .filter((row): row is IgdbGameResponse => Boolean(row));

  const coverOptions = new Map<
    string,
    GameDetail["alternativeCovers"][number]
  >();
  const addCover = (
    cover: IgdbImage | undefined,
    source: GameDetail["alternativeCovers"][number]["source"],
  ) => {
    if (cover?.image_id && !coverOptions.has(cover.image_id)) {
      coverOptions.set(cover.image_id, {
        url: imageUrl(cover.image_id, "cover_big"),
        source,
      });
    }
  };
  addCover(raw.cover, "default");
  raw.game_localizations?.forEach((item) => addCover(item.cover, "localized"));
  const parent = raw.version_parent ? byId.get(raw.version_parent) : undefined;
  addCover(parent?.cover, "edition");
  parent?.game_localizations?.forEach((item) =>
    addCover(item.cover, "edition"),
  );
  siblings.forEach((game) => {
    addCover(game.cover, "edition");
    game.game_localizations?.forEach((item) => addCover(item.cover, "edition"));
  });

  const gallery = [
    ...(raw.screenshots ?? []).map((image) => ({
      id: image.image_id,
      url: imageUrl(image.image_id, "1080p"),
      kind: "screenshot" as const,
    })),
    ...(raw.artworks ?? []).map((image) => ({
      id: image.image_id,
      url: imageUrl(image.image_id, "1080p"),
      kind: "artwork" as const,
    })),
  ];
  const usable = (games: IgdbGameResponse[]) =>
    games
      .filter((game) => game.id !== raw.id && game.cover?.image_id)
      .map(normalize);
  const expansions = usable(
    pickRelated([
      ...(raw.dlcs ?? []),
      ...(raw.expansions ?? []),
      ...(raw.standalone_expansions ?? []),
    ]),
  ).slice(0, 12);
  const editions = usable([...siblings, ...pickRelated(raw.ports)]).slice(
    0,
    12,
  );
  const remakes = usable(
    pickRelated([...(raw.remakes ?? []), ...(raw.remasters ?? [])]),
  ).slice(0, 12);
  const similar = usable(pickRelated(raw.similar_games)).slice(0, 12);
  const series = pickSeries(raw.collections, raw.franchises);

  const relatedGroups: GameDetail["related"] = [
    { kind: "expansions", games: expansions },
    { kind: "editions", games: editions },
    { kind: "remakes", games: remakes },
    { kind: "similar", games: similar },
  ];
  const languages = new Map<string, GameDetail["languages"][number]>();
  for (const entry of raw.language_supports ?? []) {
    if (!entry.language?.name || !entry.language_support_type?.name) continue;
    const current = languages.get(entry.language.name) ?? {
      name: entry.language.name,
      nativeName: entry.language.native_name ?? null,
      locale: entry.language.locale ?? null,
      support: [],
    };
    if (!current.support.includes(entry.language_support_type.name)) {
      current.support.push(entry.language_support_type.name);
    }
    languages.set(entry.language.name, current);
  }

  return {
    ...normalize(raw),
    series,
    searchFilters: {
      genres: raw.genres ?? [],
      platforms: raw.platforms ?? [],
      themes: raw.themes ?? [],
      modes: raw.game_modes ?? [],
      engines: raw.game_engines ?? [],
      developers:
        raw.involved_companies
          ?.filter((item) => item.developer && item.company)
          .map((item) => item.company!) ?? [],
      publishers:
        raw.involved_companies
          ?.filter((item) => item.publisher && item.company)
          .map((item) => item.company!) ?? [],
    },
    ageRatings: ageRatingsOf(raw.age_ratings),
    alternativeCovers: [...coverOptions.values()].slice(0, 24),
    gallery,
    // The last six. IGDB lists a game's videos in the order they were added,
    // which the viewer relies on to put the newest first, and the first six
    // were the oldest: launch, accolades and update trailers of a game with
    // more than six never reached the page.
    videos: (raw.videos ?? [])
      .filter((video) => /^[a-zA-Z0-9_-]{6,20}$/.test(video.video_id))
      .slice(-6)
      .map((video) => ({ id: video.video_id, name: video.name || raw.name })),
    events: events.map((event) => ({
      id: event.id,
      name: event.name,
      slug: event.slug,
      description: event.description ?? null,
      startTimestamp: event.start_time ?? null,
      endTimestamp: event.end_time ?? null,
      liveStreamUrl: event.live_stream_url?.startsWith("https://")
        ? event.live_stream_url
        : null,
      imageUrl: event.event_logo
        ? imageUrl(event.event_logo.image_id, "1080p")
        : null,
    })),
    publishers:
      raw.involved_companies
        ?.filter((item) => item.publisher && item.company?.name)
        .map((item) => item.company!.name) ?? [],
    themes: raw.themes?.map((theme) => theme.name) ?? [],
    modes: raw.game_modes?.map((mode) => mode.name) ?? [],
    engines: raw.game_engines?.map((engine) => engine.name) ?? [],
    websites: (raw.websites ?? [])
      .map((website) => website.url)
      .filter((url) => url.startsWith("https://"))
      .slice(0, 8),
    languages: [...languages.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    ),
    related: relatedGroups.filter((group) => group.games.length > 0),
    parent: baseGameOf(raw, byId),
    timeToBeat: time
      ? {
          source: "igdb",
          hastily: time.hastily ?? null,
          normally: time.normally ?? null,
          completely: time.completely ?? null,
          count: time.count ?? 0,
        }
      : null,
  };
});

export async function getDiscoveryGames(): Promise<DiscoveryGames> {
  if (E2E_ENABLED) {
    const { e2eDiscoveryGames } = await import("@/integrations/igdb/igdb-e2e");
    return e2eDiscoveryGames();
  }
  if (!catalogConfigured())
    return { anticipated: [], upcoming: [], hiddenGems: [] };
  const shelf = (kind: Parameters<typeof discoveryShelf>[0]) =>
    discoveryShelf(kind)
      .then((rows) => asResponse(rows).map(normalize))
      .catch(unavailable(`discovery ${kind}`, [] as Game[]));
  const [anticipated, upcoming, hiddenGems] = await Promise.all([
    shelf("anticipated"),
    shelf("upcoming"),
    shelf("gems"),
  ]);
  return { anticipated, upcoming, hiddenGems };
}

/**
 * Recommendations from what a viewer has been looking at: the most common
 * genres of their recent games, then what uloggd people engage with in those
 * genres, minus anything already seen or owned.
 */
export async function getForYouGames(
  recentGameIds: number[],
  excludeIds: number[] = [],
): Promise<Game[]> {
  if (E2E_ENABLED || !catalogConfigured()) return [];
  const seed = [...new Set(recentGameIds)]
    .filter((id) => Number.isInteger(id) && id > 0)
    .slice(0, 30);
  if (seed.length < 2) return [];
  return forYou(seed, excludeIds)
    .then((rows) => asResponse(rows).map(normalize))
    .catch(unavailable("recommendations", [] as Game[]));
}

export type CompanyProfile = {
  id: number;
  name: string;
  slug: string;
  description: string;
  countryCode: number | null;
  foundedTimestamp: number | null;
  logoUrl: string | null;
  /** The plate the logo stands on (`logo-ground.ts`). */
  logoGround: LogoGround;
  websites: string[];
  parent: { name: string; slug: string } | null;
  /** "active", "defunct", "acquired"… straight from IGDB's company_statuses. */
  status: string | null;
  igdbUrl: string | null;
  publishedCount: number;
  developedCount: number;
  published: Game[];
  developed: Game[];
};

export type CompanyTrailer = {
  id: number;
  name: string;
  slug: string;
  releaseTimestamp: number | null;
  video: { id: string; name: string };
};

export type CompanyEvent = {
  id: number;
  name: string;
  slug: string;
  startTimestamp: number | null;
  endTimestamp: number | null;
  liveStreamUrl: string | null;
  logoUrl: string | null;
};

/** Releases per year across the whole catalogue, oldest first. */
export type CompanyTimeline = { year: number; count: number }[];

/**
 * What a company's whole catalogue is made of, from the same sweep that
 * counts the years.
 *
 * The genres and platforms are over every dated release the sweep reached,
 * not over the dozen games the shelves show, which is the difference between
 * "what this company makes" and "what happens to be popular this week".
 */
export type CompanySlice = { id: number; name: string; count: number };

export type CompanyCatalogue = {
  timeline: CompanyTimeline;
  /**
   * Most common first, with how many releases carry each. The id is IGDB's
   * own, which is what the catalogue search filters by, so each slice of the
   * chart can be opened as a search of the company's games.
   */
  genres: CompanySlice[];
  platforms: CompanySlice[];
  /** How many dated releases the counts above are drawn from. */
  counted: number;
};

/**
 * The games in a series, oldest first.
 *
 * The normalisation is the whole of this function, and it is a policy rather
 * than a fact IGDB hands over:
 *
 *   * `game_type = 0` only. A series is the games in it, not their editions,
 *     their DLC, their ports, their remasters or their bundles. Counting
 *     those turns "four of nine" into "four of forty-one" and makes the
 *     number mean nothing.
 *   * Missing covers use the existing fallback; they do not change the count.
 *   * Ordered by release, because a series is a thing people go through in
 *     order, and undated entries go last rather than first.
 *   * All pages, including long-running series. No product cap.
 *
 * A collection is asked for by `collections`, a franchise by `franchises`:
 * they are different tables upstream with the same shape here.
 */
export type SeriesGame = Game & {
  variantNames?: Record<number, string>;
  remakes?: { id: number }[];
  remasters?: { id: number }[];
  ports?: { id: number }[];
  versions?: { id: number }[];
  version_parent?: { id: number } | null;
  parent_game?: { id: number } | null;
};

/**
 * The games of a series, with everything that counts as having played one.
 *
 * Two reads, because IGDB records the two halves in opposite directions. The
 * first asks the collection for its games and gets each one's remakes,
 * remasters and ports, which are stated on the game. The second asks for the
 * editions, which are stated on the edition: a Game of the Year Edition
 * carries `version_parent` and the game it is an edition of carries nothing,
 * and most editions are not main games, so a listing of the collection never
 * contains them however it is filtered.
 *
 * Two requests rather than one per game: the second is a single `where
 * version_parent = (…)` over every game the first returned.
 */
export async function getSeriesGames(
  series: { id: number; kind: "collection" | "franchise" },
  /**
   * Whether the editions are worth reading. They exist to answer "did this
   * person play a version of this game", so a reader with no library does not
   * need them.
   */
  withVersions = true,
): Promise<SeriesGame[]> {
  const memberships = await getSeriesGamesMany([series], { withVersions });
  return memberships.get(seriesKey(series)) ?? [];
}

/**
 * Which series each of a pile of games belongs to, by `pickSeries`, the same
 * judgement the game page makes, read off the stored documents.
 */
export async function getGamesSeries(
  ids: number[],
  { strict = false }: { strict?: boolean; allowStale?: boolean } = {},
): Promise<Map<number, Series>> {
  if (E2E_ENABLED) {
    const { e2eSeriesOf } = await import("@/integrations/igdb/igdb-e2e");
    return e2eSeriesOf(ids);
  }
  const safeIds = [...new Set(ids)]
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .sort((a, b) => a - b);
  const found = new Map<number, Series>();
  if (!safeIds.length || !catalogConfigured()) return found;
  try {
    const rows = asResponse(await persistentCatalogue.lookup(safeIds, "id"));
    for (const row of rows) {
      const series = pickSeries(row.collections, row.franchises);
      if (series) found.set(row.id, series);
    }
  } catch (error) {
    if (strict) throw error;
    unavailable("series of games", null)(error);
  }
  return found;
}

/** Complete memberships and editions, reused per series across summaries and pages. */
export async function getSeriesGamesMany(
  list: { id: number; kind: "collection" | "franchise" }[],
  {
    strict = false,
    withVersions = true,
  }: { strict?: boolean; withVersions?: boolean; allowStale?: boolean } = {},
): Promise<Map<string, SeriesGame[]>> {
  const wanted = [
    ...new Map(
      list
        .filter((one) => Number.isSafeInteger(one.id) && one.id > 0)
        .map((one) => [seriesKey(one), one]),
    ).values(),
  ].sort((a, b) => seriesKey(a).localeCompare(seriesKey(b)));
  const answer = new Map<string, SeriesGame[]>();
  if (E2E_ENABLED) {
    const { e2eSeriesGames } = await import("@/integrations/igdb/igdb-e2e");
    for (const one of wanted)
      answer.set(seriesKey(one), e2eSeriesGames(one.id));
    return answer;
  }
  if (!wanted.length || !catalogConfigured()) return answer;
  const suffix = withVersions ? ":versions" : ":main";
  try {
    const prefix = "series-games:v2:";
    const cached = await publicCatalogue.read<SeriesGame>(
      wanted.map((one) => prefix + seriesKey(one) + suffix),
      async (keys) => {
        const selected = wanted.filter((one) =>
          keys.includes(prefix + seriesKey(one) + suffix),
        );
        const fetched = await readSeriesCatalogue(selected, withVersions);
        return new Map(
          [...fetched].map(([key, value]) => [prefix + key + suffix, value]),
        );
      },
      { ttlMs: 60 * 60_000, staleMs: 6 * 60 * 60_000 },
    );
    for (const one of wanted)
      answer.set(
        seriesKey(one),
        cached.get(prefix + seriesKey(one) + suffix) ?? [],
      );
    return answer;
  } catch (error) {
    if (strict) throw error;
    unavailable("series memberships and editions", null)(error);
    return answer;
  }
}

/**
 * The games of each series and, when asked, their editions, from the local
 * catalogue. Main games only (`game_type = 0`), oldest first, every page; the
 * variants a game counts as (remakes, remasters, ports, editions) come with
 * their names so the progress view can say which version somebody played.
 */
async function readSeriesCatalogue(
  wanted: { id: number; kind: "collection" | "franchise" }[],
  withVersions: boolean,
): Promise<Map<string, SeriesGame[]>> {
  const members = asResponse(await seriesMembers(wanted));
  const editions = withVersions
    ? asResponse(await editionsOfMany(members.map((row) => row.id)))
    : [];
  const variantIds = members.flatMap((row) => [
    ...(row.remakes ?? []),
    ...(row.remasters ?? []),
    ...(row.ports ?? []),
  ]);
  const names = await namesOf([...new Set(variantIds)]);
  for (const row of [...members, ...editions]) names.set(row.id, row.name);
  const answer = new Map<string, SeriesGame[]>();
  for (const one of wanted) {
    const rows = members
      .filter((row) =>
        one.kind === "collection"
          ? (row.collections ?? []).some((item) => item.id === one.id)
          : (row.franchises ?? []).some((item) => item.id === one.id),
      )
      .sort(
        (a, b) =>
          (a.first_release_date ?? Infinity) -
            (b.first_release_date ?? Infinity) || a.id - b.id,
      );
    const shaped = rows.map((row) => ({
      ...row,
      remakes: row.remakes?.map((id) => ({ id })),
      remasters: row.remasters?.map((id) => ({ id })),
      ports: row.ports?.map((id) => ({ id })),
      version_parent: row.version_parent ? { id: row.version_parent } : null,
      parent_game: row.parent_game ? { id: row.parent_game } : null,
    }));
    const editionRows = editions.map((row) => ({
      id: row.id,
      version_parent: row.version_parent ? { id: row.version_parent } : null,
    }));
    answer.set(
      seriesKey(one),
      seriesRowsFromIgdb(shaped, editionRows).map((row) => ({
        ...normalize(row as unknown as IgdbGameResponse),
        remakes: row.remakes,
        remasters: row.remasters,
        ports: row.ports,
        versions: row.versions,
        version_parent: row.version_parent,
        parent_game: row.parent_game,
        variantNames: Object.fromEntries(
          [
            ...(row.remakes ?? []),
            ...(row.remasters ?? []),
            ...(row.ports ?? []),
            ...(row.versions ?? []),
          ].flatMap(({ id }) => (names.has(id) ? [[id, names.get(id)!]] : [])),
        ),
      })),
    );
  }
  return answer;
}

export const getCompanyBySlug = cache(async function getCompanyBySlug(
  slug: string,
): Promise<CompanyProfile | null> {
  if (!/^[a-z0-9-~]{1,255}$/.test(slug)) return null;
  if (E2E_ENABLED) {
    const { e2eCompanyBySlug } = await import("@/integrations/igdb/igdb-e2e");
    return e2eCompanyBySlug(slug);
  }
  if (!catalogConfigured()) return null;
  const company = await companyBySlug(slug);
  if (!company) return null;
  const [published, developed, logoGround] = await Promise.all([
    companyShelf(company.published, 10),
    companyShelf(company.developed, 10),
    company.logo_image_id
      ? companyLogoGround(company.logo_image_id)
      : ("light" as const),
  ]);
  return {
    id: Number(company.id),
    name: company.name,
    slug: company.slug,
    description: company.description?.trim() ?? "",
    countryCode: company.country ?? null,
    foundedTimestamp:
      company.start_date === null ? null : Number(company.start_date),
    // t_original keeps the upload as it was, transparency included.
    logoUrl: company.logo_image_id
      ? imageUrl(company.logo_image_id, "original")
      : null,
    logoGround,
    websites: [
      ...new Set(company.websites.filter((url) => /^https?:\/\//.test(url))),
    ].slice(0, 6),
    parent: company.parent,
    status: company.status,
    igdbUrl: company.igdb_url,
    publishedCount: company.published.length,
    developedCount: company.developed.length,
    published: asResponse(published).map(normalize),
    developed: asResponse(developed).map(normalize),
  };
});

/**
 * Releases per year, genres and platforms over every dated release the
 * company has in the catalogue, counted in one query.
 */
export const getCompanyCatalogue = cache(async function getCompanyCatalogue(
  companyId: number,
): Promise<CompanyCatalogue> {
  const empty: CompanyCatalogue = {
    timeline: [],
    genres: [],
    platforms: [],
    counted: 0,
  };
  if (E2E_ENABLED) {
    const { e2eCompanyCatalogue } =
      await import("@/integrations/igdb/igdb-e2e");
    return e2eCompanyCatalogue(companyId);
  }
  if (!catalogConfigured()) return empty;
  if (!Number.isSafeInteger(companyId) || companyId <= 0) return empty;
  return companyCatalogue(companyId).catch(
    unavailable("company catalogue", empty),
  );
});

const sectionsOf = cache(async (companyId: number) =>
  companySections(companyId).catch(
    unavailable("company sections", {
      upcoming: [],
      trailers: [],
      engaged: [] as number[],
    }),
  ),
);

/** Announced but unreleased, nearest first, the company's own release radar. */
export const getCompanyUpcoming = cache(async function getCompanyUpcoming(
  companyId: number,
): Promise<Game[]> {
  if (E2E_ENABLED) {
    const { e2eCompanyUpcoming } = await import("@/integrations/igdb/igdb-e2e");
    return e2eCompanyUpcoming(companyId);
  }
  if (!catalogConfigured()) return [];
  if (!Number.isSafeInteger(companyId) || companyId <= 0) return [];
  const { upcoming } = await sectionsOf(companyId);
  return asResponse(upcoming).map(normalize);
});

export const getCompanyTrailers = cache(async function getCompanyTrailers(
  companyId: number,
): Promise<CompanyTrailer[]> {
  // None under the harness: a trailer is a YouTube frame, and a test run
  // loads nothing from outside the machine.
  if (E2E_ENABLED || !catalogConfigured()) return [];
  if (!Number.isSafeInteger(companyId) || companyId <= 0) return [];
  const { trailers } = await sectionsOf(companyId);
  return asResponse(trailers).flatMap((game) => {
    // The newest: IGDB lists a game's videos in the order they were added
    // (see the game detail's `videos`), so the first was its oldest, often an
    // announcement trailer years out of date.
    const video = game.videos?.findLast((item) => item.video_id);
    if (!video?.video_id) return [];
    return [
      {
        id: game.id,
        name: game.name,
        slug: game.slug,
        releaseTimestamp: game.first_release_date ?? null,
        video: { id: video.video_id, name: video.name ?? game.name },
      },
    ];
  });
});

export const getCompanyEvents = cache(async function getCompanyEvents(
  companyId: number,
): Promise<CompanyEvent[]> {
  if (E2E_ENABLED || !catalogConfigured()) return [];
  if (!Number.isSafeInteger(companyId) || companyId <= 0) return [];
  const { engaged } = await sectionsOf(companyId);
  if (!engaged.length) return [];
  const events = await eventsOf(engaged, 6).catch(() => []);
  return events.map((event) => ({
    id: event.id,
    name: event.name,
    slug: event.slug,
    startTimestamp: event.start_time ?? null,
    endTimestamp: event.end_time ?? null,
    liveStreamUrl: event.live_stream_url ?? null,
    logoUrl: event.event_logo
      ? imageUrl(event.event_logo.image_id, "thumb")
      : null,
  }));
});
