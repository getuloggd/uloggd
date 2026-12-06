-- Missões, phase 3: the notices, the worker's hourly turn and challenges by
-- genre. The design is docs/architecture/missions.md, which this file
-- extends; the owner approved the plan on 2026-12-06.
--
--  1. Two notices from nobody, both under the new
--     notification_preferences.missions_enabled switch:
--     - mission_streak_risk: late in the São Paulo day (20:00 to 22:00), for
--       somebody whose mission streak is 3 days or more, has no mission done
--       today and no protection left, so that midnight would break it. Once
--       per person and day.
--     - mission_reward: a completed challenge or a streak mark with draws
--       not paid yet, once per reward, only for accounts the mineral rules
--       already trust (a reward that has to wait is told when it no longer
--       does).
--     private.mission_notices is the ledger that keeps each to once even
--     when the person deleted the notice before the worker came round.
--  2. The worker (scripts/catalog/sync-catalog.mts, runMissions, once an
--     hour under the catalogue jobs' Redis lease) calls the two notice
--     functions and classifies games for the genre challenges. Every
--     function is granted to uloggd_backend alone and is safe to repeat:
--     a turn run twice, by another replica after a lease expired, writes
--     nothing more.
--  3. GENRE challenges: "finish a game of this genre". The genre is in the
--     catalogue database, which this one cannot read, so the worker copies
--     the genres of the games finished during a GENRE challenge into
--     private.mission_game_genres; progress counts the finished games whose
--     copied genres hold the challenge's (params.genre_id). Progress lags the
--     finish by up to an hour. The first one is April 2027's month.
--
-- notifications_kind_check keeps every kind before it, list_invitation and
-- list_invitation_accepted (0155) and list_collaborator_left (0159)
-- included, and the preference function keeps each one's answer.
--
-- The build running before this one never writes the new kinds and reads
-- the new column nowhere; a notice reaching it during a rollout reads as a
-- generic update in its inbox. A GENRE challenge reaches its page as a kind
-- it does not know, which it leaves out.
--
-- Locks: ADD COLUMN with a default (catalogue only) on
-- notification_preferences; the notification CHECKs are replaced NOT VALID,
-- as 0152 and 0155 left them; the challenges' kind check is replaced on a
-- table of a few dozen rows.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, DROP ... IF EXISTS
-- before each constraint, the calendar row inserted ON CONFLICT.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. Challenges by genre.
-- ---------------------------------------------------------------------------

ALTER TABLE public.mission_challenges DROP CONSTRAINT IF EXISTS mission_challenges_kind_known;
ALTER TABLE public.mission_challenges ADD CONSTRAINT mission_challenges_kind_known
  CHECK (kind IN ('COMPLETE_GAMES', 'COMPLETE_DAYS', 'SESSIONS', 'REVIEWS', 'CURATED', 'GENRE'));

-- A genre challenge names the catalogue's genre: its IGDB id, which counts,
-- and its catalogue name, which the interface translates.
ALTER TABLE public.mission_challenges DROP CONSTRAINT IF EXISTS mission_challenges_genre_params;
ALTER TABLE public.mission_challenges ADD CONSTRAINT mission_challenges_genre_params
  CHECK (
    kind <> 'GENRE'
    OR CASE
      WHEN jsonb_typeof(params -> 'genre_id') = 'number'
       AND jsonb_typeof(params -> 'genre') = 'string'
        THEN (params ->> 'genre_id')::numeric > 0
         AND char_length(params ->> 'genre') BETWEEN 1 AND 80
      ELSE false
    END
  );

-- The genres of a finished game, copied from the catalogue by the worker.
-- A game is copied once: genres hardly change, and a challenge counts what
-- the game was when it was finished.
CREATE TABLE IF NOT EXISTS private.mission_game_genres (
  igdb_id integer NOT NULL,
  genre_ids integer[] NOT NULL DEFAULT '{}',
  copied_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT mission_game_genres_pkey PRIMARY KEY (igdb_id),
  CONSTRAINT mission_game_genres_igdb_id_positive CHECK (igdb_id > 0)
);
REVOKE ALL ON TABLE private.mission_game_genres FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- 0158's, with GENRE: the games finished in the period whose copied genres
-- hold the challenge's. A game the worker has not copied yet does not count
-- yet.
CREATE OR REPLACE FUNCTION private.mission_challenge_progress(person uuid, challenge_slug text)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  ch public.mission_challenges;
  opens timestamp with time zone;
  closes timestamp with time zone;
  reached bigint := 0;
BEGIN
  SELECT * INTO ch FROM public.mission_challenges c WHERE c.slug = challenge_slug;
  IF NOT FOUND OR person IS NULL THEN
    RETURN 0;
  END IF;
  opens := ch.starts_on::timestamp AT TIME ZONE 'America/Sao_Paulo';
  closes := (ch.ends_on + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo';
  IF ch.kind = 'COMPLETE_GAMES' THEN
    SELECT count(*) INTO reached FROM public.user_games g
     WHERE g.profile_id = person AND g.completed_at BETWEEN ch.starts_on AND ch.ends_on;
  ELSIF ch.kind = 'COMPLETE_DAYS' THEN
    SELECT count(*) INTO reached FROM public.mission_days d
     WHERE d.profile_id = person AND d.complete AND d.day BETWEEN ch.starts_on AND ch.ends_on;
  ELSIF ch.kind = 'SESSIONS' THEN
    SELECT count(DISTINCT p.day) INTO reached FROM public.mission_progress p
      JOIN public.missions m ON m.slug = p.slug AND m.family = 'log_session'
     WHERE p.profile_id = person AND p.day BETWEEN ch.starts_on AND ch.ends_on;
  ELSIF ch.kind = 'REVIEWS' THEN
    SELECT count(DISTINCT r.igdb_id) INTO reached FROM public.reviews r
     WHERE r.profile_id = person AND r.created_at >= opens AND r.created_at < closes
       AND char_length(trim(coalesce(r.content, ''))) >= private.mission_review_min_chars();
  ELSIF ch.kind = 'CURATED' THEN
    SELECT count(DISTINCT p.target) INTO reached FROM public.mission_progress p
      JOIN public.missions m ON m.slug = p.slug AND m.family = 'log_session'
      JOIN public.mission_challenge_games cg ON cg.challenge = ch.slug AND cg.igdb_id::text = p.target
     WHERE p.profile_id = person AND p.day BETWEEN ch.starts_on AND ch.ends_on;
  ELSIF ch.kind = 'GENRE' THEN
    SELECT count(*) INTO reached FROM public.user_games g
      JOIN private.mission_game_genres gg ON gg.igdb_id = g.igdb_id
     WHERE g.profile_id = person AND g.completed_at BETWEEN ch.starts_on AND ch.ends_on
       AND (ch.params ->> 'genre_id')::integer = ANY (gg.genre_ids);
  END IF;
  RETURN reached::integer;
END
$$;
REVOKE ALL ON FUNCTION private.mission_challenge_progress(uuid, text) FROM PUBLIC;

-- The games the worker should copy genres for: finished during a GENRE
-- challenge running now or ended in the last two days (a finish on its
-- last evening is still classified), and not copied yet.
CREATE OR REPLACE FUNCTION private.mission_genre_games_due()
RETURNS TABLE(igdb_id integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT DISTINCT g.igdb_id
    FROM public.mission_challenges ch
    JOIN public.user_games g
      ON g.completed_at BETWEEN ch.starts_on AND ch.ends_on
   WHERE ch.kind = 'GENRE'
     AND ch.starts_on <= private.mission_day(now())
     AND ch.ends_on >= private.mission_day(now()) - 2
     AND g.igdb_id > 0
     AND NOT EXISTS (
       SELECT 1 FROM private.mission_game_genres gg WHERE gg.igdb_id = g.igdb_id
     )
   ORDER BY 1
   LIMIT 5000
$$;
REVOKE ALL ON FUNCTION private.mission_genre_games_due() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.mission_genre_games_due() TO uloggd_backend;

-- Copies what the catalogue said about each game: a JSON array of
-- {"igdb_id": integer, "genre_ids": [integer]}. A game the catalogue does
-- not have is simply not sent, and is asked about again next turn. Returns
-- how many games it copied.
CREATE OR REPLACE FUNCTION private.record_mission_game_genres(games jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  written integer;
BEGIN
  IF games IS NULL OR jsonb_typeof(games) <> 'array' THEN
    RAISE EXCEPTION 'games must be a JSON array' USING ERRCODE = '22023';
  END IF;
  INSERT INTO private.mission_game_genres (igdb_id, genre_ids)
  SELECT DISTINCT ON (g.igdb_id) g.igdb_id,
         coalesce(ARRAY(
           SELECT DISTINCT x::integer
             FROM jsonb_array_elements_text(
                    CASE WHEN jsonb_typeof(g.genre_ids) = 'array' THEN g.genre_ids ELSE '[]'::jsonb END
                  ) AS x
            WHERE x ~ '^[0-9]{1,9}$'
         ), '{}')
    FROM jsonb_to_recordset(games) AS g(igdb_id integer, genre_ids jsonb)
   WHERE g.igdb_id > 0
  ON CONFLICT (igdb_id) DO NOTHING;
  GET DIAGNOSTICS written = ROW_COUNT;
  RETURN written;
END
$$;
REVOKE ALL ON FUNCTION private.record_mission_game_genres(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.record_mission_game_genres(jsonb) TO uloggd_backend;

-- The first genre challenge, the month after the calendar 0158 seeded:
-- finish a role-playing game (IGDB genre 12) in April 2027.
INSERT INTO public.mission_challenges (slug, period, starts_on, ends_on, kind, goal, reward_draws, params) VALUES
  ('month-2027-04', 'MONTH', '2027-04-01', '2027-04-30', 'GENRE', 1, 2,
   '{"genre_id": 12, "genre": "Role-playing (RPG)"}'::jsonb)
ON CONFLICT (slug) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Notifications.
-- ---------------------------------------------------------------------------

-- A notice from nobody is moderation's, a release, or Missões'.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_system_actor_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_system_actor_check
  CHECK (
    actor_id IS NOT NULL
    OR starts_with(kind, 'moderation_')
    OR kind = 'wishlist_release'
    OR kind = 'mission_streak_risk'
    OR kind = 'mission_reward'
  ) NOT VALID;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind = ANY (ARRAY['follow'::text, 'review_like'::text, 'list_like'::text, 'journal_like'::text, 'profile_comment'::text, 'profile_comment_like'::text, 'post_comment'::text, 'post_comment_like'::text, 'screenshot_like'::text, 'screenshot_comment'::text, 'screenshot_comment_like'::text, 'mineral_transfer'::text, 'moderation_comment_removed'::text, 'moderation_screenshot_removed'::text, 'moderation_review_removed'::text, 'moderation_entry_removed'::text, 'moderation_list_removed'::text, 'moderation_warning'::text, 'moderation_suspended'::text, 'moderation_reinstated'::text, 'award_like'::text, 'list_collaborator'::text, 'wishlist_release'::text, 'list_invitation'::text, 'list_invitation_accepted'::text, 'list_collaborator_left'::text, 'mission_streak_risk'::text, 'mission_reward'::text])) NOT VALID;

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS missions_enabled boolean NOT NULL DEFAULT true;

-- 0159's, with the two Missões notices under their own switch.
CREATE OR REPLACE FUNCTION public.notification_preference_enabled(owner_id uuid, preference_kind text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case preference_kind
    when 'follow' then coalesce(p.follows_enabled, true)
    when 'review_like' then coalesce(p.review_likes_enabled, true)
    when 'list_like' then coalesce(p.list_likes_enabled, true)
    when 'award_like' then coalesce(p.list_likes_enabled, true)
    when 'list_collaborator' then true
    when 'list_invitation' then true
    when 'list_invitation_accepted' then true
    when 'list_collaborator_left' then true
    when 'journal_like' then coalesce(p.journal_likes_enabled, true)
    when 'profile_comment' then coalesce(p.comments_enabled, true)
    when 'profile_comment_like' then coalesce(p.comments_enabled, true)
    when 'post_comment' then coalesce(p.comments_enabled, true)
    when 'post_comment_like' then coalesce(p.comments_enabled, true)
    when 'screenshot_like' then coalesce(p.screenshots_enabled, true)
    when 'screenshot_comment' then coalesce(p.screenshots_enabled, true)
    when 'screenshot_comment_like' then coalesce(p.screenshots_enabled, true)
    when 'mineral_transfer' then true
    when 'moderation_comment_removed' then true
    when 'moderation_screenshot_removed' then true
    when 'moderation_review_removed' then true
    when 'moderation_entry_removed' then true
    when 'moderation_list_removed' then true
    when 'moderation_warning' then true
    when 'moderation_suspended' then true
    when 'moderation_reinstated' then true
    when 'wishlist_release' then coalesce(p.releases_enabled, true)
    when 'mission_streak_risk' then coalesce(p.missions_enabled, true)
    when 'mission_reward' then coalesce(p.missions_enabled, true)
    else false end
  from (select 1) seed
  left join public.notification_preferences p on p.profile_id = owner_id
$function$;

-- Each Missões notice once: 'risk:<São Paulo day>' or
-- 'reward:<reward_key>'.
CREATE TABLE IF NOT EXISTS private.mission_notices (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  notice_key text NOT NULL,
  noticed_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT mission_notices_pkey PRIMARY KEY (profile_id, notice_key),
  CONSTRAINT mission_notices_key_format CHECK (notice_key ~ '^(risk:[0-9]{4}-[0-9]{2}-[0-9]{2}|reward:(challenge:[a-z0-9-]{1,60}|streak:[0-9]{1,4}))$')
);
REVOKE ALL ON TABLE private.mission_notices FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- Why a person's rewards have to wait, as 0158's mission_reward_wait says
-- it for the caller, for anybody: the worker asks it before telling
-- somebody to claim.
CREATE OR REPLACE FUNCTION private.mission_reward_wait_for(target uuid)
RETURNS TABLE(reason text, available_at timestamp with time zone)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  rules record;
  since timestamp with time zone;
  verified boolean;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.profile_moderation_state s
     WHERE s.profile_id = target AND (s.banned_until IS NULL OR s.banned_until > now())
  ) THEN
    RETURN QUERY SELECT 'account_suspended'::text, NULL::timestamptz;
    RETURN;
  END IF;
  SELECT * INTO rules FROM private.mineral_transfer_rules();
  SELECT p.created_at, coalesce(u.email_verified, false) INTO since, verified
    FROM public.profiles p
    LEFT JOIN uloggd_auth."user" u ON u.id = p.id
   WHERE p.id = target;
  IF NOT coalesce(verified, false) THEN
    RETURN QUERY SELECT 'email_unverified'::text, NULL::timestamptz;
    RETURN;
  END IF;
  IF since > now() - rules.min_account_age THEN
    RETURN QUERY SELECT 'account_too_new'::text, since + rules.min_account_age;
    RETURN;
  END IF;
  RETURN QUERY SELECT NULL::text, NULL::timestamptz;
END
$$;
REVOKE ALL ON FUNCTION private.mission_reward_wait_for(uuid) FROM PUBLIC;

-- 0158's, through the function above, same answer.
CREATE OR REPLACE FUNCTION public.mission_reward_wait()
RETURNS TABLE(reason text, available_at timestamp with time zone)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  me uuid := private.current_profile_id();
BEGIN
  IF me IS NULL THEN
    RETURN QUERY SELECT 'authentication_required'::text, NULL::timestamptz;
    RETURN;
  END IF;
  RETURN QUERY SELECT w.reason, w.available_at FROM private.mission_reward_wait_for(me) w;
END
$$;
REVOKE ALL ON FUNCTION public.mission_reward_wait() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mission_reward_wait() TO uloggd_authenticated;

-- The streak at risk, from the worker. Only between 20:00 and 22:00 in São
-- Paulo (`moment`, now() by default, is a parameter so a test can name the
-- hour): a streak of 3 days or more, no mission done today and no
-- protection left, which is when midnight would break it; with a
-- protection the day is covered on its own, so nothing is at risk. Banned
-- accounts and those who turned Missões notices off are skipped and not
-- marked. Returns how many notices it wrote.
CREATE OR REPLACE FUNCTION private.notify_mission_streak_risk(moment timestamp with time zone DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  local_time time := (moment AT TIME ZONE 'America/Sao_Paulo')::time;
  today date := private.mission_day(moment);
  written integer;
BEGIN
  IF local_time < time '20:00' OR local_time >= time '22:00' THEN
    RETURN 0;
  END IF;
  WITH candidates AS (
    -- A live streak of 3 or more has a counted day within the last three:
    -- at most two missed days are covered, by the two protections.
    SELECT DISTINCT d.profile_id
      FROM public.mission_days d
     WHERE d.day BETWEEN today - 3 AND today - 1 AND d.done > 0
  ),
  at_risk AS (
    SELECT c.profile_id
      FROM candidates c
      CROSS JOIN LATERAL private.mission_streak(c.profile_id, today) s
     WHERE s.streak >= 3
       AND s.protections = 0
       AND NOT EXISTS (
         SELECT 1 FROM public.mission_days t
          WHERE t.profile_id = c.profile_id AND t.day = today AND t.done > 0
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.profile_moderation_state m
          WHERE m.profile_id = c.profile_id
            AND (m.banned_until IS NULL OR m.banned_until > now())
       )
       AND public.notification_preference_enabled(c.profile_id, 'mission_streak_risk')
  ),
  claimed AS (
    INSERT INTO private.mission_notices (profile_id, notice_key)
    SELECT r.profile_id, 'risk:' || today::text FROM at_risk r
    ON CONFLICT (profile_id, notice_key) DO NOTHING
    RETURNING profile_id
  ),
  written_rows AS (
    INSERT INTO public.notifications (recipient_id, actor_id, kind, target_id)
    SELECT c.profile_id, NULL, 'mission_streak_risk',
           md5('mission_streak_risk:' || today::text)::uuid
      FROM claimed c
    ON CONFLICT ON CONSTRAINT notifications_event_key DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO written FROM written_rows;
  RETURN written;
END
$$;
REVOKE ALL ON FUNCTION private.notify_mission_streak_risk(timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.notify_mission_streak_risk(timestamp with time zone) TO uloggd_backend;

-- Rewards to claim, from the worker. What was reached is written on read,
-- so the worker first writes it for the people who may have reached
-- something since: anybody in a challenge running now or ended in the last
-- week, and anybody with a mission done in the last two days (a streak
-- mark). Then every reward with a draw not paid yet is told once, to an
-- account the mineral rules trust; one that has to wait is not marked and
-- is told when it no longer waits. Returns how many notices it wrote.
CREATE OR REPLACE FUNCTION private.notify_mission_rewards()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  today date := private.mission_day(now());
  person uuid;
  written integer;
BEGIN
  FOR person IN
    SELECT e.profile_id
      FROM public.mission_challenge_entries e
      JOIN public.mission_challenges ch ON ch.slug = e.slug
     WHERE ch.starts_on <= today AND ch.ends_on >= today - 7
    UNION
    SELECT d.profile_id
      FROM public.mission_days d
     WHERE d.day >= today - 1 AND d.done > 0
  LOOP
    PERFORM private.record_mission_reached(person);
  END LOOP;

  -- Only what was reached in the last month: an older reward was told
  -- already, or waited longer than a new account ever has to.
  WITH owed AS (
    SELECT DISTINCT c.profile_id, r.reward_key
      FROM (
        SELECT profile_id FROM public.mission_challenge_completions
         WHERE completed_at > now() - interval '30 days'
        UNION
        SELECT profile_id FROM public.mission_streak_marks
         WHERE reached_at > now() - interval '30 days'
      ) c
      CROSS JOIN LATERAL private.mission_rewards_owed(c.profile_id) r
     WHERE r.paid < r.draws
       AND NOT EXISTS (
         SELECT 1 FROM private.mission_notices n
          WHERE n.profile_id = c.profile_id AND n.notice_key = 'reward:' || r.reward_key
       )
  ),
  told AS (
    SELECT o.profile_id, o.reward_key
      FROM owed o
      CROSS JOIN LATERAL private.mission_reward_wait_for(o.profile_id) w
     WHERE w.reason IS NULL
       AND public.notification_preference_enabled(o.profile_id, 'mission_reward')
  ),
  claimed AS (
    INSERT INTO private.mission_notices (profile_id, notice_key)
    SELECT t.profile_id, 'reward:' || t.reward_key FROM told t
    ON CONFLICT (profile_id, notice_key) DO NOTHING
    RETURNING profile_id, notice_key
  ),
  written_rows AS (
    INSERT INTO public.notifications (recipient_id, actor_id, kind, target_id)
    SELECT c.profile_id, NULL, 'mission_reward',
           md5('mission_reward:' || substr(c.notice_key, 8))::uuid
      FROM claimed c
    ON CONFLICT ON CONSTRAINT notifications_event_key DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO written FROM written_rows;
  RETURN written;
END
$$;
REVOKE ALL ON FUNCTION private.notify_mission_rewards() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.notify_mission_rewards() TO uloggd_backend;
