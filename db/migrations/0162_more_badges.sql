-- More badges: a ladder in every family, from an easy first step to a
-- long-term goal, and four new families. The design is
-- docs/architecture/badges.md, which this file extends.
--
--  1. New tiers in the families 0147 and 0158 created (likes received, one
--     review's likes, likes given, followers, mutual follows, games played,
--     journeys, days in a row, hours, reviews, lists, tier lists, bingo
--     cards, awards, shots, clips, comments, minerals sent, the mission
--     streak, weekly and monthly challenges), and every badge renumbered so
--     a family's ladder sits together in the catalogue's order.
--  2. Four families, each counted from rows the product database already
--     holds and nobody can pile up in an afternoon:
--     - collabs: the different people whose lists somebody collaborates on
--       (public.list_collaborators, 0113, 0155, 0159), each counted once,
--       at the first collaboration with them. Somebody else has to invite;
--       several lists of one owner count as one person.
--     - ratings: games rated in the library (user_games.quick_rating). They
--       say how big a library is, as the played games badges do, so they
--       are read under the library's visibility too (the "rated-" slugs).
--     - active_months: the calendar months, in São Paulo, in which somebody
--       finished a session or wrote a review, by when the row was written
--       (created_at), never by a date the person types. Twelve of them take
--       a year of real time.
--     - perfect_days: days with all three daily missions done
--       (mission_days.complete), one a day at most.
--  3. awards now counts the different years of the published editions:
--     awards-1 is unchanged, and five editions of one year are not five.
--  4. The mission streak gets a 365-day mark (mission_streak_marks), which
--     pays one draw like the others (missions.md) and awards
--     mission-streak-365.
--  5. Cheaper triggers on the library: user_games evaluates the played
--     games only for rows that are COMPLETED and the ratings only for rated
--     rows, instead of every family for every write.
--
-- earned_at keeps 0147's meaning: the moment the threshold was crossed
-- where the rows still say it, otherwise when it was first seen to be met.
-- New here: collabs (the first collaboration with the nth person) and
-- active_months (the first row of the nth month) are exact; ratings and
-- perfect_days are "when seen" (a library row keeps only its last change,
-- and mission_days.updated_at moves on every write of the day); awards,
-- as before, when seen.
--
-- The build running before this one keeps working: it draws only the slugs
-- its own catalogue knows (badgeEntries drops the others), so new badges
-- simply do not appear on its pages, and its API answers carry them as
-- slugs. It never reads badges.position. The missions page draws any
-- streak mark it is owed, 365 included.
--
-- Locks. The backfill of the families that already existed is the long
-- part (badges.md has its timings), so it runs first, holding nothing but
-- the rows it writes: badges and profile_badges stay readable and every
-- write that counts goes on. Then, with the 100 ms retry of 0156 and 0158:
-- ACCESS EXCLUSIVE on badges (its family check), profile_badges (its read
-- policy) and mission_streak_marks (its mark check), SHARE ROW EXCLUSIVE
-- on user_games, diary_entries, reviews, list_collaborators and
-- mission_days for their triggers, held to the end, through the new
-- families' backfill. A badge trigger reads public.badges, so a write that
-- counts toward a badge waits for that short last part. A write whose
-- trigger reaches a badge row the first backfill wrote waits for this file
-- to commit while holding its read of public.badges; the retry outlasts the
-- 8 s statement timeout such a request runs under, so the file still
-- commits.
--
-- Safe to run twice: CREATE OR REPLACE, DROP ... IF EXISTS, catalogue rows
-- upserted, the backfill inserting only what is missing.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. The catalogue: new tiers of the existing families.
-- ---------------------------------------------------------------------------

