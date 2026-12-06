-- How long a game takes to finish, by uloggd's own players: the owner
-- (2026-12-06) approved "Tempo para zerar da comunidade" beside IGDB's times
-- on the game page. The median of the playtime people recorded on games they
-- marked COMPLETED, per game, kept in public.game_completion_times and
-- rebuilt with the community stats (every 15 minutes, by the catalogue
-- worker's lease, src/features/catalog/sync/community-signals.ts).
--
-- Privacy: a library counts only when its owner shows it to everyone
-- (library_visibility PUBLIC on an account that is not private), banned
-- accounts are left out, and a game gets a row only from five people on, so
-- nobody's own time can be read back from a median. The table holds the
-- median and the count, never a person.
--
-- The build running before this one never reads the table or the function,
-- so it keeps working.
--
-- Locks: a new table and a new function; nothing existing is altered.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, policies dropped
-- before they are created, grants restated.
--
-- Forward only.

CREATE TABLE IF NOT EXISTS public.game_completion_times (
  igdb_id integer PRIMARY KEY CHECK (igdb_id > 0),
  players integer NOT NULL CHECK (players >= 5),
  median_minutes integer NOT NULL CHECK (median_minutes > 0),
  computed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.game_completion_times ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS game_completion_times_public_read ON public.game_completion_times;
CREATE POLICY game_completion_times_public_read ON public.game_completion_times
  FOR SELECT TO uloggd_anon, uloggd_authenticated, uloggd_backend USING (true);
REVOKE ALL ON public.game_completion_times FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON public.game_completion_times TO uloggd_anon, uloggd_authenticated, uloggd_backend;

CREATE OR REPLACE FUNCTION private.rebuild_game_completion_times()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  kept integer[];
BEGIN
  WITH finished AS (
    SELECT g.igdb_id, g.playtime_minutes
    FROM public.user_games g
    JOIN public.profiles p ON p.id = g.profile_id
    WHERE g.status = 'COMPLETED'
      AND g.playtime_minutes > 0
      AND g.igdb_id > 0
      AND p.library_visibility = 'PUBLIC'
      AND NOT p.is_private
      AND NOT EXISTS (
        SELECT 1 FROM public.profile_moderation_state m
        WHERE m.profile_id = g.profile_id
          AND (m.banned_until IS NULL OR m.banned_until > now())
      )
  ),
  medians AS (
    -- user_games is unique per (profile, game), so a row is a person.
    SELECT igdb_id,
      count(*)::integer AS players,
      greatest(1, round(percentile_cont(0.5) WITHIN GROUP (ORDER BY playtime_minutes)))::integer AS median_minutes
    FROM finished
    GROUP BY igdb_id
    HAVING count(*) >= 5
  ),
  upserted AS (
    INSERT INTO public.game_completion_times AS t (igdb_id, players, median_minutes, computed_at)
    SELECT igdb_id, players, median_minutes, now() FROM medians
    ON CONFLICT (igdb_id) DO UPDATE SET
      players = excluded.players,
      median_minutes = excluded.median_minutes,
      computed_at = excluded.computed_at
    RETURNING t.igdb_id
  )
  SELECT coalesce(array_agg(igdb_id), '{}') INTO kept FROM upserted;

  -- A game that fell under five people, or whose players hid their
  -- libraries, keeps no stale median.
  DELETE FROM public.game_completion_times t WHERE NOT (t.igdb_id = ANY(kept));
  RETURN cardinality(kept);
END
$$;
REVOKE ALL ON FUNCTION private.rebuild_game_completion_times() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.rebuild_game_completion_times() TO uloggd_backend;
