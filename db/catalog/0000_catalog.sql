CREATE SCHEMA IF NOT EXISTS catalog;
REVOKE ALL ON SCHEMA catalog FROM PUBLIC;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;

-- A fixed dictionary makes the generated search column indexable and repeatable.
CREATE FUNCTION catalog.fold(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog,public
AS $$ SELECT lower(public.unaccent('public.unaccent',value)) $$;

CREATE TABLE catalog.games (
  id bigint PRIMARY KEY CHECK(id>0),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  aliases text[] NOT NULL DEFAULT '{}',
  summary text NOT NULL DEFAULT '',
  storyline text NOT NULL DEFAULT '',
  category integer,
  status integer,
  first_release_date bigint,
  rating real,
  rating_count integer NOT NULL DEFAULT 0,
  total_rating real,
  popularity integer NOT NULL DEFAULT 0,
  cover_image_id text,
  artworks jsonb NOT NULL DEFAULT '[]',
  genre_ids integer[] NOT NULL DEFAULT '{}',
  platform_ids integer[] NOT NULL DEFAULT '{}',
  theme_ids integer[] NOT NULL DEFAULT '{}',
  mode_ids integer[] NOT NULL DEFAULT '{}',
  perspective_ids integer[] NOT NULL DEFAULT '{}',
  company_ids integer[] NOT NULL DEFAULT '{}',
  engine_ids integer[] NOT NULL DEFAULT '{}',
  igdb_updated_at bigint NOT NULL DEFAULT 0,
  checksum text,
  payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
  detail_complete boolean NOT NULL DEFAULT false,
  search_text text NOT NULL,
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple',search_text)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  refreshed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX games_search_trgm ON catalog.games USING gin(search_text gin_trgm_ops);
CREATE INDEX games_search_fts ON catalog.games USING gin(search_vector);
CREATE INDEX games_name_prefix ON catalog.games(catalog.fold(name) text_pattern_ops);
CREATE INDEX games_genres ON catalog.games USING gin(genre_ids);
CREATE INDEX games_platforms ON catalog.games USING gin(platform_ids);
CREATE INDEX games_themes ON catalog.games USING gin(theme_ids);
CREATE INDEX games_modes ON catalog.games USING gin(mode_ids);
CREATE INDEX games_companies ON catalog.games USING gin(company_ids);
CREATE INDEX games_release ON catalog.games(first_release_date DESC,id);
CREATE INDEX games_popularity ON catalog.games(popularity DESC,id);

CREATE TABLE catalog.entities (
  kind text NOT NULL CHECK(kind IN ('genres','platforms','themes','game_modes','player_perspectives','companies','franchises','collections','game_engines','game_types')),
  id integer NOT NULL,
  name text NOT NULL,
  slug text,
  payload jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(kind,id)
);
CREATE TABLE catalog.sync_checkpoints (
  name text PRIMARY KEY,
  cursor bigint NOT NULL DEFAULT 0,
  high_water bigint NOT NULL DEFAULT 0,
  cursor_id bigint NOT NULL DEFAULT 0,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON ALL TABLES IN SCHEMA catalog FROM PUBLIC;