-- Every badge of the families that already exist, old and new, renumbered
-- into the catalogue's order (the build's BADGES, held to these rows by
-- badge-catalogue.test.mts); the four new families take the positions
-- left free, in section 4.
INSERT INTO public.badges (slug, family, threshold, "position") VALUES
  ('likes-received-1', 'likes_received', 1, 1),
  ('likes-received-10', 'likes_received', 10, 2),
  ('likes-received-100', 'likes_received', 100, 3),
  ('likes-received-500', 'likes_received', 500, 4),
  ('review-liked-10', 'review_likes', 10, 5),
  ('review-liked-25', 'review_likes', 25, 6),
  ('review-liked-50', 'review_likes', 50, 7),
  ('likes-given-10', 'likes_given', 10, 8),
  ('likes-given-50', 'likes_given', 50, 9),
  ('likes-given-250', 'likes_given', 250, 10),
  ('followers-3', 'followers', 3, 11),
  ('followers-10', 'followers', 10, 12),
  ('followers-25', 'followers', 25, 13),
  ('followers-100', 'followers', 100, 14),
  ('followers-250', 'followers', 250, 15),
  ('followers-500', 'followers', 500, 16),
  ('followers-1000', 'followers', 1000, 17),
  ('mutuals-3', 'mutuals', 3, 18),
  ('mutuals-10', 'mutuals', 10, 19),
  ('mutuals-50', 'mutuals', 50, 20),
  ('played-1', 'played', 1, 24),
  ('played-10', 'played', 10, 25),
  ('played-25', 'played', 25, 26),
  ('played-50', 'played', 50, 27),
  ('played-100', 'played', 100, 28),
  ('played-250', 'played', 250, 29),
  ('played-500', 'played', 500, 30),
  ('played-1000', 'played', 1000, 31),
  ('journeys-1', 'journeys', 1, 35),
  ('journeys-5', 'journeys', 5, 36),
  ('journeys-25', 'journeys', 25, 37),
  ('journeys-100', 'journeys', 100, 38),
  ('streak-3', 'streak', 3, 39),
  ('streak-7', 'streak', 7, 40),
  ('streak-30', 'streak', 30, 41),
  ('streak-100', 'streak', 100, 42),
  ('hours-10', 'hours', 600, 43),
  ('hours-100', 'hours', 6000, 44),
  ('hours-500', 'hours', 30000, 45),
  ('hours-1000', 'hours', 60000, 46),
  ('hours-2500', 'hours', 150000, 47),
  ('reviews-1', 'reviews', 1, 51),
  ('reviews-5', 'reviews', 5, 52),
  ('reviews-25', 'reviews', 25, 53),
  ('reviews-100', 'reviews', 100, 54),
  ('reviews-250', 'reviews', 250, 55),
  ('lists-1', 'lists', 1, 56),
  ('lists-5', 'lists', 5, 57),
  ('lists-25', 'lists', 25, 58),
  ('tierlists-1', 'tierlists', 1, 59),
  ('tierlists-3', 'tierlists', 3, 60),
  ('tierlists-10', 'tierlists', 10, 61),
  ('bingo-1', 'bingo', 1, 62),
  ('bingo-5', 'bingo', 5, 63),
  ('awards-1', 'awards', 1, 64),
  ('awards-3', 'awards', 3, 65),
  ('awards-5', 'awards', 5, 66),
  ('shots-1', 'shots', 1, 67),
  ('shots-25', 'shots', 25, 68),
  ('shots-100', 'shots', 100, 69),
  ('shots-500', 'shots', 500, 70),
  ('clips-1', 'clips', 1, 71),
  ('clips-5', 'clips', 5, 72),
  ('clips-25', 'clips', 25, 73),
  ('clips-100', 'clips', 100, 74),
  ('comments-1', 'comments', 1, 75),
  ('comments-10', 'comments', 10, 76),
  ('comments-50', 'comments', 50, 77),
  ('comments-250', 'comments', 250, 78),
  ('comments-1000', 'comments', 1000, 79),
  ('minerals-5', 'minerals', 5, 80),
  ('minerals-25', 'minerals', 25, 81),
  ('minerals-100', 'minerals', 100, 82),
  ('studio-1', 'studio', 1, 83),
  ('member-1', 'tenure', 1, 84),
  ('member-2', 'tenure', 2, 85),
  ('member-3', 'tenure', 3, 86),
  ('early-member', 'early', 1, 87),
  ('mission-streak-7', 'mission_streak', 7, 88),
  ('mission-streak-30', 'mission_streak', 30, 89),
  ('mission-streak-100', 'mission_streak', 100, 90),
  ('mission-streak-365', 'mission_streak', 365, 91),
  ('weekly-challenges-1', 'weekly_challenges', 1, 95),
  ('weekly-challenges-10', 'weekly_challenges', 10, 96),
  ('weekly-challenges-25', 'weekly_challenges', 25, 97),
  ('weekly-challenges-52', 'weekly_challenges', 52, 98),
  ('monthly-challenges-1', 'monthly_challenges', 1, 99),
  ('monthly-challenges-6', 'monthly_challenges', 6, 100),
  ('monthly-challenges-12', 'monthly_challenges', 12, 101),
  ('monthly-challenges-24', 'monthly_challenges', 24, 102)
