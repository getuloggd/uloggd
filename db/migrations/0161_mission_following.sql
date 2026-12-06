-- Missões, phase 4: the ranking among the people somebody follows, and the
-- mission streak on the public profile. The design is
-- docs/architecture/missions.md, which this file extends; the owner approved
-- the plan on 2026-12-06.
--
--  1. profiles.mission_streak_visible, on by default like the Steam, Xbox
--     and Twitch presence switches, moved by its owner alone through
--     public.set_mission_streak_visible. Off, the streak is on no profile
--     and in nobody's ranking (the owner's own /missions still has it).
--  2. public.profile_mission_streak(target): the current and best mission
--     streak, counted by private.mission_streak (0158), under the rules a
--     badge is read with (public.profile_visible, blocks either way,
--     suspension through public.author_hidden_from_viewer) and the switch.
--     A row or nothing; nothing from mission_days leaves but the two numbers.
--  3. public.mission_following_ranking(): the caller and the people they
--     follow, ordered by current mission streak, then by daily missions done
--     this week (São Paulo, Monday to Sunday), then by username. At most 20
--     rows, and the caller's own row besides when it falls below them. The
--     people they follow appear under the same rules as on the profile, and
--     never while suspended, even to staff; somebody with no streak and
--     nothing done this week is left out (the caller never is). A deleted
--     account has no profile and no follow, so it is gone already.
--
-- Nothing here is stored: both reads count mission_days on each call, as
-- the streak always has been.
--
-- The build running before this one never reads the new column or calls
-- the new functions; a profile it answers simply has no mission_streak.
--
-- Locks: ADD COLUMN with a constant default (catalogue only) on profiles.
--
-- Safe to run twice: IF NOT EXISTS and CREATE OR REPLACE.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. The switch.
-- ---------------------------------------------------------------------------

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS mission_streak_visible boolean NOT NULL DEFAULT true;

-- Readable like the other presence switches: the owner's settings read it,
-- and it says nothing a visitor could not tell from the profile itself.
GRANT SELECT (mission_streak_visible) ON public.profiles TO uloggd_anon, uloggd_authenticated;

CREATE OR REPLACE FUNCTION public.set_mission_streak_visible(visible boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.profiles set mission_streak_visible = coalesce(visible, true)
   where id = private.current_profile_id();
end;
$function$;
REVOKE ALL ON FUNCTION public.set_mission_streak_visible(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_mission_streak_visible(boolean) TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 2. The streak on a profile.
-- ---------------------------------------------------------------------------

-- Whether the reader may see somebody's mission streak: the switch on, and
-- the profile readable as a badge on it is (the mission streak badges say
-- as much already). Switched off, not even the owner sees it on the
-- profile, so the page shows them what everybody else sees.
CREATE OR REPLACE FUNCTION private.mission_streak_shown(target uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT EXISTS (
           SELECT 1 FROM public.profiles p
            WHERE p.id = target
              AND p.username IS NOT NULL
              AND p.mission_streak_visible
         )
     AND public.profile_visible(target)
     AND NOT public.author_hidden_from_viewer(target)
$$;
REVOKE ALL ON FUNCTION private.mission_streak_shown(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.profile_mission_streak(target uuid)
RETURNS TABLE(streak integer, best integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF target IS NULL OR NOT private.mission_streak_shown(target) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT s.streak, s.best
      FROM private.mission_streak(target, private.mission_day(now())) s;
END
$$;
REVOKE ALL ON FUNCTION public.profile_mission_streak(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.profile_mission_streak(uuid) TO uloggd_anon, uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 3. The ranking among the people somebody follows.
-- ---------------------------------------------------------------------------

-- A streak still alive has a day done no more than three days ago (two
-- protections cover two missed days, and today is still open), and a week
-- counted has a day done since Monday; anybody else has nothing to rank,
-- so only people with a day done since the earlier of the two are counted.
-- That keeps the cost to the people active lately, not to everybody followed.
CREATE OR REPLACE FUNCTION public.mission_following_ranking()
RETURNS TABLE(
  place integer,
  profile_id uuid,
  username text,
  display_name text,
  avatar_url text,
  streak integer,
  week_done integer,
  viewer boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
#variable_conflict use_column
DECLARE
  me uuid := private.current_profile_id();
  today date := private.mission_day(now());
  monday date;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  monday := date_trunc('week', today::timestamp)::date;
  RETURN QUERY
  WITH people AS (
    SELECT me AS id
    UNION
    SELECT f.following_id FROM public.follows f WHERE f.follower_id = me
  ),
  shown AS (
    SELECT p.id, p.username::text AS username, p.display_name::text AS display_name,
           p.avatar_url
      FROM people
      JOIN public.profiles p ON p.id = people.id
     WHERE p.id = me
        OR (
          EXISTS (
            SELECT 1 FROM public.mission_days md
             WHERE md.profile_id = p.id
               AND md.day BETWEEN least(monday, today - 3) AND today
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.profile_moderation_state state
             WHERE state.profile_id = p.id
               AND (state.banned_until IS NULL OR state.banned_until > now())
          )
          AND private.mission_streak_shown(p.id)
        )
  ),
  scored AS (
    SELECT s.id, s.username, s.display_name, s.avatar_url, ms.streak,
           coalesce((
             SELECT sum(md.done)::integer FROM public.mission_days md
              WHERE md.profile_id = s.id AND md.day BETWEEN monday AND today
           ), 0) AS week_done
      FROM shown s
      CROSS JOIN LATERAL private.mission_streak(s.id, today) ms
  ),
  ranked AS (
    SELECT (row_number() OVER (
             ORDER BY sc.streak DESC, sc.week_done DESC, sc.username NULLS LAST, sc.id
           ))::integer AS place,
           sc.*
      FROM scored sc
     WHERE sc.id = me OR sc.streak > 0 OR sc.week_done > 0
  )
  SELECT r.place, r.id, r.username, r.display_name, r.avatar_url, r.streak,
         r.week_done, r.id = me
    FROM ranked r
   WHERE r.place <= 20 OR r.id = me
   ORDER BY r.place;
END
$$;
REVOKE ALL ON FUNCTION public.mission_following_ranking() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mission_following_ranking() TO uloggd_authenticated;
