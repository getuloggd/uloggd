-- The whole IGDB catalogue, kept locally, with uloggd's own view beside it.
-- Forward-only and additive: every new column has a constant default (no
-- table rewrite), no existing column is dropped, so the previous application
-- keeps working against this schema during the deploy and after a rollback.

-- ── Games: hot columns the new readers query, and the relevance tier. ─────
ALTER TABLE catalog.games
  ADD COLUMN IF NOT EXISTS collection_ids integer[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS franchise_ids integer[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS parent_game_id bigint,
  ADD COLUMN IF NOT EXISTS version_parent_id bigint,
  ADD COLUMN IF NOT EXISTS aliases_folded text[] NOT NULL DEFAULT '{}',
  -- External hints, named for where they came from. Read only by
  -- catalog.relevance_tier; never shown, never sorted on.
  ADD COLUMN IF NOT EXISTS igdb_rating_count_hint integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS igdb_hype_hint integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS catalog_relevance_tier smallint NOT NULL DEFAULT 1
    CHECK (catalog_relevance_tier BETWEEN 0 AND 3),
  ADD COLUMN IF NOT EXISTS field_policy_version smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

COMMENT ON COLUMN catalog.games.rating IS 'Deprecated: IGDB rating, no longer written or read. Kept for rollback compatibility.';
COMMENT ON COLUMN catalog.games.total_rating IS 'Deprecated: IGDB rating, no longer written or read. Kept for rollback compatibility.';
COMMENT ON COLUMN catalog.games.popularity IS 'Deprecated: IGDB rating count under a misleading name, no longer written or read.';
COMMENT ON COLUMN catalog.games.rating_count IS 'Deprecated: see igdb_rating_count_hint.';
COMMENT ON COLUMN catalog.games.category IS 'IGDB game_type id (0 main game, 1 DLC, ...).';
COMMENT ON COLUMN catalog.games.catalog_relevance_tier IS '0 noise, 1 obscure, 2 normal, 3 established. Catalogue quality only; see catalog.relevance_tier.';

/*
 * How much of a real, findable game a row is. Deterministic and documented
 * in docs/architecture/catalog-and-community.md; no community opinion beyond
 * the two IGDB hints, and those only ask "has anybody noticed this row".
 *
 * Points: cover 2, release date 1, a platform 1, a company 1, an external id
 * or website 1, a summary 1, some IGDB attention (any rating or hype) 1, real
 * IGDB attention (5+ ratings or 3+ hypes) 1 more.
 * Penalties: a technical game type (mod, fork, update, pack, season,
 * episode, bundle) -2; rumored or cancelled -1.
 * Noise: an unusable name, or nothing at all to show (no cover, date,
 * platform and company), or 1 point or fewer.
 * Established: 7 points or more and real IGDB attention. A complete new
 * indie with no ratings is therefore "normal", never noise.
 */
CREATE OR REPLACE FUNCTION catalog.relevance_tier(
  name text, game_type integer, status integer, has_cover boolean,
  has_release boolean, platform_count integer, company_count integer,
  has_link boolean, has_summary boolean, rating_count_hint integer,
  hype_hint integer
) RETURNS smallint
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=pg_catalog AS $$
  WITH points AS (
    SELECT
      (CASE WHEN has_cover THEN 2 ELSE 0 END)
      + (CASE WHEN has_release THEN 1 ELSE 0 END)
      + (CASE WHEN coalesce(platform_count,0) > 0 THEN 1 ELSE 0 END)
      + (CASE WHEN coalesce(company_count,0) > 0 THEN 1 ELSE 0 END)
      + (CASE WHEN has_link THEN 1 ELSE 0 END)
      + (CASE WHEN has_summary THEN 1 ELSE 0 END)
      + (CASE WHEN coalesce(rating_count_hint,0) > 0 OR coalesce(hype_hint,0) > 0 THEN 1 ELSE 0 END)
      + (CASE WHEN coalesce(rating_count_hint,0) >= 5 OR coalesce(hype_hint,0) >= 3 THEN 1 ELSE 0 END)
      - (CASE WHEN coalesce(game_type,0) IN (3,5,6,7,12,13,14) THEN 2 ELSE 0 END)
      - (CASE WHEN coalesce(status,0) IN (6,7) THEN 1 ELSE 0 END) AS score,
      coalesce(rating_count_hint,0) >= 5 OR coalesce(hype_hint,0) >= 3 AS noticed
  )
  SELECT CASE
    WHEN name IS NULL OR length(btrim(name)) < 2
      OR btrim(name) ~* '^(test|untitled|placeholder|tbd|tba|n/?a|unknown|game)$'
      THEN 0
    WHEN NOT has_cover AND NOT has_release AND coalesce(platform_count,0) = 0
      AND coalesce(company_count,0) = 0 THEN 0
    WHEN score <= 1 THEN 0
    -- A bundle, mod, episode, season, fork, pack or update nobody noticed
    -- stays below the games it is made of, however well it is described.
    WHEN coalesce(game_type,0) IN (3,5,6,7,12,13,14) AND NOT noticed THEN 1
    WHEN score >= 7 AND noticed THEN 3
    WHEN score >= 5 THEN 2
    ELSE 1
  END::smallint
  FROM points
$$;

/* The same tier, read off a stored row. One place derives it. */
CREATE OR REPLACE FUNCTION catalog.game_relevance_tier(g catalog.games)
RETURNS smallint
LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,catalog AS $$
  SELECT catalog.relevance_tier(
    g.name, g.category, g.status, g.cover_image_id IS NOT NULL,
    g.first_release_date IS NOT NULL, cardinality(g.platform_ids),
    cardinality(g.company_ids),
    jsonb_array_length(coalesce(g.payload->'external_games','[]')) > 0
      OR jsonb_array_length(coalesce(g.payload->'websites','[]')) > 0,
    length(btrim(g.summary)) > 0,
    g.igdb_rating_count_hint, g.igdb_hype_hint)
$$;

-- The popularity index sorted an IGDB number nothing reads any more.
DROP INDEX IF EXISTS catalog.games_popularity;
-- Series membership and the series a game belongs to.
CREATE INDEX IF NOT EXISTS games_collections ON catalog.games USING gin(collection_ids);
CREATE INDEX IF NOT EXISTS games_franchises ON catalog.games USING gin(franchise_ids);
-- Editions of a game (its versions) on the game page and in series progress.
CREATE INDEX IF NOT EXISTS games_version_parent ON catalog.games(version_parent_id) WHERE version_parent_id IS NOT NULL;
-- Exact alias matches ("gta san andreas") rank as high as exact names.
CREATE INDEX IF NOT EXISTS games_aliases ON catalog.games USING gin(aliases_folded);

-- ── Companies: every one, with what the company page shows. ──────────────
CREATE TABLE IF NOT EXISTS catalog.companies (
  id bigint PRIMARY KEY CHECK (id > 0),
  name text NOT NULL,
  slug text NOT NULL,
  description text NOT NULL DEFAULT '',
  country integer,
  start_date bigint,
  status text,
  parent_id bigint,
  changed_company_id bigint,
  logo_image_id text,
  websites text[] NOT NULL DEFAULT '{}',
  developed integer[] NOT NULL DEFAULT '{}',
  published integer[] NOT NULL DEFAULT '{}',
  igdb_url text,
  igdb_updated_at bigint NOT NULL DEFAULT 0,
  checksum text,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  field_policy_version smallint NOT NULL DEFAULT 0,
  search_text text NOT NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  refreshed_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS companies_slug ON catalog.companies(slug);
CREATE INDEX IF NOT EXISTS companies_search_trgm ON catalog.companies USING gin(search_text gin_trgm_ops);

-- ── Auxiliary objects with their own metadata (events). ──────────────────
CREATE TABLE IF NOT EXISTS catalog.objects (
  kind text NOT NULL CHECK (kind IN ('events')),
  id bigint NOT NULL CHECK (id > 0),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  game_ids integer[] NOT NULL DEFAULT '{}',
  igdb_updated_at bigint NOT NULL DEFAULT 0,
  checksum text,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  refreshed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, id)
);
CREATE INDEX IF NOT EXISTS objects_games ON catalog.objects USING gin(game_ids);

-- ── Completion times from an external, named source. Never mixed with the
--    durations uloggd may derive from its own sessions. ────────────────────
CREATE TABLE IF NOT EXISTS catalog.external_game_durations (
  game_id bigint NOT NULL CHECK (game_id > 0),
  source text NOT NULL CHECK (source IN ('igdb')),
  source_id bigint NOT NULL,
  hastily_seconds integer,
  normally_seconds integer,
  completely_seconds integer,
  submission_count integer NOT NULL DEFAULT 0,
  source_updated_at bigint NOT NULL DEFAULT 0,
  checksum text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, source)
);

-- ── IGDB webhooks: a durable inbox, processed out of the request. ────────
CREATE TABLE IF NOT EXISTS catalog.webhook_inbox (
  id bigserial PRIMARY KEY,
  endpoint text NOT NULL CHECK (endpoint IN ('games','companies')),
  operation text NOT NULL CHECK (operation IN ('create','update','delete','repair')),
  entity_id bigint NOT NULL CHECK (entity_id > 0),
  payload jsonb NOT NULL DEFAULT '{}' CHECK (octet_length(payload::text) <= 65536),
  fingerprint text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  available_at timestamptz NOT NULL DEFAULT now(),
  processing_started_at timestamptz,
  processed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS webhook_inbox_fingerprint ON catalog.webhook_inbox(fingerprint);
CREATE INDEX IF NOT EXISTS webhook_inbox_pending ON catalog.webhook_inbox(available_at, id) WHERE processed_at IS NULL;

-- ── uloggd's own signals, projected from the main database for ranking.
--    The main database is canonical; this is a read copy, rebuilt by
--    `community:stats:rebuild`. No IGDB number is ever written here. ──────
CREATE TABLE IF NOT EXISTS catalog.community_signals (
  game_id bigint PRIMARY KEY CHECK (game_id > 0),
  rating_count integer NOT NULL DEFAULT 0,
  weighted_rating integer,
  review_count integer NOT NULL DEFAULT 0,
  library_count integer NOT NULL DEFAULT 0,
  wishlist_count integer NOT NULL DEFAULT 0,
  popularity_score integer NOT NULL DEFAULT 0,
  trending_score integer NOT NULL DEFAULT 0,
  computed_at timestamptz NOT NULL DEFAULT now()
);

-- ── Playable embeds (spawnd demos), synced out of the request. ───────────
CREATE TABLE IF NOT EXISTS catalog.game_embeds (
  id bigserial PRIMARY KEY,
  game_id bigint,
  steam_app_id bigint,
  provider text NOT NULL CHECK (provider IN ('spawnd')),
  external_id text NOT NULL CHECK (length(external_id) BETWEEN 1 AND 64),
  embed_url text NOT NULL CHECK (embed_url LIKE 'https://%'),
  page_url text,
  thumbnail_url text,
  playable boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'unknown'
    CHECK (status IN ('active','coming_soon','temporarily_unavailable','removed','unknown')),
  metadata jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metadata) = 'object'),
  last_checked_at timestamptz,
  last_success_at timestamptz,
  failure_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, external_id)
);
CREATE INDEX IF NOT EXISTS game_embeds_game ON catalog.game_embeds(game_id) WHERE game_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS game_embeds_steam ON catalog.game_embeds(steam_app_id) WHERE steam_app_id IS NOT NULL;

-- ── Checkpoints say what they are doing, not only where they are. ────────
ALTER TABLE catalog.sync_checkpoints
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'idle',
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS records_processed bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS detail jsonb NOT NULL DEFAULT '{}';

-- ── Runtime role. ────────────────────────────────────────────────────────
GRANT SELECT, INSERT, UPDATE, DELETE ON
  catalog.companies, catalog.objects, catalog.external_game_durations,
  catalog.webhook_inbox, catalog.community_signals, catalog.game_embeds
  TO uloggd_catalog;
GRANT USAGE, SELECT ON SEQUENCE catalog.webhook_inbox_id_seq, catalog.game_embeds_id_seq TO uloggd_catalog;
GRANT EXECUTE ON FUNCTION catalog.relevance_tier(text,integer,integer,boolean,boolean,integer,integer,boolean,boolean,integer,integer),
  catalog.game_relevance_tier(catalog.games) TO uloggd_catalog;
