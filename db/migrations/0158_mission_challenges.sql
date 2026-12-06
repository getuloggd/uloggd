-- Missões, phase 2: weekly and monthly challenges, rewards in minerals for
-- them and for streak marks, two more daily missions and three badge
-- families. The owner approved the plan on 2026-12-06; the design is
-- docs/architecture/missions.md, which this file extends.
--
--  1. Daily missions: write-review (a review of at least 80 characters)
--     and share-shot (a shot or clip in the Galeria), each once per game and
--     day like the first four, recorded by triggers on reviews and
--     screenshots. "Comment on somebody else's post" stays out: every
--     mission so far touches only the person's own things, and that one
--     would reward writing on other people's posts, each comment a
--     notification to somebody else.
--  2. public.mission_challenges: the calendar, seeded here, one row per
--     week (Monday to Sunday in São Paulo) and per month, with what it
--     counts (kind), how much (goal) and how many draws it pays. Public
--     read. public.mission_challenge_games is a curated challenge's games;
--     none is seeded, since a curated set is the team's choice.
--  3. public.mission_challenge_entries: joining is explicit; leaving is
--     allowed until the challenge is completed. Progress counts the whole
--     period, for somebody who joined in the middle too.
--  4. public.mission_challenge_completions and public.mission_streak_marks:
--     what was reached and when, written by settle_my_missions on read, the
--     first time it is seen; never deleted. Badges count them.
--  5. public.mission_rewards: the ledger of draws, keyed on (profile,
--     reward_key, draw), paid by public.claim_mission_rewards() with the
--     same draw as the level minerals (private.draw_mineral) and only for
--     accounts the mineral rules trust (a confirmed email, 7 days old, not
--     suspended). public.profile_minerals counts them, so the wallet, the
--     send and its allowance see them with no other change.
--  6. Badges: weekly_challenges (1, 10), monthly_challenges (1, 6, 12) and
--     mission_streak (7, 30, 100), awarded by the badges' own evaluator from
--     the completions and the marks.
--
-- The build running before this one keeps working: settle_my_missions and
-- profile_minerals keep their signatures and answers (the balance only
-- grows by the new draws), and the new daily missions reach its page as
-- slugs it does not know, which it leaves out. Nothing else of its calls
-- changes.
--
-- Locks: SHARE ROW EXCLUSIVE on reviews and screenshots for the new
-- triggers, taken together with the 100 ms retry of 0135 and 0156; the
-- badges' family check is replaced on a 28-row table.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, DROP ... IF EXISTS,
-- catalogue and calendar rows inserted ON CONFLICT.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. Two more daily missions.
-- ---------------------------------------------------------------------------

ALTER TABLE public.missions DROP CONSTRAINT IF EXISTS missions_family_known;
ALTER TABLE public.missions ADD CONSTRAINT missions_family_known CHECK (family IN (
  'log_session', 'add_game', 'rate_game', 'add_to_list', 'write_review', 'share_shot'
));

INSERT INTO public.missions (slug, family, goal, "position") VALUES
  ('write-review', 'write_review', 1, 5),
  ('share-shot', 'share_shot', 1, 6)
ON CONFLICT (slug) DO UPDATE
  SET family = excluded.family,
      goal = excluded.goal,
      "position" = excluded."position";

-- A review long enough to say something: the challenges' REVIEWS count the
-- same length.
CREATE OR REPLACE FUNCTION private.mission_review_min_chars()
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT 80
$$;
REVOKE ALL ON FUNCTION private.mission_review_min_chars() FROM PUBLIC;

CREATE OR REPLACE FUNCTION private.missions_after_review()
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
    FROM changed c
   WHERE char_length(trim(coalesce(c.content, ''))) >= private.mission_review_min_chars();
  IF owners IS NOT NULL THEN
    PERFORM private.record_missions_quietly('write_review', owners, days, games);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.missions_after_review() FROM PUBLIC;

CREATE OR REPLACE FUNCTION private.missions_after_shot()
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
    FROM changed c
   WHERE c.deleted_at IS NULL;
  IF owners IS NOT NULL THEN
    PERFORM private.record_missions_quietly('share_shot', owners, days, games);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.missions_after_shot() FROM PUBLIC;

DO $locks$
DECLARE
  attempt integer := 0;
  runner_timeout text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '100ms', true);
  LOOP
    BEGIN
      LOCK TABLE public.reviews, public.screenshots IN SHARE ROW EXCLUSIVE MODE;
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

DROP TRIGGER IF EXISTS missions_after_insert ON public.reviews;
CREATE TRIGGER missions_after_insert AFTER INSERT ON public.reviews
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.missions_after_review();

DROP TRIGGER IF EXISTS missions_after_insert ON public.screenshots;
CREATE TRIGGER missions_after_insert AFTER INSERT ON public.screenshots
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.missions_after_shot();

