-- What uloggd's own community does with each game. IGDB takes no part in any
-- number here: ratings, counts, popularity and trending are computed from this
-- database only, by private.rebuild_game_community_stats(), and read back as
-- public aggregates (no individual is identifiable from a count).
--
-- Every count is of distinct people, and banned accounts are left out, so one
-- account repeating an action cannot move a game: a hundred sessions logged by
-- one person count as one person who logged sessions.

CREATE TABLE IF NOT EXISTS public.game_community_stats (
  igdb_id integer PRIMARY KEY CHECK (igdb_id > 0),
  rating_average numeric(5,2),
  rating_count integer NOT NULL DEFAULT 0,
  weighted_rating integer,
  review_count integer NOT NULL DEFAULT 0,
  library_count integer NOT NULL DEFAULT 0,
  playing_count integer NOT NULL DEFAULT 0,
  played_count integer NOT NULL DEFAULT 0,
  completed_count integer NOT NULL DEFAULT 0,
  dropped_count integer NOT NULL DEFAULT 0,
  paused_count integer NOT NULL DEFAULT 0,
  backlog_count integer NOT NULL DEFAULT 0,
  wishlist_count integer NOT NULL DEFAULT 0,
  favorite_count integer NOT NULL DEFAULT 0,
  journey_count integer NOT NULL DEFAULT 0,
  session_count integer NOT NULL DEFAULT 0,
  screenshot_count integer NOT NULL DEFAULT 0,
  list_count integer NOT NULL DEFAULT 0,
  tier_list_count integer NOT NULL DEFAULT 0,
  award_nomination_count integer NOT NULL DEFAULT 0,
  award_win_count integer NOT NULL DEFAULT 0,
  active_users_1d integer NOT NULL DEFAULT 0,
  active_users_7d integer NOT NULL DEFAULT 0,
  active_users_30d integer NOT NULL DEFAULT 0,
  popularity_score integer NOT NULL DEFAULT 0,
  trending_score integer NOT NULL DEFAULT 0,
  computed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.game_community_stats ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS game_community_stats_public_read ON public.game_community_stats;
CREATE POLICY game_community_stats_public_read ON public.game_community_stats
  FOR SELECT TO uloggd_anon, uloggd_authenticated, uloggd_backend USING (true);
REVOKE ALL ON public.game_community_stats FROM PUBLIC;
GRANT SELECT ON public.game_community_stats TO uloggd_anon, uloggd_authenticated, uloggd_backend;
CREATE INDEX IF NOT EXISTS game_community_stats_popularity ON public.game_community_stats(popularity_score DESC) WHERE popularity_score > 0;
CREATE INDEX IF NOT EXISTS game_community_stats_trending ON public.game_community_stats(trending_score DESC) WHERE trending_score > 0;

/*
 * The formulas, also in docs/architecture/catalog-and-community.md.
 *
 * popularity_score = round(1000 * ln(1 + engagement))
 *   engagement = library + 2*favorites + 3*reviewers + journeyers
 *                + session_loggers + 0.5*public_lists
 *   (each term counts distinct people; ln keeps the largest games from
 *   owning the top forever)
 *
 * trending_score = round(1000 * ln(1 + 3*u1d + u7d) * growth)
 *   u1d, u7d = distinct people who did anything with the game in the last
 *   day / week (added, changed status, reviewed, logged a session, started a
 *   journey, posted a screenshot, listed it)
 *   growth = least(3, (u7d + 1) / (u_prior / 3 + 1)), u_prior = distinct
 *   people active with it 8 to 28 days ago, so a steady giant trends normally
 *   and a sudden indie trends high. Nothing older than 28 days counts.
 *
 * weighted_rating = the Bayesian mean already shown on game pages: ten
 *   phantom ratings at the catalogue-wide mean of game means.
 */
CREATE OR REPLACE FUNCTION private.rebuild_game_community_stats()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  written integer;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS community_banned(profile_id uuid PRIMARY KEY) ON COMMIT DROP;
  TRUNCATE community_banned;
  INSERT INTO community_banned
    SELECT profile_id FROM public.profile_moderation_state
    WHERE banned_until IS NULL OR banned_until > now();

  CREATE TEMP TABLE IF NOT EXISTS community_events(profile_id uuid, igdb_id integer, at timestamptz) ON COMMIT DROP;
  TRUNCATE community_events;
  INSERT INTO community_events
    SELECT profile_id, igdb_id, created_at FROM public.user_games
    UNION ALL SELECT profile_id, igdb_id, updated_at FROM public.user_games
    UNION ALL SELECT profile_id, igdb_id, created_at FROM public.reviews
    UNION ALL SELECT profile_id, igdb_id, created_at FROM public.diary_entries
    UNION ALL SELECT profile_id, igdb_id, created_at FROM public.journeys
    UNION ALL SELECT profile_id, igdb_id, created_at FROM public.screenshots WHERE deleted_at IS NULL
    UNION ALL SELECT l.profile_id, i.igdb_id, i.created_at FROM public.game_list_items i
      JOIN public.game_lists l ON l.id = i.list_id WHERE NOT l.draft
    UNION ALL SELECT l.profile_id, i.igdb_id, i.created_at FROM public.tierlist_items i
      JOIN public.game_lists l ON l.id = i.list_id WHERE NOT l.draft;
  DELETE FROM community_events e USING community_banned b WHERE e.profile_id = b.profile_id;
  DELETE FROM community_events WHERE at < now() - interval '28 days' OR igdb_id <= 0;

  WITH
  library AS (
    SELECT g.igdb_id,
      count(DISTINCT g.profile_id) AS library_count,
      count(DISTINCT g.profile_id) FILTER (WHERE g.playing OR g.status = 'PLAYING') AS playing_count,
      count(DISTINCT g.profile_id) FILTER (WHERE g.status IN ('COMPLETED','DROPPED','ON_HOLD') OR g.playing) AS played_count,
      count(DISTINCT g.profile_id) FILTER (WHERE g.status = 'COMPLETED') AS completed_count,
      count(DISTINCT g.profile_id) FILTER (WHERE g.status = 'DROPPED') AS dropped_count,
      count(DISTINCT g.profile_id) FILTER (WHERE g.status = 'ON_HOLD') AS paused_count,
      count(DISTINCT g.profile_id) FILTER (WHERE g.backlog OR g.status = 'BACKLOG') AS backlog_count,
      count(DISTINCT g.profile_id) FILTER (WHERE g.wishlist OR g.status = 'WISHLIST') AS wishlist_count,
      count(DISTINCT g.profile_id) FILTER (WHERE g.favorite) AS favorite_count,
      count(g.quick_rating) AS rating_count,
      avg(g.quick_rating) AS rating_average
    FROM public.user_games g
    WHERE NOT EXISTS (SELECT 1 FROM community_banned b WHERE b.profile_id = g.profile_id)
    GROUP BY g.igdb_id
  ),
  baseline AS (
    SELECT avg(rating_average) AS centre FROM library WHERE rating_count > 0
  ),
  reviews AS (
    SELECT r.igdb_id, count(DISTINCT r.profile_id) AS review_count
    FROM public.reviews r
    WHERE r.visibility = 'PUBLIC'
      AND NOT EXISTS (SELECT 1 FROM community_banned b WHERE b.profile_id = r.profile_id)
    GROUP BY r.igdb_id
  ),
  journeys AS (
    SELECT j.igdb_id, count(DISTINCT j.profile_id) AS journey_count
    FROM public.journeys j
    WHERE NOT EXISTS (SELECT 1 FROM community_banned b WHERE b.profile_id = j.profile_id)
    GROUP BY j.igdb_id
  ),
  sessions AS (
    SELECT d.igdb_id, count(DISTINCT d.profile_id) AS session_count
    FROM public.diary_entries d
    WHERE NOT EXISTS (SELECT 1 FROM community_banned b WHERE b.profile_id = d.profile_id)
    GROUP BY d.igdb_id
  ),
  shots AS (
    SELECT s.igdb_id, count(DISTINCT s.profile_id) AS screenshot_count
    FROM public.screenshots s
    WHERE s.deleted_at IS NULL AND s.visibility = 'PUBLIC'
      AND NOT EXISTS (SELECT 1 FROM community_banned b WHERE b.profile_id = s.profile_id)
    GROUP BY s.igdb_id
  ),
  lists AS (
    SELECT i.igdb_id,
      count(DISTINCT l.id) FILTER (WHERE l.kind = 'COLLECTION') AS list_count
    FROM public.game_list_items i JOIN public.game_lists l ON l.id = i.list_id
    WHERE NOT l.draft AND l.visibility = 'PUBLIC'
      AND NOT EXISTS (SELECT 1 FROM community_banned b WHERE b.profile_id = l.profile_id)
    GROUP BY i.igdb_id
  ),
  tiers AS (
    SELECT i.igdb_id, count(DISTINCT l.id) AS tier_list_count
    FROM public.tierlist_items i JOIN public.game_lists l ON l.id = i.list_id
    WHERE NOT l.draft AND l.visibility = 'PUBLIC'
      AND NOT EXISTS (SELECT 1 FROM community_banned b WHERE b.profile_id = l.profile_id)
    GROUP BY i.igdb_id
  ),
  award_entries AS (
    SELECT a.id, a.profile_id, (n.value)::integer AS igdb_id,
      (c.value->>'winner')::integer = (n.value)::integer AS won
    FROM public.game_awards a
    CROSS JOIN LATERAL jsonb_array_elements(a.categories) c
    CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(c.value->'nominees','[]')) n
    WHERE a.status = 'PUBLISHED' AND a.visibility = 'PUBLIC'
      AND NOT EXISTS (SELECT 1 FROM community_banned b WHERE b.profile_id = a.profile_id)
  ),
  awards AS (
    SELECT igdb_id,
      count(DISTINCT id) AS award_nomination_count,
      count(DISTINCT id) FILTER (WHERE won) AS award_win_count
    FROM award_entries GROUP BY igdb_id
  ),
  activity AS (
    SELECT igdb_id,
      count(DISTINCT profile_id) FILTER (WHERE at >= now() - interval '1 day') AS u1,
      count(DISTINCT profile_id) FILTER (WHERE at >= now() - interval '7 days') AS u7,
      count(DISTINCT profile_id) AS u28,
      count(DISTINCT profile_id) FILTER (WHERE at < now() - interval '7 days') AS prior
    FROM community_events GROUP BY igdb_id
  ),
  games AS (
    SELECT igdb_id FROM library UNION SELECT igdb_id FROM reviews
    UNION SELECT igdb_id FROM journeys UNION SELECT igdb_id FROM sessions
    UNION SELECT igdb_id FROM shots UNION SELECT igdb_id FROM lists
    UNION SELECT igdb_id FROM tiers UNION SELECT igdb_id FROM awards
    UNION SELECT igdb_id FROM activity
  ),
  computed AS (
    SELECT g.igdb_id,
      round(l.rating_average, 2) AS rating_average,
      coalesce(l.rating_count, 0)::integer AS rating_count,
      CASE WHEN coalesce(l.rating_count, 0) > 0 THEN round(
        (l.rating_count::numeric / (l.rating_count + 10)) * l.rating_average
        + (10::numeric / (l.rating_count + 10)) * coalesce((SELECT centre FROM baseline), l.rating_average)
      )::integer END AS weighted_rating,
      coalesce(r.review_count, 0)::integer AS review_count,
      coalesce(l.library_count, 0)::integer AS library_count,
      coalesce(l.playing_count, 0)::integer AS playing_count,
      coalesce(l.played_count, 0)::integer AS played_count,
      coalesce(l.completed_count, 0)::integer AS completed_count,
      coalesce(l.dropped_count, 0)::integer AS dropped_count,
      coalesce(l.paused_count, 0)::integer AS paused_count,
      coalesce(l.backlog_count, 0)::integer AS backlog_count,
      coalesce(l.wishlist_count, 0)::integer AS wishlist_count,
      coalesce(l.favorite_count, 0)::integer AS favorite_count,
      coalesce(j.journey_count, 0)::integer AS journey_count,
      coalesce(s.session_count, 0)::integer AS session_count,
      coalesce(sh.screenshot_count, 0)::integer AS screenshot_count,
      coalesce(li.list_count, 0)::integer AS list_count,
      coalesce(t.tier_list_count, 0)::integer AS tier_list_count,
      coalesce(aw.award_nomination_count, 0)::integer AS award_nomination_count,
      coalesce(aw.award_win_count, 0)::integer AS award_win_count,
      coalesce(a.u1, 0)::integer AS u1, coalesce(a.u7, 0)::integer AS u7,
      coalesce(a.u28, 0)::integer AS u28, coalesce(a.prior, 0)::integer AS prior
    FROM games g
    LEFT JOIN library l USING (igdb_id) LEFT JOIN reviews r USING (igdb_id)
    LEFT JOIN journeys j USING (igdb_id) LEFT JOIN sessions s USING (igdb_id)
    LEFT JOIN shots sh USING (igdb_id) LEFT JOIN lists li USING (igdb_id)
    LEFT JOIN tiers t USING (igdb_id) LEFT JOIN awards aw USING (igdb_id)
    LEFT JOIN activity a USING (igdb_id)
    WHERE g.igdb_id > 0
  ),
  upserted AS (
    INSERT INTO public.game_community_stats AS s (igdb_id, rating_average, rating_count, weighted_rating,
      review_count, library_count, playing_count, played_count, completed_count, dropped_count,
      paused_count, backlog_count, wishlist_count, favorite_count, journey_count, session_count,
      screenshot_count, list_count, tier_list_count, award_nomination_count, award_win_count,
      active_users_1d, active_users_7d, active_users_30d, popularity_score, trending_score, computed_at)
    SELECT igdb_id, rating_average, rating_count, weighted_rating, review_count, library_count,
      playing_count, played_count, completed_count, dropped_count, paused_count, backlog_count,
      wishlist_count, favorite_count, journey_count, session_count, screenshot_count, list_count,
      tier_list_count, award_nomination_count, award_win_count, u1, u7, u28,
      round(1000 * ln(1 + library_count + 2 * favorite_count + 3 * review_count
        + journey_count + session_count + 0.5 * list_count))::integer,
      round(1000 * ln(1 + 3 * u1 + u7)
        * least(3::numeric, (u7 + 1)::numeric / (prior / 3.0 + 1)))::integer,
      now()
    FROM computed
    ON CONFLICT (igdb_id) DO UPDATE SET rating_average = excluded.rating_average,
      rating_count = excluded.rating_count, weighted_rating = excluded.weighted_rating,
      review_count = excluded.review_count, library_count = excluded.library_count,
      playing_count = excluded.playing_count, played_count = excluded.played_count,
      completed_count = excluded.completed_count, dropped_count = excluded.dropped_count,
      paused_count = excluded.paused_count, backlog_count = excluded.backlog_count,
      wishlist_count = excluded.wishlist_count, favorite_count = excluded.favorite_count,
      journey_count = excluded.journey_count, session_count = excluded.session_count,
      screenshot_count = excluded.screenshot_count, list_count = excluded.list_count,
      tier_list_count = excluded.tier_list_count,
      award_nomination_count = excluded.award_nomination_count,
      award_win_count = excluded.award_win_count, active_users_1d = excluded.active_users_1d,
      active_users_7d = excluded.active_users_7d, active_users_30d = excluded.active_users_30d,
      popularity_score = excluded.popularity_score, trending_score = excluded.trending_score,
      computed_at = excluded.computed_at
    RETURNING s.igdb_id
  )
  SELECT count(*) INTO written FROM upserted;

  -- A game nobody touches any more keeps no stale stats.
  DELETE FROM public.game_community_stats s
  WHERE s.computed_at < now();
  RETURN written;
END
$$;
REVOKE ALL ON FUNCTION private.rebuild_game_community_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.rebuild_game_community_stats() TO uloggd_backend;
