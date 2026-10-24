import spawndCatalogJson from "@/integrations/spawnd/data/spawnd-games.json";
import { E2E_ENABLED } from "@/server/testing/e2e";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { SPAWND_REGISTRY_CACHE_KEY } from "./spawnd-discovery";

const SPAWND_ORIGIN = "https://www.spawnd.gg";

type SupportedLanguage = UiLang;

type SpawndCatalogGame = {
  spawnd_id: number;
  igdb_id: number | null;
  steam_app_id: number | null;
  name: string;
  slug: string;
  description: string | null;
  embed_description: string | null;
  game_type: string;
  /** Whether the demo can be played here, which is not the same question. */
  status: string;
  /** Whether the full game has shipped, from Steam. */
  released: boolean | null;
  /** Steam's own wording: a date, "Coming soon", "Q4 2026", "2027". */
  release_date: string | null;
  platforms: string[];
  game_url: string;
  embed_url: string;
  stores: Record<string, string>;
  wishlist_url: string | null;
};

type SpawndCatalog = {
  generated_at: string;
  count: number;
  games: SpawndCatalogGame[];
  by_igdb_id?: Record<string, SpawndCatalogGame>;
};

type GetSpawndGameParams = {
  igdbId: number;
  /**
   * The same game on Steam, when IGDB knows it.
   *
   * Every game in spawnd's catalogue carries a Steam app id and only two
   * thirds carry an IGDB one, so a quarter of the demos could never be
   * matched to a page here at all, with the id that would have matched them
   * sitting in both files. This is the second key, tried when the first
   * misses.
   */
  steamAppId?: number | null;
  lang: SupportedLanguage;
};

const spawndCatalog = spawndCatalogJson as SpawndCatalog;

const gamesByIgdbId =
  spawndCatalog.by_igdb_id ??
  Object.fromEntries(
    spawndCatalog.games
      .filter(
        (
          game,
        ): game is SpawndCatalogGame & {
          igdb_id: number;
        } => game.igdb_id !== null,
      )
      .map((game) => [String(game.igdb_id), game]),
  );

const gamesBySteamAppId = new Map<number, SpawndCatalogGame>(
  spawndCatalog.games
    .filter((game) => Number.isSafeInteger(game.steam_app_id))
    .map((game) => [game.steam_app_id as number, game]),
);

/**
 * Under the end-to-end harness, one fixture game has a playable demo, so the
 * game page's player can be tested (`tests/e2e/game-spawnd.spec.ts`): E2E
 * Game 14, a page no other spec visits, so the hero's demo link changes
 * nobody else's page. Its addresses are spawnd's real paths; the spec routes
 * them to a stub, and nothing here asks spawnd anything.
 */
const e2eDemo: SpawndCatalogGame = {
  spawnd_id: 900_014,
  igdb_id: 900_014,
  steam_app_id: null,
  name: "E2E Game 14",
  slug: "e2e-game-14",
  description: null,
  embed_description: "Deterministic demo fixture used by browser tests.",
  game_type: "demo",
  status: "active",
  released: true,
  release_date: null,
  platforms: ["windows"],
  game_url: `${SPAWND_ORIGIN}/pt/games/e2e-game-14`,
  embed_url: `${SPAWND_ORIGIN}/pt/games/embed/900014`,
  stores: {},
  wishlist_url: null,
};

function getLocale(lang: SupportedLanguage) {
  return tri(lang, "pt", "en", "es");
}

function fromFile({ igdbId, steamAppId, lang }: GetSpawndGameParams) {
  const locale = getLocale(lang);

  const game =
    (E2E_ENABLED && igdbId === e2eDemo.igdb_id ? e2eDemo : null) ??
    gamesByIgdbId[String(igdbId)] ??
    (steamAppId ? (gamesBySteamAppId.get(steamAppId) ?? null) : null);

  const available =
    game !== null && Number.isSafeInteger(game.spawnd_id) && game.spawnd_id > 0;

  return {
    available,

    gameUrl: game
      ? `${SPAWND_ORIGIN}/${locale}/games/${encodeURIComponent(game.slug)}`
      : null,

    embedUrl: available
      ? `${SPAWND_ORIGIN}/${locale}/games/embed/${game.spawnd_id}?description=true`
      : null,

    catalogUrl: `${SPAWND_ORIGIN}/${locale}`,

    game: game
      ? {
          id: game.spawnd_id,
          igdbId: game.igdb_id,
          steamAppId: game.steam_app_id,
          name: game.name,
          slug: game.slug,
          description: game.embed_description ?? game.description,
          status: game.status,
          released: game.released ?? null,
          releaseDate: game.release_date ?? null,
          gameType: game.game_type,
          platforms: game.platforms,
          stores: game.stores,
          wishlistUrl: game.wishlist_url,
        }
      : null,
  };
}

/** Where an embed stands, as the registry records it. */
export type EmbedStatus =
  "active" | "coming_soon" | "temporarily_unavailable" | "removed" | "unknown";

type RegistryRow = {
  external_id: string;
  game_id: number | null;
  steam_app_id: number | null;
  embed_url: string;
  page_url: string | null;
  status: EmbedStatus;
  playable: boolean;
  metadata: Partial<SpawndCatalogGame>;
  /** The matched game's release date (catalog.games), in seconds. */
  first_release_date: number | null;
};