-- ---------------------------------------------------------------------------
-- 2. The challenges.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.mission_challenges (
  slug text NOT NULL,
  period text NOT NULL,
  -- São Paulo days, both included.
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  kind text NOT NULL,
  goal integer NOT NULL,
  params jsonb DEFAULT '{}'::jsonb NOT NULL,
  -- Draws paid when it is completed.
  reward_draws integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mission_challenges_pkey PRIMARY KEY (slug),
  CONSTRAINT mission_challenges_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 60),
  CONSTRAINT mission_challenges_period_known CHECK (period IN ('WEEK', 'MONTH')),
  CONSTRAINT mission_challenges_kind_known CHECK (kind IN ('COMPLETE_GAMES', 'COMPLETE_DAYS', 'SESSIONS', 'REVIEWS', 'CURATED')),
  CONSTRAINT mission_challenges_dates CHECK (ends_on >= starts_on AND ends_on - starts_on <= 31),
  CONSTRAINT mission_challenges_goal_positive CHECK (goal BETWEEN 1 AND 100),
  CONSTRAINT mission_challenges_draws CHECK (reward_draws BETWEEN 0 AND 5),
  CONSTRAINT mission_challenges_params_object CHECK (jsonb_typeof(params) = 'object')
);

COMMENT ON TABLE public.mission_challenges IS 'Weekly and monthly challenges: the period in São Paulo days, what counts (kind), how much (goal) and the draws paid. Written by migrations only.';

CREATE INDEX IF NOT EXISTS mission_challenges_period_idx
  ON public.mission_challenges USING btree (ends_on, starts_on);

CREATE TABLE IF NOT EXISTS public.mission_challenge_games (
  challenge text NOT NULL,
  igdb_id integer NOT NULL,
  CONSTRAINT mission_challenge_games_pkey PRIMARY KEY (challenge, igdb_id),
  CONSTRAINT mission_challenge_games_challenge_fkey FOREIGN KEY (challenge)
    REFERENCES public.mission_challenges(slug) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT mission_challenge_games_igdb_positive CHECK (igdb_id > 0)
);

COMMENT ON TABLE public.mission_challenge_games IS 'The games of a CURATED challenge: a session logged for one of them in the period counts it.';

ALTER TABLE public.mission_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mission_challenge_games ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mission_challenges_public_read ON public.mission_challenges;
CREATE POLICY mission_challenges_public_read ON public.mission_challenges
  FOR SELECT TO uloggd_anon, uloggd_authenticated
  USING (true);
DROP POLICY IF EXISTS mission_challenge_games_public_read ON public.mission_challenge_games;
CREATE POLICY mission_challenge_games_public_read ON public.mission_challenge_games
  FOR SELECT TO uloggd_anon, uloggd_authenticated
  USING (true);

REVOKE ALL ON TABLE public.mission_challenges FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
REVOKE ALL ON TABLE public.mission_challenge_games FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.mission_challenges TO uloggd_anon, uloggd_authenticated;
GRANT SELECT ON TABLE public.mission_challenge_games TO uloggd_anon, uloggd_authenticated;

-- The first months, as the owner approved: one challenge a week and one a
-- month, rotating through what they count, from the week of 2026-11-30 to
-- the end of March 2027. A later migration adds the months after. A week
-- pays one draw, a month two.
INSERT INTO public.mission_challenges (slug, period, starts_on, ends_on, kind, goal, reward_draws)
SELECT 'week-' || to_char(w.monday, 'YYYY-MM-DD'), 'WEEK', w.monday, w.monday + 6,
       (ARRAY['COMPLETE_DAYS', 'SESSIONS', 'REVIEWS', 'COMPLETE_GAMES'])[1 + (w.n % 4)],
       (ARRAY[4, 5, 2, 1])[1 + (w.n % 4)],
       1
  FROM (
    SELECT (date '2026-11-30' + 7 * n) AS monday, n
      FROM generate_series(0, 17) AS n
  ) w
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.mission_challenges (slug, period, starts_on, ends_on, kind, goal, reward_draws) VALUES
  ('month-2026-12', 'MONTH', '2026-12-01', '2026-12-31', 'COMPLETE_GAMES', 3, 2),
  ('month-2027-01', 'MONTH', '2027-01-01', '2027-01-31', 'SESSIONS', 15, 2),
  ('month-2027-02', 'MONTH', '2027-02-01', '2027-02-28', 'REVIEWS', 4, 2),
  ('month-2027-03', 'MONTH', '2027-03-01', '2027-03-31', 'COMPLETE_DAYS', 12, 2)
