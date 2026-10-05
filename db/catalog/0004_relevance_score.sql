-- A continuous, rebuildable catalogue relevance score, beside the tier.
--
-- The tier (0 noise, 1 obscure, 2 normal, 3 established) decides what is
-- visible. The score orders what is visible: with 377k games, four levels
-- left a placeholder-like mod named "Mario" level with the series it names.
--
-- Derived only from catalogue completeness, the entry's type and status, and
-- the two private IGDB attention hints on a log scale. Never shown, never an
-- uloggd popularity; uloggd's own signals are added at query time, bounded.
-- Forward only. Rows start at 0 and are filled by `catalog:relevance:rebuild`
-- in batches; nothing here rewrites the table.

ALTER TABLE catalog.games
  ADD COLUMN IF NOT EXISTS catalog_relevance_score real NOT NULL DEFAULT 0
    CHECK (catalog_relevance_score BETWEEN 0 AND 100);

COMMENT ON COLUMN catalog.games.catalog_relevance_score IS
  'Catalogue relevance 0..100 for ordering (catalog.relevance_score). Private: not popularity, not shown.';

/*
 * Completeness, up to 30: cover 8, release date 4, platforms 2 plus one per
 * extra platform up to 3, companies 3, website or store link 3, summary 3,
 * part of a franchise or collection 4.
 *
 * Attention, up to 70: 8 ln(1 + IGDB rating count) + 4 ln(1 + hypes). The
 * log keeps "noticed by five people" far from "known by thousands" without
 * letting the biggest games run away.
 *
 * Type: main games, remakes and remasters are the canonical entries (0);
 * standalone expansions, expanded games and ports -4; DLC and expansions
 * -10; bundles, mods, episodes, seasons, forks, packs and updates -18.
 * Status: cancelled or rumoured -10; offline or delisted -2.
 */
CREATE OR REPLACE FUNCTION catalog.relevance_score(
  game_type integer, status integer, has_cover boolean, has_release boolean,
  platform_count integer, company_count integer, has_link boolean,
  has_summary boolean, in_series boolean, rating_count_hint integer,
  hype_hint integer
) RETURNS real
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=pg_catalog AS $$
  SELECT greatest(0, least(100,
      (CASE WHEN has_cover THEN 8 ELSE 0 END)
    + (CASE WHEN has_release THEN 4 ELSE 0 END)
    + (CASE WHEN coalesce(platform_count,0) > 0 THEN 2 + least(platform_count - 1, 3) ELSE 0 END)
    + (CASE WHEN coalesce(company_count,0) > 0 THEN 3 ELSE 0 END)
    + (CASE WHEN has_link THEN 3 ELSE 0 END)
    + (CASE WHEN has_summary THEN 3 ELSE 0 END)
    + (CASE WHEN in_series THEN 4 ELSE 0 END)
    + least(70, 8 * ln(1 + greatest(coalesce(rating_count_hint,0),0))
              + 4 * ln(1 + greatest(coalesce(hype_hint,0),0)))
    - (CASE
        WHEN coalesce(game_type,0) IN (3,5,6,7,12,13,14) THEN 18
        WHEN coalesce(game_type,0) IN (1,2) THEN 10
        WHEN coalesce(game_type,0) IN (4,10,11) THEN 4
        ELSE 0 END)
    - (CASE
        WHEN coalesce(status,0) IN (6,7) THEN 10
        WHEN coalesce(status,0) IN (5,8) THEN 2
        ELSE 0 END)
  ))::real
$$;

/* The same score, read off a stored row. */
CREATE OR REPLACE FUNCTION catalog.game_relevance_score(g catalog.games)
RETURNS real
LANGUAGE sql STABLE PARALLEL SAFE SET search_path=pg_catalog,catalog AS $$
  SELECT catalog.relevance_score(
    g.category, g.status, g.cover_image_id IS NOT NULL,
    g.first_release_date IS NOT NULL, cardinality(g.platform_ids),
    cardinality(g.company_ids),
    jsonb_array_length(coalesce(g.payload->'external_games','[]')) > 0
      OR jsonb_array_length(coalesce(g.payload->'websites','[]')) > 0,
    length(btrim(g.summary)) > 0,
    cardinality(g.franchise_ids) + cardinality(g.collection_ids) > 0,
    g.igdb_rating_count_hint, g.igdb_hype_hint)
$$;

-- The default search and browse surface (visible, covered, normal or better),
-- best first. Lets a common word's candidates be read in score order and stop
-- early instead of sorting every match.
CREATE INDEX IF NOT EXISTS games_search_surface
  ON catalog.games (catalog_relevance_score DESC, id)
  WHERE deleted_at IS NULL AND catalog_relevance_tier >= 2 AND cover_image_id IS NOT NULL;

GRANT EXECUTE ON FUNCTION
  catalog.relevance_score(integer,integer,boolean,boolean,integer,integer,boolean,boolean,boolean,integer,integer),
  catalog.game_relevance_score(catalog.games) TO uloggd_catalog;