ON CONFLICT (slug) DO UPDATE
  SET family = excluded.family,
      threshold = excluded.threshold,
      "position" = excluded."position";

-- ---------------------------------------------------------------------------
-- 2. What each family counts, the 365-day mark, the trigger functions.
-- ---------------------------------------------------------------------------

-- The badges' evaluator, as 0158 left it, with awards counted by year and
-- the four new families.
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
    -- The different people whose lists the profile collaborates on, each
    -- from the first collaboration with them (accepted_at; created_at for
    -- the collaborations made before invitations existed). An owner is
    -- never their own list's collaborator, but the join says so anyway.
    WHEN 'collabs' THEN $q$
      SELECT c.profile_id, c.profile_id::text AS grp,
             min(coalesce(c.accepted_at, c.created_at)) AS ord,
             min(coalesce(c.accepted_at, c.created_at)) AS at, 1 AS amount
        FROM public.list_collaborators c
        JOIN public.game_lists l ON l.id = c.list_id
       WHERE l.profile_id <> c.profile_id
         AND ($1::uuid[] IS NULL OR c.profile_id = ANY ($1::uuid[]))
       GROUP BY c.profile_id, l.profile_id
    $q$
    -- The "Jogados" shelf, the COMPLETED status. A library row keeps only
    -- when it last changed, so the crossing is when it is seen.
    WHEN 'played' THEN $q$
      SELECT g.profile_id, g.profile_id::text AS grp, now() AS ord, now() AS at, 1 AS amount
        FROM public.user_games g
       WHERE g.status = 'COMPLETED'
         AND ($1::uuid[] IS NULL OR g.profile_id = ANY ($1::uuid[]))
    $q$
    -- Games rated in the library; when seen, as the played games.
    WHEN 'ratings' THEN $q$
      SELECT g.profile_id, g.profile_id::text AS grp, now() AS ord, now() AS at, 1 AS amount
        FROM public.user_games g
       WHERE g.quick_rating IS NOT NULL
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
    -- Months (São Paulo's calendar, the site's day) with a finished session
    -- or a review, by when the row was written: a played_on typed for last
    -- year does not make last year active. Each month counts from its
    -- first row.
    WHEN 'active_months' THEN $q$
      SELECT m.profile_id, m.profile_id::text AS grp, min(m.at) AS ord, min(m.at) AS at, 1 AS amount
        FROM (
          SELECT d.profile_id, d.created_at AS at
            FROM public.diary_entries d
           WHERE d.open_since IS NULL
             AND ($1::uuid[] IS NULL OR d.profile_id = ANY ($1::uuid[]))
          UNION ALL
          SELECT r.profile_id, r.created_at
            FROM public.reviews r
           WHERE ($1::uuid[] IS NULL OR r.profile_id = ANY ($1::uuid[]))
        ) m
       GROUP BY m.profile_id, date_trunc('month', m.at AT TIME ZONE 'America/Sao_Paulo')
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
    -- The different years of the published editions; an edition keeps no
    -- time of its publication. A second edition of one year (personal and
    -- predictions, say) is not a second year.
    WHEN 'awards' THEN $q$
      SELECT a.profile_id, a.profile_id::text AS grp, now() AS ord, now() AS at, 1 AS amount
        FROM (
          SELECT DISTINCT g.profile_id, g.year
            FROM public.game_awards g
           WHERE g.status = 'PUBLISHED'
             AND ($1::uuid[] IS NULL OR g.profile_id = ANY ($1::uuid[]))
        ) a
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
    -- Days with all three daily missions done. mission_days.updated_at
    -- moves on every write of the day, so the crossing is when it is seen.
    WHEN 'perfect_days' THEN $q$
      SELECT d.profile_id, d.profile_id::text AS grp, d.day::timestamp with time zone AS ord, now() AS at, 1 AS amount
        FROM public.mission_days d
       WHERE d.complete
         AND ($1::uuid[] IS NULL OR d.profile_id = ANY ($1::uuid[]))
    $q$
  END
