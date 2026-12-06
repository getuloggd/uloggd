-- Missões, phase 1: three daily missions a day, the same for everybody,
-- and a streak of days on which at least one of them was done. The owner
-- approved the plan on 2026-12-06 ("aprovo tudo"); the design is
-- docs/architecture/missions.md.
--
--  1. public.missions: the catalogue, one row per mission: its slug, the
--     family of action that counts for it, how many times (goal) and
--     whether it is drawn at all (active). Names, rules in words and icons
--     are the build's (src/features/missions/mission-catalogue.ts).
--  2. public.mission_days_plan: the day's three, written the first time
--     the day is needed (a write that counts, or a read) and never changed
--     after, so every replica and every person sees the same three. The
--     choice is deterministic (an md5 of the day and the slug), so two
--     replicas racing to write it write the same row.
--  3. public.mission_progress: one row per occurrence, keyed on (profile,
--     day, mission, target). The target is the game, or the list and the
--     game, so undoing and redoing the same thing on the same day hits the
--     key and never counts twice. Every active mission of the family is
--     recorded, drawn that day or not, so later challenges can count them.
--  4. public.mission_days: per profile and day, how many of the day's
--     missions are done and whether all of them are. The streak is computed
--     on read from these rows (src/features/missions/mission-streak.ts);
--     nothing stores it, so no job keeps it and every replica agrees.
--  5. Detection, only in the database, as the badges do it: AFTER ... FOR
--     EACH STATEMENT triggers with transition tables on diary_entries
--     (log-session), user_games (add-game, rate-game) and game_list_items
--     (add-to-list) call private.record_missions_quietly, whose error is a
--     warning in the log and never the person's. The day is the row's
--     created_at in America/Sao_Paulo (a session logged today for
--     yesterday counts today; played_on is chosen by the person), and
--     now() for a rating, which is an update. An import sets
--     uloggd.missions_import for its insert, which the recorder respects.
--  6. Reads: public.settle_my_missions() writes the day's plan and records
--     again, from the source rows, what today and yesterday hold for the
--     caller, as claim_my_badges heals a missed award; the route then reads
--     the tables under their policies.
--
-- Weekly and monthly challenges, rewards in minerals and notifications are
-- later phases with tables of their own; they read mission_progress and
-- mission_days and need nothing here changed.
--
-- The build running before this one keeps working: it never reads the new
-- tables or calls the new functions; commit_backloggd_import keeps its
-- signature and answer. A write the old build makes still fires the
-- triggers, which only add rows to the new tables.
--
-- Locks: SHARE ROW EXCLUSIVE on diary_entries, user_games and
-- game_list_items, which CREATE TRIGGER takes. They are busy tables, so the
-- three are locked together first, each attempt waiting at most 100 ms and
-- tried again a moment later, as 0135 does: a write never queues behind
-- this file for longer than that. After 50 attempts the file fails
-- (lock_not_available) without having changed anything, and can be run
-- again.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, policies dropped and
-- created again, catalogue rows upserted. No backfill: missions start on the
-- day this file is applied.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. The catalogue.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.missions (
  slug text NOT NULL,
  family text NOT NULL,
  -- How many distinct targets in a day complete it.
  goal integer DEFAULT 1 NOT NULL,
  active boolean DEFAULT true NOT NULL,
  "position" integer NOT NULL,
  CONSTRAINT missions_pkey PRIMARY KEY (slug),
  CONSTRAINT missions_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 40),
  CONSTRAINT missions_family_known CHECK (family IN ('log_session', 'add_game', 'rate_game', 'add_to_list')),
  CONSTRAINT missions_goal_positive CHECK (goal >= 1)
);

COMMENT ON TABLE public.missions IS 'The mission catalogue: what each mission counts (family), how many times (goal) and whether it is drawn (active). Names, rules in words and icons live in the build (src/features/missions).';

INSERT INTO public.missions (slug, family, goal, "position") VALUES
  ('log-session', 'log_session', 1, 1),
  ('add-game', 'add_game', 1, 2),
  ('rate-game', 'rate_game', 1, 3),
  ('add-to-list', 'add_to_list', 1, 4)
