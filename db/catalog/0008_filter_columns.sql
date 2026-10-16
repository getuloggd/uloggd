-- The facts the catalogue search filters ask about, as columns with indexes,
-- and the embed registry's memory of missed listings.
-- See docs/architecture/catalog-and-community.md, "Filter columns", and
-- docs/operations/catalog-operations.md, "Filter columns (catalog 0008)".
--
-- Additive and safe to run twice. Every new column has a constant default,
-- so adding it rewrites nothing; the previous build never names these columns
-- and keeps working against this schema during the deploy and after a
-- rollback. Forward only.
--
-- The new columns start empty: the games upsert fills them for every game it
-- writes from now on, and `npm run catalog:backfill-columns` fills the rows
-- written before, from the stored documents, without asking IGDB.
--
-- Locks. The migration runner wraps each file in one transaction, so CREATE
-- INDEX CONCURRENTLY is not available. The indexes on columns that already
-- hold data come first: they take a SHARE lock, under which pages and search
-- keep reading and only catalogue writes (the worker, a webhook) wait. The
-- ALTER TABLE then takes an ACCESS EXCLUSIVE lock, held to the commit, so the
-- indexes on the new columns, empty at that point, are built last and
-- quickly. Measured on a local copy of the catalogue (379,360 games), see
-- the operations document; run it in a quiet window.

-- ── Indexes for filters on existing columns. ─────────────────────────────
-- The engine filter reads engine_ids (it used to match names inside the
-- payload of every candidate), and the perspective filter had no index.
CREATE INDEX IF NOT EXISTS games_perspectives ON catalog.games USING gin(perspective_ids);
CREATE INDEX IF NOT EXISTS games_engines ON catalog.games USING gin(engine_ids);

-- ── The new columns. ─────────────────────────────────────────────────────
ALTER TABLE catalog.games
  -- IGDB's first Steam entry (external_game_source 1). Matches spawnd demos
  -- that carry no IGDB id, and answers "on Steam".
  ADD COLUMN IF NOT EXISTS steam_app_id bigint,
  -- Language tags as IGDB names them ("pt-BR") and the language alone ("pt"),
  -- by support type.
  ADD COLUMN IF NOT EXISTS interface_locales text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS audio_locales text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS subtitle_locales text[] NOT NULL DEFAULT '{}',
  -- Board and rating, normalised ("CLASS_IND:12", "PEGI:16"): the table is
  -- AGE_RATING_SCALES in src/features/age/age-ratings.ts.
  ADD COLUMN IF NOT EXISTS age_ratings text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN catalog.games.steam_app_id IS
  'IGDB''s first Steam app id (external_games, source 1). Derived from payload by filter-columns.ts.';
COMMENT ON COLUMN catalog.games.age_ratings IS
  'Age ratings as BOARD:RATING (CLASS_IND:12). Derived from payload by filter-columns.ts; only where IGDB says.';

CREATE INDEX IF NOT EXISTS games_steam_app_id ON catalog.games(steam_app_id) WHERE steam_app_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS games_interface_locales ON catalog.games USING gin(interface_locales);
CREATE INDEX IF NOT EXISTS games_audio_locales ON catalog.games USING gin(audio_locales);
CREATE INDEX IF NOT EXISTS games_subtitle_locales ON catalog.games USING gin(subtitle_locales);
CREATE INDEX IF NOT EXISTS games_age_ratings ON catalog.games USING gin(age_ratings);

-- ── Embeds: a row leaves the registry only after two listings miss it. ───
-- How many successful provider listings in a row did not include the row;
-- the discovery job removes it at two. A small table (about eighty rows).
ALTER TABLE catalog.game_embeds
  ADD COLUMN IF NOT EXISTS missed_listings smallint NOT NULL DEFAULT 0
    CHECK (missed_listings >= 0);