$$;
REVOKE ALL ON FUNCTION private.badge_events_sql(text) FROM PUBLIC;

-- As 0158 wrote it, with the 365-day mark.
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
  SELECT target, mark FROM unnest(ARRAY[7, 30, 100, 365]) AS mark WHERE mark <= coalesce(longest, 0)
  ON CONFLICT (profile_id, mark) DO NOTHING;
  GET DIAGNOSTICS more = ROW_COUNT;
  RETURN added + more;
END
$$;
REVOKE ALL ON FUNCTION private.record_mission_reached(uuid) FROM PUBLIC;

-- The library: the played games only for rows that are COMPLETED, the
-- ratings only for rated rows. Wishlisting, a new cover or a status that
-- is not COMPLETED cannot cross either, so they count nothing.
CREATE OR REPLACE FUNCTION private.badges_after_library()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  completed uuid[];
  rated uuid[];
BEGIN
  SELECT array_agg(DISTINCT c.profile_id) FILTER (WHERE c.status = 'COMPLETED'),
         array_agg(DISTINCT c.profile_id) FILTER (WHERE c.quick_rating IS NOT NULL)
    INTO completed, rated
    FROM changed c;
  IF completed IS NOT NULL THEN
    PERFORM private.award_badges_quietly('played', completed);
  END IF;
  IF rated IS NOT NULL THEN
    PERFORM private.award_badges_quietly('ratings', rated);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.badges_after_library() FROM PUBLIC;

-- A collaboration on somebody else's list.
CREATE OR REPLACE FUNCTION private.badges_after_collaboration()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  collaborators uuid[];
BEGIN
  SELECT array_agg(DISTINCT c.profile_id) INTO collaborators
    FROM changed c
    JOIN public.game_lists l ON l.id = c.list_id
   WHERE l.profile_id <> c.profile_id;
  IF collaborators IS NOT NULL THEN
    PERFORM private.award_badges_quietly('collabs', collaborators);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.badges_after_collaboration() FROM PUBLIC;

-- A day that has just become complete. mission_days is written again on
-- every mission recorded that day; a day that was complete already counts
-- nothing new, so an update looks at the rows as they were.
CREATE OR REPLACE FUNCTION private.badges_after_mission_day()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  owners uuid[];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT array_agg(DISTINCT c.profile_id) INTO owners
      FROM changed c
     WHERE c.complete
       AND NOT EXISTS (
         SELECT 1 FROM previous p
          WHERE p.profile_id = c.profile_id AND p.day = c.day AND p.complete
       );
  ELSE
    SELECT array_agg(DISTINCT c.profile_id) INTO owners
      FROM changed c
     WHERE c.complete;
  END IF;
  IF owners IS NOT NULL THEN
    PERFORM private.award_badges_quietly('perfect_days', owners);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.badges_after_mission_day() FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 3. Backfill of the existing families, before the locks.
-- ---------------------------------------------------------------------------

-- Every family that already existed and has a new badge, over everybody,
-- with the function the triggers use: one set-based statement per family.
-- It runs before any lock this file takes beyond row locks, so a like or
-- a session written meanwhile is not held up by it (badges.md has its
-- timings).
DO $backfill$
DECLARE
  family_name text;
BEGIN
  FOR family_name IN
    SELECT DISTINCT b.family FROM public.badges b
     WHERE b.family NOT IN ('studio', 'tenure', 'early')
     ORDER BY 1
  LOOP
    PERFORM private.award_badges(family_name, NULL);
  END LOOP;
END
$backfill$;

-- ---------------------------------------------------------------------------
-- 4. The locked part: checks, the new families, the read policy, triggers.
-- ---------------------------------------------------------------------------

-- Taken with the 100 ms retry of 0156 and 0158, held to the end.
DO $locks$
DECLARE
  attempt integer := 0;
  runner_timeout text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '100ms', true);
  LOOP
    BEGIN
      LOCK TABLE public.badges, public.profile_badges, public.mission_streak_marks
        IN ACCESS EXCLUSIVE MODE;
      LOCK TABLE public.user_games, public.diary_entries, public.reviews,
                 public.list_collaborators, public.mission_days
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