ON CONFLICT (slug) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Joining, and 4. what was reached.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.mission_challenge_entries (
  slug text NOT NULL,
  profile_id uuid NOT NULL,
  joined_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mission_challenge_entries_pkey PRIMARY KEY (profile_id, slug),
  CONSTRAINT mission_challenge_entries_slug_fkey FOREIGN KEY (slug)
    REFERENCES public.mission_challenges(slug) ON UPDATE CASCADE,
  CONSTRAINT mission_challenge_entries_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS mission_challenge_entries_slug_idx
  ON public.mission_challenge_entries USING btree (slug);

CREATE TABLE IF NOT EXISTS public.mission_challenge_completions (
  slug text NOT NULL,
  profile_id uuid NOT NULL,
  completed_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mission_challenge_completions_pkey PRIMARY KEY (profile_id, slug),
  CONSTRAINT mission_challenge_completions_slug_fkey FOREIGN KEY (slug)
    REFERENCES public.mission_challenges(slug) ON UPDATE CASCADE,
  CONSTRAINT mission_challenge_completions_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS mission_challenge_completions_slug_idx
  ON public.mission_challenge_completions USING btree (slug);

COMMENT ON TABLE public.mission_challenge_completions IS 'A joined challenge whose goal was reached, the first time settle_my_missions saw it. Never deleted; pays its draws and counts toward the challenge badges.';

CREATE TABLE IF NOT EXISTS public.mission_streak_marks (
  profile_id uuid NOT NULL,
  mark integer NOT NULL,
  reached_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mission_streak_marks_pkey PRIMARY KEY (profile_id, mark),
  CONSTRAINT mission_streak_marks_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT mission_streak_marks_known CHECK (mark IN (7, 30, 100))
);

COMMENT ON TABLE public.mission_streak_marks IS 'A mission streak length reached (7, 30, 100 days), the first time settle_my_missions saw it. Never deleted; pays one draw and counts toward the streak badges.';

ALTER TABLE public.mission_challenge_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mission_challenge_completions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mission_streak_marks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mission_challenge_entries_owner_read ON public.mission_challenge_entries;
CREATE POLICY mission_challenge_entries_owner_read ON public.mission_challenge_entries
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
DROP POLICY IF EXISTS mission_challenge_completions_owner_read ON public.mission_challenge_completions;
CREATE POLICY mission_challenge_completions_owner_read ON public.mission_challenge_completions
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
DROP POLICY IF EXISTS mission_streak_marks_owner_read ON public.mission_streak_marks;
CREATE POLICY mission_streak_marks_owner_read ON public.mission_streak_marks
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));

REVOKE ALL ON TABLE public.mission_challenge_entries FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
REVOKE ALL ON TABLE public.mission_challenge_completions FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
REVOKE ALL ON TABLE public.mission_streak_marks FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.mission_challenge_entries TO uloggd_authenticated;
GRANT SELECT ON TABLE public.mission_challenge_completions TO uloggd_authenticated;
GRANT SELECT ON TABLE public.mission_streak_marks TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 5. Rewards.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.mission_rewards (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  profile_id uuid NOT NULL,
  -- 'challenge:<slug>' or 'streak:<mark>'.
  reward_key text NOT NULL,
  -- Which of the reward's draws, from 1.
  draw integer NOT NULL,
  mineral public."MineralKind" NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mission_rewards_pkey PRIMARY KEY (id),
  CONSTRAINT mission_rewards_key UNIQUE (profile_id, reward_key, draw),
  CONSTRAINT mission_rewards_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT mission_rewards_key_format CHECK (reward_key ~ '^(challenge:[a-z0-9-]{1,60}|streak:[0-9]{1,4})$'),
  CONSTRAINT mission_rewards_draw_range CHECK (draw BETWEEN 1 AND 5)
);

COMMENT ON TABLE public.mission_rewards IS 'Minerals drawn for Missões rewards, one row per draw, keyed so a reward never pays twice. Written only by claim_mission_rewards; counted by profile_minerals.';

ALTER TABLE public.mission_rewards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mission_rewards_owner_read ON public.mission_rewards;
CREATE POLICY mission_rewards_owner_read ON public.mission_rewards
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));

REVOKE ALL ON TABLE public.mission_rewards FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.mission_rewards TO uloggd_authenticated;

