/**
 * Which IGDB fields uloggd keeps, and why.
 *
 * IGDB answers "what is this game". uloggd answers "what does our community
 * think and do with it". Everything here is identity, catalogue structure or
 * factual metadata, plus two hints that exist only to keep structural noise
 * out of default search. Nothing here is allowed to become a uloggd rating,
 * a popularity, a trend or a recommendation; those come from the main
 * database (see `docs/architecture/catalog-and-community.md`).
 *
 * Every sync (bootstrap, reconciliation, webhooks, repair) asks with these
 * lists and nothing else, so the stored documents have one shape. `fields *`
 * is never used: it would store half of IGDB because the API offers it.
 *
 * Bump `CATALOG_FIELD_POLICY_VERSION` whenever a list changes. A stored
 * document from an older policy may then be replaced by a newer one even at
 * the same `updated_at`, which is how a policy change reaches documents IGDB
 * has not touched.
 */
export const CATALOG_FIELD_POLICY_VERSION = 5;

/** Field groups for games, each with the feature that reads it. */
export const IGDB_GAME_FIELD_GROUPS = {
  /** Identity and change detection: URLs, ordering, webhooks, reconciliation. */
  identity: ["name", "slug", "checksum", "created_at", "updated_at"],
  /** The game page header and search snippets. */
  description: ["summary", "storyline"],
  /** Main game vs DLC/edition, released vs cancelled: search, series, tiers. */
  typeAndState: ["game_type", "game_status"],
  /** Release year on every card, upcoming/released filters, discovery. */
  release: ["first_release_date"],
  /**
   * Filters, the game page's facts, age gating (age_ratings). Each rating's
   * content descriptors and synopsis (policy 5) are what the board says
   * about the game, for the game page's ratings dialog; `rating_cover_url`
   * is not asked for, the badges are uloggd's own.
   */
  taxonomy: [
    "genres.id",
    "genres.name",
    "themes.id",
    "themes.name",
    "game_modes.id",
    "game_modes.name",
    "player_perspectives.id",
    "player_perspectives.name",
    "age_ratings.organization.name",
    "age_ratings.rating_category.rating",
    "age_ratings.rating_content_descriptions.description",
    "age_ratings.synopsis",
  ],
  /** Platform filters, copies in a library, platform facts on the page. */
  platforms: ["platforms.id", "platforms.name"],
  /** Credits on cards, company pages, developer/publisher filters. */
  companies: [
    "involved_companies.developer",
    "involved_companies.publisher",
    "involved_companies.company.id",
    "involved_companies.company.name",
    "involved_companies.company.slug",
  ],
  /** Series progress and the series a game page belongs to. */
  organization: [
    "franchises.id",
    "franchises.name",
    "franchises.slug",
    "collections.id",
    "collections.name",
    "collections.slug",
  ],
  /** The engine filter and fact. */
  technology: ["game_engines.id", "game_engines.name"],
  /** The languages block and its flags; localized covers. */
  localization: [
    "language_supports.language.name",
    "language_supports.language.native_name",
    "language_supports.language.locale",
    "language_supports.language_support_type.name",
    "game_localizations.cover.image_id",
  ],
  /** Image ids only; bytes stay on IGDB's CDN. */
  media: [
    "cover.image_id",
    "artworks.image_id",
    "screenshots.image_id",
    "videos.video_id",
    "videos.name",
  ],
  /**
   * Official links, and the Steam id spawnd demos are matched on.
   *
   * A website's `type` (a `website_types` id; 1 is the official site) and
   * IGDB's `trusted` flag let the Arcade tell a game's own site from a store
   * page or a fan wiki (`catalog-websites.ts`). `websites.category` is the
   * deprecated enum `type` replaced, so it is never asked for.
   */
  web: [
    "websites.url",
    "websites.type",
    "websites.trusted",
    "external_games.uid",
    "external_games.external_game_source",
  ],
  /**
   * Structure between games, as ids. Every game is local, so a related
   * game's card is read from `catalog.games` by id rather than stored again
   * inside each document that mentions it.
   */
  relations: [
    "parent_game",
    "version_parent",
    "dlcs",
    "expansions",
    "standalone_expansions",
    "remakes",
    "remasters",
    "ports",
    "bundles",
    "expanded_games",
    "similar_games",
  ],
  /** Search aliases: "GTA", localized titles. */
  search: ["alternative_names.name"],
  /**
   * The only community numbers kept, and only as hints for the relevance
   * tier (`catalog_relevance_tier`). They separate a game somebody has heard
   * of from a placeholder row; they never rank, rate or recommend anything.
   *
   * - `total_rating_count`: whether anybody ever rated it. Catches the long
   *   tail of empty rows that have a cover and a date but no audience.
   * - `hypes`: the same question for unreleased games, which have no ratings
   *   by definition; without it every announced game would look like noise.
   */
  relevanceHints: ["total_rating_count", "hypes"],
} as const;

/**
 * IGDB community fields that are deliberately not fetched: they would be an
 * outside opinion presented as ours. `relevanceHints` above is the only
 * exception, and it stays under a name that says where it came from.
 */
export const IGDB_EXCLUDED_COMMUNITY_FIELDS = [
  "rating",
  "rating_count",
  "aggregated_rating",
  "aggregated_rating_count",
  "total_rating",
  "follows",
] as const;

function fields(groups: Record<string, readonly string[]>) {
  return `fields ${Object.values(groups).flat().join(",")};`;
}

/** The one game field list every sync uses. */
export const IGDB_GAME_CATALOG_FIELDS = fields(IGDB_GAME_FIELD_GROUPS);

/**
 * Companies: the company page (description, country, founding, logo,
 * websites, parent, status) and its catalogue (`developed`/`published` ids).
 * `changed_company_id` is the successor of a renamed or merged company.
 */
export const IGDB_COMPANY_CATALOG_FIELDS =
  "fields name,slug,description,country,start_date,status.name,logo.image_id,websites.url,parent,changed_company_id,developed,published,checksum,updated_at,url;";

/** The small lookup tables behind filters, labels and series names. */
export const IGDB_ENTITY_FIELDS: Record<string, string> = {
  genres: "fields name,slug,checksum,updated_at;",
  themes: "fields name,slug,checksum,updated_at;",
  game_modes: "fields name,slug,checksum,updated_at;",
  player_perspectives: "fields name,slug,checksum,updated_at;",
  game_engines: "fields name,slug,checksum,updated_at;",
  franchises: "fields name,slug,checksum,updated_at;",
  collections: "fields name,slug,checksum,updated_at;",
  game_types: "fields type,checksum,updated_at;",
  /** Labels for `websites.type`: the Arcade checks id 1 still names the official site. */
  website_types: "fields type,checksum,updated_at;",
  platforms:
    "fields name,slug,abbreviation,generation,platform_family.name,platform_type.name,checksum,updated_at;",
};

/** Events a game or company page lists, with the games they featured. */
export const IGDB_EVENT_FIELDS =
  "fields name,slug,description,start_time,end_time,live_stream_url,event_logo.image_id,games,checksum,updated_at;";

/**
 * IGDB's completion times, in seconds. An outside measurement shown under
 * its source, never folded into anything uloggd derives from sessions.
 */
export const IGDB_TIME_TO_BEAT_FIELDS =
  "fields game_id,hastily,normally,completely,count,checksum,updated_at;";

/** Every field name a game document may carry, for tests and validation. */
export const IGDB_GAME_TOP_LEVEL_FIELDS = new Set(
  Object.values(IGDB_GAME_FIELD_GROUPS)
    .flat()
    .map((field) => field.split(".")[0]),
);