async function registry(): Promise<RegistryRow[]> {
  const [{ publicCatalogue }, { catalogPool }] = await Promise.all([
    import("@/features/catalog/server/catalog-runtime"),
    import("@/server/db/catalog-pool"),
  ]);
  const key = SPAWND_REGISTRY_CACHE_KEY;
  const answer = await publicCatalogue.read<RegistryRow[]>(
    [key],
    async () => {
      const { rows } = await catalogPool().query<RegistryRow>(
        `select e.external_id, e.game_id, e.steam_app_id, e.embed_url, e.page_url, e.status, e.playable,
           e.metadata, g.first_release_date
         from catalog.game_embeds e left join catalog.games g on g.id = e.game_id
         where e.provider = 'spawnd' and e.status <> 'removed'`,
      );
      return new Map([
        [
          key,
          [
            rows.map((row) => ({
              ...row,
              game_id: row.game_id === null ? null : Number(row.game_id),
              steam_app_id:
                row.steam_app_id === null ? null : Number(row.steam_app_id),
              first_release_date:
                row.first_release_date === null
                  ? null
                  : Number(row.first_release_date),
            })),
          ],
        ],
      ]);
    },
    { ttlMs: 5 * 60_000, staleMs: 60 * 60_000 },
  );
  return answer.get(key)?.[0] ?? [];
}

/**
 * The demo for a game, from the embed registry (`catalog.game_embeds`),
 * which a background job keeps in step with spawnd. Nothing here asks
 * spawnd: a page renders from what the registry already knows. Without a
 * catalog database (a bare checkout, the end-to-end harness) the shipped
 * catalogue file answers instead.
 */
export async function getSpawndGame(params: GetSpawndGameParams) {
  const fallback = fromFile(params);
  if (E2E_ENABLED || !process.env.CATALOG_DATABASE_URL)
    return {
      ...fallback,
      status: (fallback.available ? "active" : "unknown") as EmbedStatus,
    };
  let rows: RegistryRow[];
  try {
    rows = await registry();
  } catch {
    // The registry being unreachable is not a reason to break a game page.
    return {
      ...fallback,
      status: (fallback.available ? "active" : "unknown") as EmbedStatus,
    };
  }
  const row =
    rows.find((one) => one.game_id === params.igdbId) ??
    (params.steamAppId
      ? rows.find((one) => one.steam_app_id === params.steamAppId)
      : undefined);
  const locale = getLocale(params.lang);
  if (!row)
    return {
      available: false,
      status: "unknown" as EmbedStatus,
      gameUrl: null,
      embedUrl: null,
      catalogUrl: `${SPAWND_ORIGIN}/${locale}`,
      game: null,
    };
  const meta = row.metadata;
  const available = row.status === "active" && row.playable;
  return {
    available,
    status: row.status,
    gameUrl: meta.slug
      ? `${SPAWND_ORIGIN}/${locale}/games/${encodeURIComponent(meta.slug)}`
      : row.page_url,
    embedUrl: available
      ? `${SPAWND_ORIGIN}/${locale}/games/embed/${encodeURIComponent(row.external_id)}?description=true`
      : null,
    catalogUrl: `${SPAWND_ORIGIN}/${locale}`,
    game: {
      id: Number(row.external_id),
      igdbId: row.game_id,
      steamAppId: row.steam_app_id,
      name: meta.name ?? "",
      slug: meta.slug ?? "",
      description: meta.embed_description ?? meta.description ?? null,
      status: row.status,
      // Whether the full game is out comes from the catalogue's own release
      // date for the matched game, not from Steam: the replicas never ask
      // Steam, and the demo listing does not say. Unknown without a match.
      // A row cached by the previous build has no date: unknown, not "out".
      released:
        typeof row.first_release_date === "number"
          ? row.first_release_date * 1000 <= Date.now()
          : null,
      releaseDate: null,
      gameType: meta.game_type ?? "demo",
      platforms: meta.platforms ?? [],
      stores: meta.stores ?? {},
      wishlistUrl: meta.wishlist_url ?? null,
    },
  };
}

/**
 * Which games have a playable demo, for the badges on search results and
 * cards: one registry read for a whole list rather than one per game.
 */
export async function spawndAvailability(
  games: { id: number; steamAppId: number | null }[],
): Promise<Set<number>> {
  const available = new Set<number>();
  if (E2E_ENABLED || !process.env.CATALOG_DATABASE_URL) {
    for (const game of games)
      if (
        fromFile({ igdbId: game.id, steamAppId: game.steamAppId, lang: "en" })
          .available
      )
        available.add(game.id);
    return available;
  }
  const rows = await registry().catch(() => [] as RegistryRow[]);
  const byGame = new Set(
    rows
      .filter((row) => row.status === "active" && row.playable && row.game_id)
      .map((row) => row.game_id!),
  );
  const bySteam = new Set(
    rows
      .filter(
        (row) => row.status === "active" && row.playable && row.steam_app_id,
      )
      .map((row) => row.steam_app_id!),
  );
  for (const game of games)
    if (
      byGame.has(game.id) ||
      (game.steamAppId && bySteam.has(game.steamAppId))
    )
      available.add(game.id);
  return available;
}