ON CONFLICT (slug) DO UPDATE
  SET family = excluded.family,
      goal = excluded.goal,
      "position" = excluded."position";

ALTER TABLE public.missions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS missions_public_read ON public.missions;
CREATE POLICY missions_public_read ON public.missions
  FOR SELECT TO uloggd_anon, uloggd_authenticated
  USING (true);

REVOKE ALL ON TABLE public.missions FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.missions TO uloggd_anon, uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 2. The day's three.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.mission_days_plan (
  day date NOT NULL,
  -- In the catalogue's order.
  slugs text[] NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mission_days_plan_pkey PRIMARY KEY (day),
  CONSTRAINT mission_days_plan_slugs_size CHECK (cardinality(slugs) BETWEEN 1 AND 10)
);

COMMENT ON TABLE public.mission_days_plan IS 'The daily missions of each day in America/Sao_Paulo, the same for everybody. Written once by private.ensure_mission_plan, never changed.';

ALTER TABLE public.mission_days_plan ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mission_days_plan_public_read ON public.mission_days_plan;
CREATE POLICY mission_days_plan_public_read ON public.mission_days_plan
  FOR SELECT TO uloggd_anon, uloggd_authenticated
  USING (true);

REVOKE ALL ON TABLE public.mission_days_plan FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.mission_days_plan TO uloggd_anon, uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 3. What each profile did, and 4. its days.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.mission_progress (
  profile_id uuid NOT NULL,
  day date NOT NULL,
  slug text NOT NULL,
  -- The game (igdb id), or the list and the game for add-to-list.
  target text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mission_progress_pkey PRIMARY KEY (profile_id, day, slug, target),
  CONSTRAINT mission_progress_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT mission_progress_slug_fkey FOREIGN KEY (slug)
    REFERENCES public.missions(slug) ON UPDATE CASCADE,
  CONSTRAINT mission_progress_target_size CHECK (char_length(target) BETWEEN 1 AND 80)
);

COMMENT ON TABLE public.mission_progress IS 'One row per mission occurrence, keyed on profile, day, mission and target so redoing the same thing the same day never counts twice. Written only by the mission recorder; never deleted.';

CREATE TABLE IF NOT EXISTS public.mission_days (
  profile_id uuid NOT NULL,
  day date NOT NULL,
  -- How many of the day's missions reached their goal.
  done smallint NOT NULL,
  -- Whether all of them did.
  complete boolean NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mission_days_pkey PRIMARY KEY (profile_id, day),
  CONSTRAINT mission_days_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT mission_days_done_positive CHECK (done >= 1)
);

COMMENT ON TABLE public.mission_days IS 'Per profile and day in America/Sao_Paulo, how many daily missions were done and whether all were. The streak is computed from these rows on read. Never lowered or deleted.';

ALTER TABLE public.mission_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mission_days ENABLE ROW LEVEL SECURITY;

-- A person's missions are their own: nobody else reads them, moderators
-- included, since nothing here is content.
DROP POLICY IF EXISTS mission_progress_owner_read ON public.mission_progress;
CREATE POLICY mission_progress_owner_read ON public.mission_progress
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));

DROP POLICY IF EXISTS mission_days_owner_read ON public.mission_days;
CREATE POLICY mission_days_owner_read ON public.mission_days
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));

-- Nobody writes them through a request: the recorder below is the only
-- writer, and it runs as the tables' owner.
REVOKE ALL ON TABLE public.mission_progress FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
REVOKE ALL ON TABLE public.mission_days FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.mission_progress TO uloggd_authenticated;
GRANT SELECT ON TABLE public.mission_days TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 5. Recording.
-- ---------------------------------------------------------------------------

-- The site's day: a moment in America/Sao_Paulo, where the activity map and
-- the early-member badge already count it. Brazil has had no daylight
-- saving since 2019, so the day turns at 03:00 UTC, but the zone is named
-- rather than the offset fixed.
CREATE OR REPLACE FUNCTION private.mission_day(at timestamp with time zone)
RETURNS date
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  SELECT (at AT TIME ZONE 'America/Sao_Paulo')::date
$$;
REVOKE ALL ON FUNCTION private.mission_day(timestamp with time zone) FROM PUBLIC;