-- A balance is never stored: the draws of the levels, plus the draws of
-- Missões, plus what was received, minus what was sent. The same signature
-- and columns as before, so transfer_minerals, the allowance and the wallet
-- read the new draws with no change.
CREATE OR REPLACE FUNCTION public.profile_minerals(target uuid)
RETURNS TABLE(mineral public."MineralKind", amount bigint, weight integer, rank integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  select rate.mineral,
         coalesce((
           select count(*) from public.mineral_grants g
            where g.profile_id = target and g.mineral = rate.mineral
         ), 0)
         + coalesce((
           select count(*) from public.mission_rewards r
            where r.profile_id = target and r.mineral = rate.mineral
         ), 0)
         + coalesce((
           select sum(i.amount)
             from public.mineral_transfer_items i
             join public.mineral_transfers t on t.id = i.transfer_id
            where t.recipient_id = target and i.mineral = rate.mineral
         ), 0)
         - coalesce((
           select sum(i.amount)
             from public.mineral_transfer_items i
             join public.mineral_transfers t on t.id = i.transfer_id
            where t.sender_id = target and i.mineral = rate.mineral
         ), 0) as amount,
         rate.weight,
         rate.rank
    from public.mineral_rates() as rate
   order by rate.rank
$$;
REVOKE ALL ON FUNCTION public.profile_minerals(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.profile_minerals(uuid) TO uloggd_anon, uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- Counting.
-- ---------------------------------------------------------------------------

-- The mission streak as src/features/missions/mission-streak.ts works it
-- out, here because a reward is paid by the database: days with at least
-- one mission done; a protection every 7 counted days in a row, 2 held at
-- most, spent on a missed day while the streak is alive (which restarts the
-- run toward the next); today still open. tests/db/mission-challenges holds
-- the two to the same answers.
CREATE OR REPLACE FUNCTION private.mission_streak(target uuid, today date)
RETURNS TABLE(streak integer, best integer, protections integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  counted date[];
  total integer;
  i integer := 1;
  run integer := 0;
  d date;
BEGIN
  streak := 0;
  best := 0;
  protections := 0;
  SELECT array_agg(md.day ORDER BY md.day) INTO counted
    FROM public.mission_days md
   WHERE md.profile_id = target AND md.done > 0 AND md.day <= today;
  IF counted IS NULL THEN
    RETURN NEXT;
    RETURN;
  END IF;
  total := cardinality(counted);
  d := counted[1];
  WHILE d <= today LOOP
    IF i <= total AND counted[i] = d THEN
      streak := streak + 1;
      run := run + 1;
      best := greatest(best, streak);
      IF run % 7 = 0 THEN
        protections := least(2, protections + 1);
      END IF;
      i := i + 1;
    ELSIF d = today THEN
      NULL;
    ELSIF streak > 0 AND protections > 0 THEN
      protections := protections - 1;
      run := 0;
    ELSE
      streak := 0;
      run := 0;
    END IF;
    d := d + 1;
  END LOOP;
  RETURN NEXT;
END
$$;
REVOKE ALL ON FUNCTION private.mission_streak(uuid, date) FROM PUBLIC;

-- How far a person is in a challenge, over its whole period whenever they
-- joined. A completed game is user_games.completed_at, stamped the first
-- time a game is finished and never cleared, so finishing, unfinishing and
-- finishing again counts once; an import never stamps it. Sessions and
-- curated games are the recorded log-session days and games; complete days
-- are mission_days; reviews are those still standing, one per game, long
-- enough to count for write-review.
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
  END IF;
  RETURN reached::integer;
END
$$;
REVOKE ALL ON FUNCTION private.mission_challenge_progress(uuid, text) FROM PUBLIC;

-- Writes what a person has reached and nothing has written yet: joined
-- challenges at their goal, and the streak's marks. Returns how many rows.
CREATE OR REPLACE FUNCTION private.record_mission_reached(target uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  added integer;
  more integer;
  longest integer;
BEGIN
  INSERT INTO public.mission_challenge_completions (slug, profile_id)
  SELECT e.slug, target
    FROM public.mission_challenge_entries e
    JOIN public.mission_challenges ch ON ch.slug = e.slug
   WHERE e.profile_id = target
     AND NOT EXISTS (
       SELECT 1 FROM public.mission_challenge_completions c
        WHERE c.profile_id = target AND c.slug = e.slug
     )
     AND private.mission_challenge_progress(target, e.slug) >= ch.goal
  ON CONFLICT (profile_id, slug) DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  SELECT s.best INTO longest FROM private.mission_streak(target, private.mission_day(now())) s;
  INSERT INTO public.mission_streak_marks (profile_id, mark)
  SELECT target, mark FROM unnest(ARRAY[7, 30, 100]) AS mark WHERE mark <= coalesce(longest, 0)
  ON CONFLICT (profile_id, mark) DO NOTHING;
  GET DIAGNOSTICS more = ROW_COUNT;
  RETURN added + more;
END
$$;
REVOKE ALL ON FUNCTION private.record_mission_reached(uuid) FROM PUBLIC;

-- The draws each reached thing pays: a challenge its own, a streak mark one.
CREATE OR REPLACE FUNCTION private.mission_rewards_owed(target uuid)
RETURNS TABLE(reward_key text, source text, challenge text, mark integer, draws integer, paid integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT owed.reward_key, owed.source, owed.challenge, owed.mark, owed.draws,
         (SELECT count(*)::integer FROM public.mission_rewards r
           WHERE r.profile_id = target AND r.reward_key = owed.reward_key)
    FROM (
      SELECT 'challenge:' || c.slug AS reward_key, 'challenge'::text AS source, c.slug AS challenge,
             NULL::integer AS mark, ch.reward_draws AS draws, c.completed_at AS at
        FROM public.mission_challenge_completions c
        JOIN public.mission_challenges ch ON ch.slug = c.slug
       WHERE c.profile_id = target AND ch.reward_draws > 0
      UNION ALL
      SELECT 'streak:' || m.mark, 'streak', NULL, m.mark, 1, m.reached_at
        FROM public.mission_streak_marks m
       WHERE m.profile_id = target
    ) owed
   ORDER BY owed.at, owed.reward_key
$$;
REVOKE ALL ON FUNCTION private.mission_rewards_owed(uuid) FROM PUBLIC;

-- Why a reward has to wait, as the mineral rules decide it for a send
-- (private.mineral_transfer_rules): a suspended account, an address nobody
-- confirmed, an account under a week old. Null when it may be paid; for
-- the last, also when it may.
CREATE OR REPLACE FUNCTION public.mission_reward_wait()
RETURNS TABLE(reason text, available_at timestamp with time zone)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  me uuid := private.current_profile_id();
  rules record;
  since timestamp with time zone;
  verified boolean;
BEGIN
  IF me IS NULL THEN
    RETURN QUERY SELECT 'authentication_required'::text, NULL::timestamptz;
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.profile_moderation_state s
     WHERE s.profile_id = me AND (s.banned_until IS NULL OR s.banned_until > now())
  ) THEN
    RETURN QUERY SELECT 'account_suspended'::text, NULL::timestamptz;
    RETURN;
  END IF;
  SELECT * INTO rules FROM private.mineral_transfer_rules();
  SELECT p.created_at, coalesce(u.email_verified, false) INTO since, verified
    FROM public.profiles p
    LEFT JOIN uloggd_auth."user" u ON u.id = p.id
   WHERE p.id = me;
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
REVOKE ALL ON FUNCTION public.mission_reward_wait() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mission_reward_wait() TO uloggd_authenticated;

-- The caller's rewards, paid or not: what each reached thing pays and how
-- many of its draws are in the ledger.
CREATE OR REPLACE FUNCTION public.my_mission_rewards()
RETURNS TABLE(reward_key text, source text, challenge text, mark integer, draws integer, paid integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT * FROM private.mission_rewards_owed(private.current_profile_id())
$$;
REVOKE ALL ON FUNCTION public.my_mission_rewards() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_mission_rewards() TO uloggd_authenticated;

-- How many joined each challenge and how many completed it: numbers, never
-- who. Suspended accounts are left out, as badge_holders leaves them.
CREATE OR REPLACE FUNCTION public.mission_challenge_counts()
RETURNS TABLE(slug text, joined integer, completed integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT ch.slug,
         (SELECT count(*)::integer FROM public.mission_challenge_entries e
           WHERE e.slug = ch.slug
             AND NOT EXISTS (
               SELECT 1 FROM public.profile_moderation_state s
                WHERE s.profile_id = e.profile_id
                  AND (s.banned_until IS NULL OR s.banned_until > now())
             )),
         (SELECT count(*)::integer FROM public.mission_challenge_completions c
           WHERE c.slug = ch.slug
             AND NOT EXISTS (
               SELECT 1 FROM public.profile_moderation_state s
                WHERE s.profile_id = c.profile_id
                  AND (s.banned_until IS NULL OR s.banned_until > now())
             ))
    FROM public.mission_challenges ch
   WHERE ch.starts_on <= private.mission_day(now()) + 7
     AND ch.ends_on >= private.mission_day(now()) - 62
$$;
REVOKE ALL ON FUNCTION public.mission_challenge_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mission_challenge_counts() TO uloggd_anon, uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- What requests call.
-- ---------------------------------------------------------------------------

-- The challenges running today in São Paulo, with the caller's place in
-- each: joined or not, how far (whether joined or not, so the page can say
-- how close somebody already is), and completed.
CREATE OR REPLACE FUNCTION public.my_mission_challenges()
RETURNS TABLE(
  slug text,
  period text,
  kind text,
  goal integer,
  starts_on date,
  ends_on date,
  reward_draws integer,
  joined boolean,
  progress integer,
  completed boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT ch.slug, ch.period, ch.kind, ch.goal, ch.starts_on, ch.ends_on, ch.reward_draws,
         EXISTS (
           SELECT 1 FROM public.mission_challenge_entries e
            WHERE e.slug = ch.slug AND e.profile_id = private.current_profile_id()
         ),
         private.mission_challenge_progress(private.current_profile_id(), ch.slug),
         EXISTS (
           SELECT 1 FROM public.mission_challenge_completions c
            WHERE c.slug = ch.slug AND c.profile_id = private.current_profile_id()
         )
    FROM public.mission_challenges ch
   WHERE private.mission_day(now()) BETWEEN ch.starts_on AND ch.ends_on
   ORDER BY ch.period = 'MONTH', ch.starts_on, ch.slug
$$;
REVOKE ALL ON FUNCTION public.my_mission_challenges() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_mission_challenges() TO uloggd_authenticated;

-- Joins a challenge that is running today in São Paulo. Joining twice is
-- joining once.
CREATE OR REPLACE FUNCTION public.join_mission_challenge(challenge_slug text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  me uuid := private.current_profile_id();
  today date := private.mission_day(now());
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.profile_moderation_state s
     WHERE s.profile_id = me AND (s.banned_until IS NULL OR s.banned_until > now())
  ) THEN
    RAISE EXCEPTION 'account suspended' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.mission_challenges c WHERE c.slug = challenge_slug) THEN
    RAISE EXCEPTION 'challenge not found' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.mission_challenges c
     WHERE c.slug = challenge_slug AND today BETWEEN c.starts_on AND c.ends_on
  ) THEN
    RAISE EXCEPTION 'That challenge is not running today.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.mission_challenge_entries (slug, profile_id)
  VALUES (challenge_slug, me)
  ON CONFLICT (profile_id, slug) DO NOTHING;
END
$$;
REVOKE ALL ON FUNCTION public.join_mission_challenge(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.join_mission_challenge(text) TO uloggd_authenticated;

-- Leaves a challenge, until it is completed: a completed one has paid or
-- will, and stays. Leaving one not joined changes nothing.
CREATE OR REPLACE FUNCTION public.leave_mission_challenge(challenge_slug text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  me uuid := private.current_profile_id();
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.mission_challenges c WHERE c.slug = challenge_slug) THEN
    RAISE EXCEPTION 'challenge not found' USING ERRCODE = 'P0002';
  END IF;
  PERFORM private.record_mission_reached(me);
  IF EXISTS (
    SELECT 1 FROM public.mission_challenge_completions c
     WHERE c.profile_id = me AND c.slug = challenge_slug
  ) THEN
    RAISE EXCEPTION 'A completed challenge stays.' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.mission_challenge_entries e
   WHERE e.profile_id = me AND e.slug = challenge_slug;
END
$$;
REVOKE ALL ON FUNCTION public.leave_mission_challenge(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.leave_mission_challenge(text) TO uloggd_authenticated;

-- Pays every reward the caller has reached and not been paid, one draw per
-- row at the level minerals' odds, and answers with what it paid. Asking
-- twice pays nothing the second time: the ledger's key holds one row per
-- draw, and a draw that lost a race to another claim is not rolled again
-- (re-rolling would let a caller retry a draw until it liked it). Refused
-- with the reason while the mineral rules do not trust the account yet;
-- what was reached waits for it.
CREATE OR REPLACE FUNCTION public.claim_mission_rewards()
RETURNS TABLE(reward_key text, draw integer, mineral public."MineralKind")
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
#variable_conflict use_column
DECLARE
  me uuid := private.current_profile_id();
  waiting text;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  SELECT w.reason INTO waiting FROM public.mission_reward_wait() w;
  IF waiting IS NOT NULL THEN
    RAISE EXCEPTION 'missions: %', waiting USING ERRCODE = '42501';
  END IF;
  PERFORM private.record_mission_reached(me);
  RETURN QUERY
  WITH slots AS (
    SELECT owed.reward_key AS owed_key, n AS owed_draw
      FROM private.mission_rewards_owed(me) owed
     CROSS JOIN LATERAL generate_series(1, owed.draws) AS n
  )
  INSERT INTO public.mission_rewards AS r (profile_id, reward_key, draw, mineral)
  SELECT me, s.owed_key, s.owed_draw, private.draw_mineral()
    FROM slots s
   WHERE NOT EXISTS (
     SELECT 1 FROM public.mission_rewards paid
      WHERE paid.profile_id = me AND paid.reward_key = s.owed_key AND paid.draw = s.owed_draw
   )
  ON CONFLICT ON CONSTRAINT mission_rewards_key DO NOTHING
  RETURNING r.reward_key, r.draw, r.mineral;
END
$$;
REVOKE ALL ON FUNCTION public.claim_mission_rewards() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_mission_rewards() TO uloggd_authenticated;

-- The read's settle, as 0156 wrote it, with the two new families recorded
-- again and, after the days, what the caller has reached written down. Same
-- signature and answer.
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

    SELECT array_agg(me), array_agg(private.mission_day(r.created_at)), array_agg(r.igdb_id::text)
      INTO owners, days, targets
      FROM public.reviews r
     WHERE r.profile_id = me AND r.created_at >= since
       AND char_length(trim(coalesce(r.content, ''))) >= private.mission_review_min_chars();
    IF owners IS NOT NULL THEN
      PERFORM private.record_missions('write_review', owners, days, targets);
    END IF;

    SELECT array_agg(me), array_agg(private.mission_day(s.created_at)), array_agg(s.igdb_id::text)
      INTO owners, days, targets
      FROM public.screenshots s
     WHERE s.profile_id = me AND s.created_at >= since AND s.deleted_at IS NULL;
    IF owners IS NOT NULL THEN
      PERFORM private.record_missions('share_shot', owners, days, targets);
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
  BEGIN
    PERFORM private.record_mission_reached(me);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'missions: what was reached could not be recorded (%: %)', SQLSTATE, SQLERRM;
  END;
  RETURN today;
END
$$;
REVOKE ALL ON FUNCTION public.settle_my_missions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.settle_my_missions() TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 6. Badges.
-- ---------------------------------------------------------------------------

ALTER TABLE public.badges DROP CONSTRAINT IF EXISTS badges_family_known;
ALTER TABLE public.badges ADD CONSTRAINT badges_family_known CHECK (family IN (
  'likes_received', 'review_likes', 'likes_given', 'followers', 'mutuals',
  'played', 'journeys', 'streak', 'hours', 'reviews', 'lists', 'tierlists',
  'bingo', 'awards', 'shots', 'clips', 'comments', 'minerals', 'studio',
  'tenure', 'early', 'weekly_challenges', 'monthly_challenges', 'mission_streak'
));

INSERT INTO public.badges (slug, family, threshold, "position") VALUES
  ('mission-streak-7', 'mission_streak', 7, 29),
  ('mission-streak-30', 'mission_streak', 30, 30),
  ('mission-streak-100', 'mission_streak', 100, 31),
  ('weekly-challenges-1', 'weekly_challenges', 1, 32),
  ('weekly-challenges-10', 'weekly_challenges', 10, 33),
  ('monthly-challenges-1', 'monthly_challenges', 1, 34),
  ('monthly-challenges-6', 'monthly_challenges', 6, 35),
  ('monthly-challenges-12', 'monthly_challenges', 12, 36)
ON CONFLICT (slug) DO UPDATE
  SET family = excluded.family,
      threshold = excluded.threshold,
      "position" = excluded."position";

-- The badges' evaluator, as 0147 wrote it, with the three families added.
CREATE OR REPLACE FUNCTION private.badge_events_sql(family text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT CASE family
    -- Likes other people gave the profile's reviews.
    WHEN 'likes_received' THEN $q$
      SELECT r.profile_id, r.profile_id::text AS grp, l.created_at AS ord, l.created_at AS at, 1 AS amount
        FROM public.reviews r
        JOIN public.content_likes l ON l.content_type = 'review' AND l.content_id = r.id
       WHERE l.profile_id <> r.profile_id
         AND ($1::uuid[] IS NULL OR r.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'review_likes' THEN $q$
      SELECT r.profile_id, r.id::text AS grp, l.created_at AS ord, l.created_at AS at, 1 AS amount
        FROM public.reviews r
        JOIN public.content_likes l ON l.content_type = 'review' AND l.content_id = r.id
       WHERE l.profile_id <> r.profile_id
         AND ($1::uuid[] IS NULL OR r.profile_id = ANY ($1::uuid[]))
    $q$
    -- Likes the profile gave other people's reviews and lists.
    WHEN 'likes_given' THEN $q$
      SELECT l.profile_id, l.profile_id::text AS grp, l.created_at AS ord, l.created_at AS at, 1 AS amount
        FROM public.content_likes l
        LEFT JOIN public.reviews r ON l.content_type = 'review' AND r.id = l.content_id
        LEFT JOIN public.game_lists g ON l.content_type = 'list' AND g.id = l.content_id
       WHERE l.content_type IN ('review', 'list')
         AND coalesce(r.profile_id, g.profile_id) <> l.profile_id
         AND ($1::uuid[] IS NULL OR l.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'followers' THEN $q$
      SELECT f.following_id AS profile_id, f.following_id::text AS grp, f.created_at AS ord, f.created_at AS at, 1 AS amount
        FROM public.follows f
       WHERE f.follower_id <> f.following_id
         AND ($1::uuid[] IS NULL OR f.following_id = ANY ($1::uuid[]))
    $q$
    -- A follow is mutual from the later of its two halves.
    WHEN 'mutuals' THEN $q$
      SELECT a.follower_id AS profile_id, a.follower_id::text AS grp,
             greatest(a.created_at, b.created_at) AS ord, greatest(a.created_at, b.created_at) AS at, 1 AS amount
        FROM public.follows a
        JOIN public.follows b ON b.follower_id = a.following_id AND b.following_id = a.follower_id
       WHERE a.follower_id <> a.following_id
         AND ($1::uuid[] IS NULL OR a.follower_id = ANY ($1::uuid[]))
    $q$
    -- The "Jogados" shelf, the COMPLETED status. A library row keeps only
    -- when it last changed, so the crossing is when it is seen.
    WHEN 'played' THEN $q$
      SELECT g.profile_id, g.profile_id::text AS grp, now() AS ord, now() AS at, 1 AS amount
        FROM public.user_games g
       WHERE g.status = 'COMPLETED'
         AND ($1::uuid[] IS NULL OR g.profile_id = ANY ($1::uuid[]))
    $q$
    -- Finished journeys (playthroughs); a journey keeps no time of its finish.
    WHEN 'journeys' THEN $q$
      SELECT j.profile_id, j.profile_id::text AS grp, now() AS ord, now() AS at, 1 AS amount
        FROM public.journeys j
       WHERE j.status = 'COMPLETED'
         AND ($1::uuid[] IS NULL OR j.profile_id = ANY ($1::uuid[]))
    $q$
    -- Days in a row with a session (its played_on; a session still running
    -- is not one yet). Each run of consecutive days is a grp; the 7th day
    -- of a run is reached when the last of its days got its first session.
    WHEN 'streak' THEN $q$
      SELECT run.profile_id, run.profile_id::text || ':' || run.island::text AS grp,
             run.day::timestamp with time zone AS ord,
             max(run.first_at) OVER (PARTITION BY run.profile_id, run.island ORDER BY run.day
                                     ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS at,
             1 AS amount
        FROM (
          SELECT played.profile_id, played.day, played.first_at,
                 played.day - (row_number() OVER (PARTITION BY played.profile_id ORDER BY played.day))::integer AS island
            FROM (
              SELECT d.profile_id, d.played_on AS day, min(d.created_at) AS first_at
                FROM public.diary_entries d
               WHERE d.open_since IS NULL
                 AND ($1::uuid[] IS NULL OR d.profile_id = ANY ($1::uuid[]))
               GROUP BY d.profile_id, d.played_on
            ) played
        ) run
    $q$
    -- Minutes logged in sessions, in the order they were logged.
    WHEN 'hours' THEN $q$
      SELECT d.profile_id, d.profile_id::text AS grp, d.created_at AS ord, d.created_at AS at, d.minutes AS amount
        FROM public.diary_entries d
       WHERE d.open_since IS NULL AND d.minutes > 0
         AND ($1::uuid[] IS NULL OR d.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'reviews' THEN $q$
      SELECT r.profile_id, r.profile_id::text AS grp, r.created_at AS ord, r.created_at AS at, 1 AS amount
        FROM public.reviews r
       WHERE ($1::uuid[] IS NULL OR r.profile_id = ANY ($1::uuid[]))
    $q$
    -- Lists of each kind, drafts not yet.
    WHEN 'lists' THEN $q$
      SELECT g.profile_id, g.profile_id::text AS grp, g.created_at AS ord, g.created_at AS at, 1 AS amount
        FROM public.game_lists g
       WHERE g.kind = 'COLLECTION' AND NOT g.draft
         AND ($1::uuid[] IS NULL OR g.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'tierlists' THEN $q$
      SELECT g.profile_id, g.profile_id::text AS grp, g.created_at AS ord, g.created_at AS at, 1 AS amount
        FROM public.game_lists g
       WHERE g.kind = 'TIERLIST' AND NOT g.draft
         AND ($1::uuid[] IS NULL OR g.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'bingo' THEN $q$
      SELECT g.profile_id, g.profile_id::text AS grp, g.created_at AS ord, g.created_at AS at, 1 AS amount
        FROM public.game_lists g
       WHERE g.kind = 'BINGO' AND NOT g.draft
         AND ($1::uuid[] IS NULL OR g.profile_id = ANY ($1::uuid[]))
    $q$
    -- Published editions; an edition keeps no time of its publication.
    WHEN 'awards' THEN $q$
      SELECT a.profile_id, a.profile_id::text AS grp, now() AS ord, now() AS at, 1 AS amount
        FROM public.game_awards a
       WHERE a.status = 'PUBLISHED'
         AND ($1::uuid[] IS NULL OR a.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'shots' THEN $q$
      SELECT s.profile_id, s.profile_id::text AS grp, s.created_at AS ord, s.created_at AS at, 1 AS amount
        FROM public.screenshots s
       WHERE s.media_kind = 'image' AND s.deleted_at IS NULL
         AND ($1::uuid[] IS NULL OR s.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'clips' THEN $q$
      SELECT s.profile_id, s.profile_id::text AS grp, s.created_at AS ord, s.created_at AS at, 1 AS amount
        FROM public.screenshots s
       WHERE s.media_kind = 'video' AND s.deleted_at IS NULL
         AND ($1::uuid[] IS NULL OR s.profile_id = ANY ($1::uuid[]))
    $q$
    -- Comments under posts and on profile walls, still standing.
    WHEN 'comments' THEN $q$
      SELECT c.author_id AS profile_id, c.author_id::text AS grp, c.created_at AS ord, c.created_at AS at, 1 AS amount
        FROM public.content_comments c
       WHERE c.deleted_at IS NULL AND NOT c.removed_by_staff
         AND ($1::uuid[] IS NULL OR c.author_id = ANY ($1::uuid[]))
      UNION ALL
      SELECT c.author_id, c.author_id::text, c.created_at, c.created_at, 1
        FROM public.profile_comments c
       WHERE c.deleted_at IS NULL AND NOT c.removed_by_staff
         AND ($1::uuid[] IS NULL OR c.author_id = ANY ($1::uuid[]))
    $q$
    WHEN 'minerals' THEN $q$
      SELECT t.sender_id AS profile_id, t.sender_id::text AS grp, t.created_at AS ord, t.created_at AS at, 1 AS amount
        FROM public.mineral_transfers t
       WHERE t.recipient_id <> t.sender_id
         AND ($1::uuid[] IS NULL OR t.sender_id = ANY ($1::uuid[]))
    $q$
    -- A Profile Studio layout published; published_at is the latest
    -- publication, not the first, so the crossing is when it is seen.
    WHEN 'studio' THEN $q$
      SELECT pl.profile_id, pl.profile_id::text AS grp, now() AS ord, now() AS at, 1 AS amount
        FROM public.profile_layouts pl
       WHERE pl.published IS NOT NULL
         AND ($1::uuid[] IS NULL OR pl.profile_id = ANY ($1::uuid[]))
    $q$
    -- Missões (0158): challenges completed, by period, and the mission
    -- streak's marks. A mark's row carries the mark as its amount in a group
    -- of its own, so reaching 30 crosses the 7 too.
    WHEN 'weekly_challenges' THEN $q$
      SELECT c.profile_id, c.profile_id::text AS grp, c.completed_at AS ord, c.completed_at AS at, 1 AS amount
        FROM public.mission_challenge_completions c
        JOIN public.mission_challenges ch ON ch.slug = c.slug
       WHERE ch.period = 'WEEK'
         AND ($1::uuid[] IS NULL OR c.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'monthly_challenges' THEN $q$
      SELECT c.profile_id, c.profile_id::text AS grp, c.completed_at AS ord, c.completed_at AS at, 1 AS amount
        FROM public.mission_challenge_completions c
        JOIN public.mission_challenges ch ON ch.slug = c.slug
       WHERE ch.period = 'MONTH'
         AND ($1::uuid[] IS NULL OR c.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'mission_streak' THEN $q$
      SELECT m.profile_id, m.mark::text AS grp, m.reached_at AS ord, m.reached_at AS at, m.mark AS amount
        FROM public.mission_streak_marks m
       WHERE ($1::uuid[] IS NULL OR m.profile_id = ANY ($1::uuid[]))
    $q$
  END
$$;
REVOKE ALL ON FUNCTION private.badge_events_sql(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION private.badges_after_mission_reached()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  owners uuid[];
  family text;
BEGIN
  SELECT array_agg(DISTINCT c.profile_id) INTO owners FROM changed c;
  IF owners IS NOT NULL THEN
    FOREACH family IN ARRAY TG_ARGV LOOP
      PERFORM private.award_badges_quietly(family, owners);
    END LOOP;
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.badges_after_mission_reached() FROM PUBLIC;

DROP TRIGGER IF EXISTS badges_after_insert ON public.mission_challenge_completions;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.mission_challenge_completions
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_mission_reached('weekly_challenges', 'monthly_challenges');

DROP TRIGGER IF EXISTS badges_after_insert ON public.mission_streak_marks;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.mission_streak_marks
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_mission_reached('mission_streak');