ALTER TABLE public.badges DROP CONSTRAINT IF EXISTS badges_family_known;
ALTER TABLE public.badges ADD CONSTRAINT badges_family_known CHECK (family IN (
  'likes_received', 'review_likes', 'likes_given', 'followers', 'mutuals',
  'played', 'journeys', 'streak', 'hours', 'reviews', 'lists', 'tierlists',
  'bingo', 'awards', 'shots', 'clips', 'comments', 'minerals', 'studio',
  'tenure', 'early', 'weekly_challenges', 'monthly_challenges', 'mission_streak',
  'collabs', 'ratings', 'active_months', 'perfect_days'
));

INSERT INTO public.badges (slug, family, threshold, "position") VALUES
  ('collabs-1', 'collabs', 1, 21),
  ('collabs-3', 'collabs', 3, 22),
  ('collabs-10', 'collabs', 10, 23),
  ('rated-10', 'ratings', 10, 32),
  ('rated-100', 'ratings', 100, 33),
  ('rated-500', 'ratings', 500, 34),
  ('active-months-6', 'active_months', 6, 48),
  ('active-months-12', 'active_months', 12, 49),
  ('active-months-24', 'active_months', 24, 50),
  ('perfect-days-1', 'perfect_days', 1, 92),
  ('perfect-days-25', 'perfect_days', 25, 93),
  ('perfect-days-100', 'perfect_days', 100, 94)
ON CONFLICT (slug) DO UPDATE
  SET family = excluded.family,
      threshold = excluded.threshold,
      "position" = excluded."position";

-- The rated-games badges say how big a library is, as the played games
-- ones do: read under the library's visibility too.
ALTER POLICY profile_badges_visible_read ON public.profile_badges
  USING (
    profile_id = (SELECT private.current_profile_id())
    OR (SELECT private.is_moderator())
    OR (
      hidden_at IS NULL
      AND public.profile_visible(profile_id)
      AND NOT public.author_hidden_from_viewer(profile_id)
      AND (
        (slug NOT LIKE 'played-%' AND slug NOT LIKE 'rated-%')
        OR private.library_visible_to_viewer(profile_id)
      )
    )
  );

ALTER TABLE public.mission_streak_marks DROP CONSTRAINT IF EXISTS mission_streak_marks_known;
ALTER TABLE public.mission_streak_marks ADD CONSTRAINT mission_streak_marks_known
  CHECK (mark IN (7, 30, 100, 365));
COMMENT ON TABLE public.mission_streak_marks IS 'A mission streak length reached (7, 30, 100, 365 days), the first time settle_my_missions saw it. Never deleted; pays one draw and counts toward the streak badges.';

DROP TRIGGER IF EXISTS badges_after_insert ON public.user_games;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.user_games
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_library();
DROP TRIGGER IF EXISTS badges_after_update ON public.user_games;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.user_games
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_library();

DROP TRIGGER IF EXISTS badges_after_insert ON public.diary_entries;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.diary_entries
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('streak', 'hours', 'active_months');
-- An open session becomes one when it is stopped, which is an update.
DROP TRIGGER IF EXISTS badges_after_update ON public.diary_entries;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.diary_entries
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('streak', 'hours', 'active_months');

DROP TRIGGER IF EXISTS badges_after_insert ON public.reviews;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.reviews
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('reviews', 'active_months');

DROP TRIGGER IF EXISTS badges_after_insert ON public.list_collaborators;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.list_collaborators
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_collaboration();

DROP TRIGGER IF EXISTS badges_after_insert ON public.mission_days;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.mission_days
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_mission_day();
DROP TRIGGER IF EXISTS badges_after_update ON public.mission_days;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.mission_days
  REFERENCING OLD TABLE AS previous NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_mission_day();

-- The four new families, over everybody.
DO $backfill$
DECLARE
  family_name text;
BEGIN
  FOREACH family_name IN ARRAY ARRAY['active_months', 'collabs', 'perfect_days', 'ratings'] LOOP
    PERFORM private.award_badges(family_name, NULL);
  END LOOP;
END
$backfill$;