-- The day's missions, written the first time the day is needed: three of
-- the active ones, picked by an md5 of the day and each slug, so whoever
-- writes it first writes what anybody else would have. Returns them in the
-- catalogue's order, or null while no mission is active.
CREATE OR REPLACE FUNCTION private.ensure_mission_plan(target date)
RETURNS text[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  chosen text[];
  stored text[];
BEGIN
  SELECT p.slugs INTO stored FROM public.mission_days_plan p WHERE p.day = target;
  IF stored IS NOT NULL THEN
    RETURN stored;
  END IF;
  SELECT array_agg(pick.slug ORDER BY pick."position") INTO chosen
    FROM (
      SELECT m.slug, m."position"
        FROM public.missions m
       WHERE m.active
       ORDER BY md5(target::text || ':' || m.slug), m.slug
       LIMIT 3
    ) pick;
  IF chosen IS NULL THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.mission_days_plan (day, slugs) VALUES (target, chosen)
  ON CONFLICT (day) DO NOTHING;
  SELECT p.slugs INTO stored FROM public.mission_days_plan p WHERE p.day = target;
  RETURN coalesce(stored, chosen);
END
$$;
REVOKE ALL ON FUNCTION private.ensure_mission_plan(date) FROM PUBLIC;

-- Counts the given profiles' days again from their progress: how many of
-- the day's missions reached their goal. Only ever raises a day, so content
-- deleted later does not take a done day away (as with badges).
CREATE OR REPLACE FUNCTION private.refresh_mission_days(profiles uuid[], days date[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  INSERT INTO public.mission_days AS md (profile_id, day, done, complete)
  SELECT t.profile_id, t.day, counted.done, counted.done >= cardinality(plan.slugs)
    FROM (SELECT DISTINCT u.profile_id, u.day FROM unnest(profiles, days) AS u(profile_id, day)) t
    JOIN public.mission_days_plan plan ON plan.day = t.day
    CROSS JOIN LATERAL (
      SELECT count(*)::smallint AS done
        FROM (
          SELECT p.slug
            FROM public.mission_progress p
            JOIN public.missions m ON m.slug = p.slug
           WHERE p.profile_id = t.profile_id
             AND p.day = t.day
             AND p.slug = ANY (plan.slugs)
           GROUP BY p.slug, m.goal
          HAVING count(*) >= m.goal
        ) met
    ) counted
   WHERE counted.done > 0
  ON CONFLICT (profile_id, day) DO UPDATE
    SET done = greatest(md.done, excluded.done),
        complete = md.complete OR excluded.complete,
        updated_at = now();
END
$$;
REVOKE ALL ON FUNCTION private.refresh_mission_days(uuid[], date[]) FROM PUBLIC;

-- Records occurrences of one family: profiles, days and targets are
-- parallel arrays, one entry per occurrence. Every active mission of the
-- family gets a row under the unique key, then the days touched are counted
-- again. Returns how many rows it wrote. Nothing during an import.
CREATE OR REPLACE FUNCTION private.record_missions(family text, profiles uuid[], days date[], targets text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  plan_day date;
  touched_profiles uuid[];
  touched_days date[];
  added integer;
BEGIN
  IF coalesce(current_setting('uloggd.missions_import', true), '') = 'on' THEN
    RETURN 0;
  END IF;
  FOR plan_day IN SELECT DISTINCT d FROM unnest(days) AS d WHERE d IS NOT NULL LOOP
    PERFORM private.ensure_mission_plan(plan_day);
  END LOOP;
  WITH written AS (
    INSERT INTO public.mission_progress (profile_id, day, slug, target)
    SELECT DISTINCT e.profile_id, e.day, m.slug, e.target
      FROM unnest(profiles, days, targets) AS e(profile_id, day, target)
      JOIN public.missions m ON m.family = record_missions.family AND m.active
     WHERE e.profile_id IS NOT NULL AND e.day IS NOT NULL AND e.target IS NOT NULL
    ON CONFLICT (profile_id, day, slug, target) DO NOTHING
    RETURNING profile_id, day
  )
  SELECT array_agg(pair.profile_id), array_agg(pair.day), coalesce(sum(pair.n), 0)::integer
    INTO touched_profiles, touched_days, added
    FROM (SELECT w.profile_id, w.day, count(*) AS n FROM written w GROUP BY 1, 2) pair;
  IF touched_profiles IS NOT NULL THEN
    PERFORM private.refresh_mission_days(touched_profiles, touched_days);
  END IF;
  RETURN added;
END
$$;
REVOKE ALL ON FUNCTION private.record_missions(text, uuid[], date[], text[]) FROM PUBLIC;

-- What the triggers and the read call: the same recording, in a
-- subtransaction whose error is a warning in the log, never the person's.
-- A session, a game or a list item must not fail because a mission could
-- not be recorded; one missed that way is recorded again by the owner's
-- next read of their missions (today and yesterday). A statement timeout
-- (query_canceled) is not caught: it is the request's own limit.
CREATE OR REPLACE FUNCTION private.record_missions_quietly(family text, profiles uuid[], days date[], targets text[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  RETURN private.record_missions(family, profiles, days, targets);
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'missions: % could not be recorded (%: %)', family, SQLSTATE, SQLERRM;
  RETURN 0;
END
$$;
REVOKE ALL ON FUNCTION private.record_missions_quietly(text, uuid[], date[], text[]) FROM PUBLIC;

-- The triggers. Each reads the rows its statement wrote (a transition
-- table) and hands them to the recorder in one call, so an insert of many
-- rows is one evaluation.

CREATE OR REPLACE FUNCTION private.missions_after_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  owners uuid[];
  days date[];
  games text[];
BEGIN
  SELECT array_agg(c.profile_id), array_agg(private.mission_day(c.created_at)), array_agg(c.igdb_id::text)
    INTO owners, days, games
    FROM changed c;
  IF owners IS NOT NULL THEN
    PERFORM private.record_missions_quietly('log_session', owners, days, games);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.missions_after_session() FROM PUBLIC;

-- A game added, and rated if it arrived with a rating (a rated review adds
-- the game with its rating in one insert).
CREATE OR REPLACE FUNCTION private.missions_after_game_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  owners uuid[];
  days date[];
  games text[];
BEGIN
  SELECT array_agg(c.profile_id), array_agg(private.mission_day(c.created_at)), array_agg(c.igdb_id::text)
    INTO owners, days, games
    FROM changed c;
  IF owners IS NOT NULL THEN
    PERFORM private.record_missions_quietly('add_game', owners, days, games);
  END IF;
  SELECT array_agg(c.profile_id), array_agg(private.mission_day(c.created_at)), array_agg(c.igdb_id::text)
    INTO owners, days, games
    FROM changed c
   WHERE c.quick_rating IS NOT NULL;
  IF owners IS NOT NULL THEN
    PERFORM private.record_missions_quietly('rate_game', owners, days, games);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.missions_after_game_insert() FROM PUBLIC;

-- A rating given or changed: every way of rating (the quick rating, a
-- rated review, the API) ends in user_games.quick_rating. Taking a rating
-- away is not rating.
CREATE OR REPLACE FUNCTION private.missions_after_rating()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  owners uuid[];
  days date[];
  games text[];
BEGIN
  SELECT array_agg(c.profile_id), array_agg(private.mission_day(now())), array_agg(c.igdb_id::text)
    INTO owners, days, games
    FROM changed c
    JOIN previous p ON p.id = c.id
   WHERE c.quick_rating IS NOT NULL
     AND c.quick_rating IS DISTINCT FROM p.quick_rating;
  IF owners IS NOT NULL THEN
    PERFORM private.record_missions_quietly('rate_game', owners, days, games);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.missions_after_rating() FROM PUBLIC;

-- A game added to a collection or a bingo card, counted for whoever added
-- it (a collaborator too). Tierlists are left out: their boards live in
-- tierlist_items, which save_tierlist rewrites on every save, and
-- guard_list_item_kind keeps them out of this table; the kind is checked
-- here as well, so a later change there cannot make every save count.
CREATE OR REPLACE FUNCTION private.missions_after_list_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  adders uuid[];
  days date[];
  items text[];
BEGIN
  SELECT array_agg(c.added_by), array_agg(private.mission_day(c.created_at)), array_agg(c.list_id::text || ':' || c.igdb_id::text)
    INTO adders, days, items
    FROM changed c
    JOIN public.game_lists l ON l.id = c.list_id
   WHERE c.added_by IS NOT NULL
     AND l.kind IN ('COLLECTION', 'BINGO');
  IF adders IS NOT NULL THEN
    PERFORM private.record_missions_quietly('add_to_list', adders, days, items);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.missions_after_list_item() FROM PUBLIC;

DO $locks$
DECLARE
  attempt integer := 0;
  runner_timeout text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '100ms', true);
  LOOP
    BEGIN
      LOCK TABLE public.diary_entries, public.user_games, public.game_list_items
        IN SHARE ROW EXCLUSIVE MODE;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      attempt := attempt + 1;
      IF attempt >= 50 THEN
        RAISE;
      END IF;
    END;
    PERFORM pg_sleep(0.05 + random() * 0.1);
  END LOOP;
  PERFORM set_config('lock_timeout', runner_timeout, true);
END
$locks$;

DROP TRIGGER IF EXISTS missions_after_insert ON public.diary_entries;
CREATE TRIGGER missions_after_insert AFTER INSERT ON public.diary_entries
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.missions_after_session();

DROP TRIGGER IF EXISTS missions_after_insert ON public.user_games;
CREATE TRIGGER missions_after_insert AFTER INSERT ON public.user_games
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.missions_after_game_insert();
DROP TRIGGER IF EXISTS missions_after_update ON public.user_games;
CREATE TRIGGER missions_after_update AFTER UPDATE ON public.user_games
  REFERENCING OLD TABLE AS previous NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.missions_after_rating();

DROP TRIGGER IF EXISTS missions_after_insert ON public.game_list_items;
CREATE TRIGGER missions_after_insert AFTER INSERT ON public.game_list_items
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.missions_after_list_item();

-- The Backloggd import, as 0102 defined it, with uloggd.missions_import set
-- around its insert: importing 500 games is not adding a game 500 times.
-- Same signature and answer, so the build before this one calls it as
-- before.
CREATE OR REPLACE FUNCTION public.commit_backloggd_import(import_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  candidate public.backloggd_imports%rowtype;
  valid_count integer := 0;
  existing_count integer := 0;
  inserted_count integer := 0;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select * into candidate
  from public.backloggd_imports
  where id = import_id and profile_id = private.current_profile_id()
  for update;

  if not found then
    raise exception 'import not found' using errcode = 'P0002';
  end if;
  if candidate.status <> 'PREVIEWED' then
    raise exception 'import is not available' using errcode = '22023';
  end if;
  if candidate.expires_at <= now() then
    update public.backloggd_imports
    set status = 'FAILED', error_code = 'preview_expired', items = '[]'::jsonb
    where id = candidate.id;
    raise exception 'import expired' using errcode = '22023';
  end if;

  with valid_items as (
    select distinct on ((entry ->> 'igdb_id')::integer)
      (entry ->> 'igdb_id')::integer as igdb_id,
      entry ->> 'game_slug' as game_slug,
      (entry ->> 'status')::public."GameStatus" as game_status,
      (entry ->> 'playing')::boolean as playing,
      (entry ->> 'backlog')::boolean as backlog,
      (entry ->> 'wishlist')::boolean as wishlist,
      case
        when jsonb_typeof(entry -> 'quick_rating') = 'number'
          then (entry ->> 'quick_rating')::integer
        else null
      end as quick_rating
    from jsonb_array_elements(candidate.items) entry
    where jsonb_typeof(entry) = 'object'
      and entry ->> 'igdb_id' ~ '^[1-9][0-9]{0,8}$'
      and entry ->> 'game_slug' ~ '^[a-z0-9-]{1,80}$'
      and entry ->> 'status' in ('WISHLIST', 'BACKLOG', 'PLAYING', 'COMPLETED')
      and entry ->> 'playing' in ('true', 'false')
      and entry ->> 'backlog' in ('true', 'false')
      and entry ->> 'wishlist' in ('true', 'false')
      and entry ? 'quick_rating'
      and (
        jsonb_typeof(entry -> 'quick_rating') = 'null'
        or (
          jsonb_typeof(entry -> 'quick_rating') = 'number'
          and entry ->> 'quick_rating' ~ '^(0|[1-9][0-9]?|100)$'
        )
      )
      and (
        entry ->> 'status' = 'COMPLETED'
        or (entry ->> 'status' = 'PLAYING' and entry ->> 'playing' = 'true')
        or (entry ->> 'status' = 'WISHLIST' and entry ->> 'wishlist' = 'true')
        or (entry ->> 'status' = 'BACKLOG' and entry ->> 'backlog' = 'true')
      )
    order by (entry ->> 'igdb_id')::integer
  )
  select count(*)::integer into valid_count from valid_items;

  if valid_count <> candidate.validated_count then
    raise exception 'import validation mismatch' using errcode = '22023';
  end if;

  with valid_items as (
    select distinct (entry ->> 'igdb_id')::integer as igdb_id
    from jsonb_array_elements(candidate.items) entry
    where jsonb_typeof(entry) = 'object'
      and entry ->> 'igdb_id' ~ '^[1-9][0-9]{0,8}$'
      and entry ->> 'game_slug' ~ '^[a-z0-9-]{1,80}$'
  )
  select count(*)::integer into existing_count
  from valid_items item
  join public.user_games game
    on game.profile_id = private.current_profile_id() and game.igdb_id = item.igdb_id;

  -- Imported games are not missions: the mission triggers on user_games
  -- skip this statement's rows (migration 0156).
  perform set_config('uloggd.missions_import', 'on', true);

  with valid_items as (
    select distinct on ((entry ->> 'igdb_id')::integer)
      (entry ->> 'igdb_id')::integer as igdb_id,
      entry ->> 'game_slug' as game_slug,
      (entry ->> 'status')::public."GameStatus" as game_status,
      (entry ->> 'playing')::boolean as playing,
      (entry ->> 'backlog')::boolean as backlog,
      (entry ->> 'wishlist')::boolean as wishlist,
      case
        when jsonb_typeof(entry -> 'quick_rating') = 'number'
          then (entry ->> 'quick_rating')::integer
        else null
      end as quick_rating
    from jsonb_array_elements(candidate.items) entry
    where jsonb_typeof(entry) = 'object'
      and entry ->> 'igdb_id' ~ '^[1-9][0-9]{0,8}$'
      and entry ->> 'game_slug' ~ '^[a-z0-9-]{1,80}$'
      and entry ->> 'status' in ('WISHLIST', 'BACKLOG', 'PLAYING', 'COMPLETED')
      and entry ->> 'playing' in ('true', 'false')
      and entry ->> 'backlog' in ('true', 'false')
      and entry ->> 'wishlist' in ('true', 'false')
      and entry ? 'quick_rating'
      and (
        jsonb_typeof(entry -> 'quick_rating') = 'null'
        or (
          jsonb_typeof(entry -> 'quick_rating') = 'number'
          and entry ->> 'quick_rating' ~ '^(0|[1-9][0-9]?|100)$'
        )
      )
      and (
        entry ->> 'status' = 'COMPLETED'
        or (entry ->> 'status' = 'PLAYING' and entry ->> 'playing' = 'true')
        or (entry ->> 'status' = 'WISHLIST' and entry ->> 'wishlist' = 'true')
        or (entry ->> 'status' = 'BACKLOG' and entry ->> 'backlog' = 'true')
      )
    order by (entry ->> 'igdb_id')::integer
  )
  insert into public.user_games (
    profile_id,
    igdb_id,
    game_slug,
    status,
    playing,
    backlog,
    wishlist,
    quick_rating
  )
  select
    private.current_profile_id(),
    item.igdb_id,
    item.game_slug,
    item.game_status,
    item.playing,
    item.backlog,
    item.wishlist,
    item.quick_rating
  from valid_items item
  on conflict (profile_id, igdb_id) do nothing;

  get diagnostics inserted_count = row_count;
  perform set_config('uloggd.missions_import', '', true);

  update public.backloggd_imports
  set
    status = 'COMPLETED',
    imported_count = inserted_count,
    items = '[]'::jsonb,
    error_code = null,
    committed_at = now(),
    expires_at = now()
  where id = candidate.id;

  return jsonb_build_object(
    'sourceCount', candidate.source_count,
    'validatedCount', valid_count,
    'importedCount', inserted_count,
    'existingCount', existing_count
  );
end;
$function$;

REVOKE ALL ON FUNCTION public.commit_backloggd_import(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commit_backloggd_import(uuid) TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 6. What requests call.
-- ---------------------------------------------------------------------------

-- Before the caller's missions are read: writes today's plan, then records
-- again what today and yesterday hold in the source rows, which covers an
-- occurrence the trigger's quiet recorder lost to an error. Ratings are
-- read again only from rated reviews, the one place their time is kept;
-- imported games are told apart by their import's commit time, which is the
-- transaction's and therefore their created_at. Returns today.
CREATE OR REPLACE FUNCTION public.settle_my_missions()
RETURNS date
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  me uuid := private.current_profile_id();
  today date := private.mission_day(now());
  since timestamp with time zone := ((private.mission_day(now()) - 1)::timestamp AT TIME ZONE 'America/Sao_Paulo');
  owners uuid[];
  days date[];
  targets text[];
BEGIN
  PERFORM private.ensure_mission_plan(today);
  IF me IS NULL THEN
    RETURN today;
  END IF;
  BEGIN
    SELECT array_agg(me), array_agg(private.mission_day(d.created_at)), array_agg(d.igdb_id::text)
      INTO owners, days, targets
      FROM public.diary_entries d
     WHERE d.profile_id = me AND d.created_at >= since;
    IF owners IS NOT NULL THEN
      PERFORM private.record_missions('log_session', owners, days, targets);
    END IF;

    -- updated_at is never before created_at, and is the indexed column.
    SELECT array_agg(me), array_agg(private.mission_day(g.created_at)), array_agg(g.igdb_id::text)
      INTO owners, days, targets
      FROM public.user_games g
     WHERE g.profile_id = me
       AND g.updated_at >= since
       AND g.created_at >= since
       AND NOT EXISTS (
         SELECT 1 FROM public.backloggd_imports i
          WHERE i.profile_id = me AND i.committed_at = g.created_at
       );
    IF owners IS NOT NULL THEN
      PERFORM private.record_missions('add_game', owners, days, targets);
    END IF;

    SELECT array_agg(me), array_agg(private.mission_day(r.created_at)), array_agg(r.igdb_id::text)
      INTO owners, days, targets
      FROM public.reviews r
     WHERE r.profile_id = me AND r.created_at >= since AND r.rating IS NOT NULL;
    IF owners IS NOT NULL THEN
      PERFORM private.record_missions('rate_game', owners, days, targets);
    END IF;

    SELECT array_agg(me), array_agg(private.mission_day(i.created_at)), array_agg(i.list_id::text || ':' || i.igdb_id::text)
      INTO owners, days, targets
      FROM (
        SELECT l.id FROM public.game_lists l WHERE l.profile_id = me
        UNION
        SELECT c.list_id FROM public.list_collaborators c WHERE c.profile_id = me
      ) mine
      JOIN public.game_lists l ON l.id = mine.id AND l.kind IN ('COLLECTION', 'BINGO')
      JOIN public.game_list_items i ON i.list_id = l.id
     WHERE i.added_by = me AND i.created_at >= since;
    IF owners IS NOT NULL THEN
      PERFORM private.record_missions('add_to_list', owners, days, targets);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'missions: could not be settled (%: %)', SQLSTATE, SQLERRM;
  END;
  RETURN today;
END
$$;
REVOKE ALL ON FUNCTION public.settle_my_missions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.settle_my_missions() TO uloggd_authenticated;
