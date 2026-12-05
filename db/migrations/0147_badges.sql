-- Badges: marks a profile earns from what its owner does on the site (likes
-- their reviews received, followers, games played, sessions logged, lists,
-- shots and clips, comments, minerals sent, a published Profile Studio
-- layout, time as a member), shown on the profile and on
-- /u/<username>/badges. The design is docs/architecture/badges.md.
--
--  1. public.badges: the catalogue, one row per badge: its slug, the family
--     of rule that awards it and the threshold. The names, the rules in
--     words and the art are the build's (src/features/badges); the
--     database knows only what it must count.
--  2. public.profile_badges: who earned what and when, one row per profile
--     and badge. earned_at is the moment the threshold was crossed where the
--     rows that count still say it (the 10th like's time, the 25th review's,
--     the day a mutual follow became mutual), and otherwise the moment the
--     badge was first seen to be met (the backfill, or the statement that
--     crossed it). Nothing ever deletes one: a like taken back does not take
--     a badge away. Moderation can hide one (hidden_at), which takes it off
--     the profile for everybody but its owner and the moderators.
--  3. Awarding, inside the database so every replica agrees and nothing runs
--     twice: AFTER ... FOR EACH STATEMENT triggers with transition tables on
--     the rows each family counts call private.award_badges for the
--     profiles that statement touched, which first drops every profile that
--     already holds the whole family (the common case once earned, an index
--     lookup) and then counts. A badge is inserted ON CONFLICT DO NOTHING
--     under the (profile_id, slug) key, so two transactions crossing the
--     same threshold at once cannot hold it twice. Statement level, so an
--     import of 500 games counts once, not 500 times.
--  4. Time: a member's 1st, 2nd and 3rd anniversaries and the early-member
--     badge (joined before 2027 in Brazil) need no event. Their earned_at is
--     exact whenever the row is written (created_at plus the years, or
--     created_at), so they are written when first needed:
--     public.claim_time_badges(target), which the badge read calls first,
--     and every evaluation of a profile. No worker, no lease.
--  5. Reads: a badge is read under the profile's own rules
--     (public.profile_visible, blocks either way, suspension), the played
--     games ones also under the library's visibility, since they say how
--     big a library is. public.badge_holders() counts the members holding
--     each badge (a number, nothing about anybody); public.badge_progress()
--     is the caller's own progress toward every badge.
--  6. Backfill: every family evaluated for everybody at the end of this
--     file, with the same function the triggers use.
--
-- Notifications are not written here: a "badge earned" notification needs
-- its kind known to the notification centre and to push first.
--
-- The build running before this one keeps working: it never reads the new
-- tables or calls the new functions, and the triggers add rows only to
-- public.profile_badges. A write the old build makes still fires them.
--
-- Locks: SHARE ROW EXCLUSIVE on each table that gets a trigger, briefly, as
-- CREATE TRIGGER takes it. The backfill reads every counted table once per
-- family; at today's size that is well under a second.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, triggers and
-- policies dropped and created again, catalogue rows upserted, the backfill
-- inserting only what is missing.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. The catalogue.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.badges (
  slug text NOT NULL,
  family text NOT NULL,
  -- In the family's own unit: a count, minutes for hours of play, years
  -- for an anniversary.
  threshold integer NOT NULL,
  "position" integer NOT NULL,
  CONSTRAINT badges_pkey PRIMARY KEY (slug),
  CONSTRAINT badges_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 40),
  CONSTRAINT badges_family_known CHECK (family IN (
    'likes_received', 'review_likes', 'likes_given', 'followers', 'mutuals',
    'played', 'journeys', 'streak', 'hours', 'reviews', 'lists', 'tierlists',
    'bingo', 'awards', 'shots', 'clips', 'comments', 'minerals', 'studio',
    'tenure', 'early'
  )),
  CONSTRAINT badges_threshold_positive CHECK (threshold >= 1)
);

COMMENT ON TABLE public.badges IS 'The badge catalogue: what each badge counts (family) and how many it takes (threshold). Names, rules in words and art live in the build (src/features/badges).';

INSERT INTO public.badges (slug, family, threshold, "position") VALUES
  ('likes-received-10', 'likes_received', 10, 1),
  ('likes-received-100', 'likes_received', 100, 2),
  ('review-liked-10', 'review_likes', 10, 3),
  ('likes-given-50', 'likes_given', 50, 4),
  ('followers-3', 'followers', 3, 5),
  ('followers-25', 'followers', 25, 6),
  ('followers-100', 'followers', 100, 7),
  ('mutuals-3', 'mutuals', 3, 8),
  ('played-10', 'played', 10, 9),
  ('played-50', 'played', 50, 10),
  ('played-250', 'played', 250, 11),
  ('journeys-25', 'journeys', 25, 12),
  ('streak-7', 'streak', 7, 13),
  ('hours-100', 'hours', 6000, 14),
  ('reviews-25', 'reviews', 25, 15),
  ('lists-5', 'lists', 5, 16),
  ('tierlists-3', 'tierlists', 3, 17),
  ('bingo-1', 'bingo', 1, 18),
  ('awards-1', 'awards', 1, 19),
  ('shots-25', 'shots', 25, 20),
  ('clips-5', 'clips', 5, 21),
  ('comments-50', 'comments', 50, 22),
  ('minerals-5', 'minerals', 5, 23),
  ('studio-1', 'studio', 1, 24),
  ('member-1', 'tenure', 1, 25),
  ('member-2', 'tenure', 2, 26),
  ('member-3', 'tenure', 3, 27),
  ('early-member', 'early', 1, 28)
ON CONFLICT (slug) DO UPDATE
  SET family = excluded.family,
      threshold = excluded.threshold,
      "position" = excluded."position";

ALTER TABLE public.badges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS badges_public_read ON public.badges;
CREATE POLICY badges_public_read ON public.badges
  FOR SELECT TO uloggd_anon, uloggd_authenticated
  USING (true);

REVOKE ALL ON TABLE public.badges FROM PUBLIC, uloggd_anon, uloggd_authenticated;
GRANT SELECT ON TABLE public.badges TO uloggd_anon, uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 2. What each profile earned.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.profile_badges (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  profile_id uuid NOT NULL,
  slug text NOT NULL,
  earned_at timestamp with time zone NOT NULL,
  -- When the row was written: the backfill's time for what was earned
  -- before badges existed, beside the earned_at it derived.
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  hidden_at timestamp with time zone,
  hidden_by uuid,
  CONSTRAINT profile_badges_pkey PRIMARY KEY (id),
  CONSTRAINT profile_badges_profile_slug_key UNIQUE (profile_id, slug),
  CONSTRAINT profile_badges_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT profile_badges_slug_fkey FOREIGN KEY (slug)
    REFERENCES public.badges(slug) ON UPDATE CASCADE,
  CONSTRAINT profile_badges_hidden_by_fkey FOREIGN KEY (hidden_by)
    REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT profile_badges_hidden_pair CHECK (hidden_at IS NOT NULL OR hidden_by IS NULL)
);

COMMENT ON TABLE public.profile_badges IS 'Badges a profile earned. Written only by the awarding functions (never by a request), never deleted automatically; moderation can hide one (hidden_at).';

-- A profile's badges newest first; the members holding a badge.
CREATE INDEX IF NOT EXISTS profile_badges_profile_earned_idx
  ON public.profile_badges USING btree (profile_id, earned_at DESC);
CREATE INDEX IF NOT EXISTS profile_badges_slug_idx
  ON public.profile_badges USING btree (slug) WHERE hidden_at IS NULL;

-- Whether the reader may see somebody's library, as user_games_visible_read
-- decides it, for the badges that say how big a library is.
CREATE OR REPLACE FUNCTION private.library_visible_to_viewer(owner uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT owner = private.current_profile_id()
      OR (
        NOT public.viewer_blocked_with(owner)
        AND EXISTS (
          SELECT 1 FROM public.profiles p
           WHERE p.id = owner
             AND (
               p.library_visibility = 'PUBLIC'
               OR (
                 p.library_visibility = 'FOLLOWERS'
                 AND EXISTS (
                   SELECT 1 FROM public.follows f
                    WHERE f.following_id = p.id
                      AND f.follower_id = private.current_profile_id()
                 )
               )
             )
        )
      )
$$;
REVOKE ALL ON FUNCTION private.library_visible_to_viewer(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.library_visible_to_viewer(uuid) TO uloggd_anon, uloggd_authenticated;

ALTER TABLE public.profile_badges ENABLE ROW LEVEL SECURITY;

-- The owner reads all of theirs, hidden ones too (the page says moderation
-- hid it); a moderator reads every one; anybody else reads what is not
-- hidden on a profile they may see, and the played games badges only when
-- they may also see the library.
DROP POLICY IF EXISTS profile_badges_visible_read ON public.profile_badges;
CREATE POLICY profile_badges_visible_read ON public.profile_badges
  FOR SELECT TO uloggd_anon, uloggd_authenticated
  USING (
    profile_id = (SELECT private.current_profile_id())
    OR (SELECT private.is_moderator())
    OR (
      hidden_at IS NULL
      AND public.profile_visible(profile_id)
      AND NOT public.author_hidden_from_viewer(profile_id)
      AND (slug NOT LIKE 'played-%' OR private.library_visible_to_viewer(profile_id))
    )
  );

-- Nobody writes a badge through a request: the awarding functions below
-- are the only writers, and they run as the table's owner.
REVOKE ALL ON TABLE public.profile_badges FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.profile_badges TO uloggd_anon, uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 3. Awarding.
-- ---------------------------------------------------------------------------

-- What each family counts, as rows (profile_id, grp, ord, at, amount): a
-- badge of the family is crossed at the row where the running sum of
-- amount, per profile and grp in ord order, first reaches its threshold,
-- and at is when that happened. $1 is the profiles to look at (uuid[]), or
-- null for everybody. grp is the profile itself except for one review's
-- likes (the review) and a streak (the run of days).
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
  END
$$;
REVOKE ALL ON FUNCTION private.badge_events_sql(text) FROM PUBLIC;

-- The anniversaries and the early-member badge, whose earned_at is exact
-- whenever they are written. Null profiles is everybody.
CREATE OR REPLACE FUNCTION private.award_time_badges(profiles uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  added integer;
  more integer;
BEGIN
  INSERT INTO public.profile_badges (profile_id, slug, earned_at)
  SELECT p.id, b.slug, p.created_at + make_interval(years => b.threshold)
    FROM public.profiles p
    JOIN public.badges b ON b.family = 'tenure'
   WHERE p.created_at + make_interval(years => b.threshold) <= now()
     AND (profiles IS NULL OR p.id = ANY (profiles))
  ON CONFLICT (profile_id, slug) DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  -- Before 2027 began in Brazil, where the site's day is counted.
  INSERT INTO public.profile_badges (profile_id, slug, earned_at)
  SELECT p.id, b.slug, p.created_at
    FROM public.profiles p
    JOIN public.badges b ON b.family = 'early'
   WHERE p.created_at < timestamptz '2027-01-01 00:00:00-03'
     AND (profiles IS NULL OR p.id = ANY (profiles))
  ON CONFLICT (profile_id, slug) DO NOTHING;
  GET DIAGNOSTICS more = ROW_COUNT;
  RETURN added + more;
END
$$;
REVOKE ALL ON FUNCTION private.award_time_badges(uuid[]) FROM PUBLIC;

-- Awards the badges of one family that the given profiles (null:
-- everybody) have crossed and do not hold yet. Returns how many it wrote.
CREATE OR REPLACE FUNCTION private.award_badges(family text, profiles uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  pending uuid[] := profiles;
  added integer;
BEGIN
  IF family IN ('tenure', 'early') THEN
    RETURN private.award_time_badges(profiles);
  END IF;
  IF profiles IS NOT NULL THEN
    -- Only the profiles still missing a badge of the family: once a family
    -- is complete, the rows behind it are never counted again.
    SELECT array_agg(DISTINCT candidate) INTO pending
      FROM unnest(profiles) AS candidate
     WHERE candidate IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM public.badges b
          WHERE b.family = award_badges.family
            AND NOT EXISTS (
              SELECT 1 FROM public.profile_badges pb
               WHERE pb.profile_id = candidate AND pb.slug = b.slug
            )
       );
    IF pending IS NULL THEN
      RETURN 0;
    END IF;
  END IF;
  EXECUTE format($q$
    INSERT INTO public.profile_badges (profile_id, slug, earned_at)
    SELECT DISTINCT ON (crossed.profile_id, b.slug) crossed.profile_id, b.slug, crossed.at
      FROM (
        SELECT e.profile_id, e.at,
               sum(e.amount) OVER running AS total,
               sum(e.amount) OVER running - e.amount AS before
          FROM (%s) e
        WINDOW running AS (PARTITION BY e.profile_id, e.grp ORDER BY e.ord, e.at
                           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
      ) crossed
      JOIN public.badges b
        ON b.family = $2 AND crossed.before < b.threshold AND crossed.total >= b.threshold
     ORDER BY crossed.profile_id, b.slug, crossed.at
    ON CONFLICT (profile_id, slug) DO NOTHING
  $q$, private.badge_events_sql(family))
  USING pending, family;
  GET DIAGNOSTICS added = ROW_COUNT;
  RETURN added;
END
$$;
REVOKE ALL ON FUNCTION private.award_badges(text, uuid[]) FROM PUBLIC;

-- What the triggers and the owner's read call: the same evaluation, in a
-- subtransaction whose error is a warning in the log, never the user's.
-- A like, a follow, a new account must not fail because a badge could not
-- be counted; a badge missed that way is awarded on the next write of its
-- family or the owner's next read of their badges. A statement timeout
-- (query_canceled) is not caught: it is the request's own limit.
CREATE OR REPLACE FUNCTION private.award_badges_quietly(family text, profiles uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  RETURN private.award_badges(family, profiles);
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'badges: % could not be evaluated (%: %)', family, SQLSTATE, SQLERRM;
  RETURN 0;
END
$$;
REVOKE ALL ON FUNCTION private.award_badges_quietly(text, uuid[]) FROM PUBLIC;

-- The triggers. Each reads the rows its statement wrote (a transition
-- table), finds whose badges they count toward and evaluates those
-- profiles. Inserts and updates are separate triggers because a trigger
-- with a transition table fires on one event only.

CREATE OR REPLACE FUNCTION private.badges_after_like()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  likers uuid[];
  owners uuid[];
BEGIN
  SELECT array_agg(DISTINCT c.profile_id) INTO likers
    FROM changed c WHERE c.content_type IN ('review', 'list');
  SELECT array_agg(DISTINCT r.profile_id) INTO owners
    FROM changed c JOIN public.reviews r ON r.id = c.content_id
   WHERE c.content_type = 'review';
  IF likers IS NOT NULL THEN
    PERFORM private.award_badges_quietly('likes_given', likers);
  END IF;
  IF owners IS NOT NULL THEN
    PERFORM private.award_badges_quietly('likes_received', owners);
    PERFORM private.award_badges_quietly('review_likes', owners);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.badges_after_like() FROM PUBLIC;

CREATE OR REPLACE FUNCTION private.badges_after_follow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  followed uuid[];
  both_sides uuid[];
BEGIN
  SELECT array_agg(DISTINCT c.following_id) INTO followed FROM changed c;
  SELECT array_agg(DISTINCT side) INTO both_sides
    FROM changed c, LATERAL (VALUES (c.follower_id), (c.following_id)) AS sides(side);
  IF followed IS NOT NULL THEN
    PERFORM private.award_badges_quietly('followers', followed);
    PERFORM private.award_badges_quietly('mutuals', both_sides);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.badges_after_follow() FROM PUBLIC;

-- One function for the tables whose rows name their profile in profile_id:
-- TG_ARGV are the families to evaluate.
CREATE OR REPLACE FUNCTION private.badges_after_owned_rows()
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
REVOKE ALL ON FUNCTION private.badges_after_owned_rows() FROM PUBLIC;

CREATE OR REPLACE FUNCTION private.badges_after_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  authors uuid[];
BEGIN
  SELECT array_agg(DISTINCT c.author_id) INTO authors FROM changed c;
  IF authors IS NOT NULL THEN
    PERFORM private.award_badges_quietly('comments', authors);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.badges_after_comment() FROM PUBLIC;

CREATE OR REPLACE FUNCTION private.badges_after_transfer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  senders uuid[];
BEGIN
  SELECT array_agg(DISTINCT c.sender_id) INTO senders FROM changed c;
  IF senders IS NOT NULL THEN
    PERFORM private.award_badges_quietly('minerals', senders);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.badges_after_transfer() FROM PUBLIC;

CREATE OR REPLACE FUNCTION private.badges_after_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  joined uuid[];
BEGIN
  SELECT array_agg(c.id) INTO joined FROM changed c;
  IF joined IS NOT NULL THEN
    PERFORM private.award_badges_quietly('early', joined);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.badges_after_profile() FROM PUBLIC;

DROP TRIGGER IF EXISTS badges_after_insert ON public.content_likes;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.content_likes
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_like();

DROP TRIGGER IF EXISTS badges_after_insert ON public.follows;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.follows
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_follow();

DROP TRIGGER IF EXISTS badges_after_insert ON public.user_games;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.user_games
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('played');
DROP TRIGGER IF EXISTS badges_after_update ON public.user_games;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.user_games
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('played');

DROP TRIGGER IF EXISTS badges_after_insert ON public.journeys;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.journeys
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('journeys');
DROP TRIGGER IF EXISTS badges_after_update ON public.journeys;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.journeys
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('journeys');

DROP TRIGGER IF EXISTS badges_after_insert ON public.diary_entries;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.diary_entries
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('streak', 'hours');
-- An open session becomes one when it is stopped, which is an update.
DROP TRIGGER IF EXISTS badges_after_update ON public.diary_entries;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.diary_entries
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('streak', 'hours');

DROP TRIGGER IF EXISTS badges_after_insert ON public.reviews;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.reviews
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('reviews');

DROP TRIGGER IF EXISTS badges_after_insert ON public.game_lists;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.game_lists
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('lists', 'tierlists', 'bingo');
-- A draft counts once it is published, which is an update.
DROP TRIGGER IF EXISTS badges_after_update ON public.game_lists;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.game_lists
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('lists', 'tierlists', 'bingo');

DROP TRIGGER IF EXISTS badges_after_insert ON public.game_awards;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.game_awards
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('awards');
DROP TRIGGER IF EXISTS badges_after_update ON public.game_awards;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.game_awards
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('awards');

DROP TRIGGER IF EXISTS badges_after_insert ON public.screenshots;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.screenshots
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('shots', 'clips');

DROP TRIGGER IF EXISTS badges_after_insert ON public.content_comments;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.content_comments
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_comment();
DROP TRIGGER IF EXISTS badges_after_insert ON public.profile_comments;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.profile_comments
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_comment();

DROP TRIGGER IF EXISTS badges_after_insert ON public.mineral_transfers;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.mineral_transfers
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_transfer();

DROP TRIGGER IF EXISTS badges_after_insert ON public.profile_layouts;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.profile_layouts
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('studio');
DROP TRIGGER IF EXISTS badges_after_update ON public.profile_layouts;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.profile_layouts
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('studio');

DROP TRIGGER IF EXISTS badges_after_insert ON public.profiles;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.profiles
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_profile();

-- ---------------------------------------------------------------------------
-- 4. What requests call.
-- ---------------------------------------------------------------------------

-- Writes the time badges a profile is due, before its badges are read.
-- Anybody may ask about anybody: it can only write a row whose earned_at
-- has already passed, the same one whoever asks.
CREATE OR REPLACE FUNCTION public.claim_time_badges(target uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF target IS NOT NULL THEN
    PERFORM private.award_time_badges(ARRAY[target]);
  END IF;
END
$$;
REVOKE ALL ON FUNCTION public.claim_time_badges(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_time_badges(uuid) TO uloggd_anon, uloggd_authenticated;

-- Every family evaluated again for the caller, when they read their own
-- badges. A trigger counts what its transaction can see: two transactions
-- adding the 9th and the 10th like at the same moment each see nine and
-- neither awards, until the next like. Locking per profile would close
-- that, at the price of deadlocks between writes that touch two profiles in
-- different orders, which would turn a like into an error. The owner's own
-- read heals it instead, with the same evaluator, at the cost of one index
-- lookup per complete family.
CREATE OR REPLACE FUNCTION public.claim_my_badges()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  me uuid := private.current_profile_id();
  family_name text;
  added integer := 0;
BEGIN
  IF me IS NULL THEN
    RETURN 0;
  END IF;
  FOR family_name IN SELECT DISTINCT b.family FROM public.badges b ORDER BY 1 LOOP
    added := added + private.award_badges_quietly(family_name, ARRAY[me]);
  END LOOP;
  RETURN added;
END
$$;
REVOKE ALL ON FUNCTION public.claim_my_badges() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_my_badges() TO uloggd_authenticated;

-- How many members hold each badge, hidden ones and suspended accounts
-- left out. A count says nothing about anybody.
CREATE OR REPLACE FUNCTION public.badge_holders()
RETURNS TABLE (slug text, holders integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT b.slug, count(pb.id)::integer
    FROM public.badges b
    LEFT JOIN public.profile_badges pb
      ON pb.slug = b.slug
     AND pb.hidden_at IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.profile_moderation_state state
        WHERE state.profile_id = pb.profile_id
          AND (state.banned_until IS NULL OR state.banned_until > now())
     )
   GROUP BY b.slug
$$;
REVOKE ALL ON FUNCTION public.badge_holders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.badge_holders() TO uloggd_anon, uloggd_authenticated;

-- The caller's own progress toward every badge, in the family's unit: the
-- same rows the awarding counts, the best group for a family counted per
-- group (one review's likes, the longest run of days). Anonymous callers
-- get nothing.
CREATE OR REPLACE FUNCTION public.badge_progress()
RETURNS TABLE (slug text, current bigint, target integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  me uuid := private.current_profile_id();
  joined timestamptz;
  family_name text;
  reached bigint;
BEGIN
  IF me IS NULL THEN
    RETURN;
  END IF;
  SELECT p.created_at INTO joined FROM public.profiles p WHERE p.id = me;
  IF joined IS NULL THEN
    RETURN;
  END IF;
  FOR family_name IN SELECT DISTINCT b.family FROM public.badges b LOOP
    IF family_name = 'tenure' THEN
      -- Days as a member, against the days of each anniversary.
      RETURN QUERY
        SELECT b.slug, (extract(epoch FROM now() - joined) / 86400)::bigint,
               (extract(epoch FROM (joined + make_interval(years => b.threshold)) - joined) / 86400)::integer
          FROM public.badges b WHERE b.family = 'tenure';
    ELSIF family_name = 'early' THEN
      RETURN QUERY
        SELECT b.slug, CASE WHEN joined < timestamptz '2027-01-01 00:00:00-03' THEN 1::bigint ELSE 0::bigint END, 1
          FROM public.badges b WHERE b.family = 'early';
    ELSE
      EXECUTE format(
        'SELECT coalesce(max(total), 0)::bigint FROM (SELECT sum(e.amount) AS total FROM (%s) e GROUP BY e.grp) per_group',
        private.badge_events_sql(family_name)
      ) INTO reached USING ARRAY[me];
      RETURN QUERY
        SELECT b.slug, reached, b.threshold
          FROM public.badges b WHERE b.family = family_name;
    END IF;
  END LOOP;
END
$$;
REVOKE ALL ON FUNCTION public.badge_progress() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.badge_progress() TO uloggd_authenticated;

-- Moderation hides a badge from the profile (or shows it again). The row
-- stays, so the badge is not earned a second time.
CREATE OR REPLACE FUNCTION public.set_profile_badge_hidden(target uuid, badge text, hide boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  changed integer;
BEGIN
  IF NOT private.is_moderator() THEN
    RAISE EXCEPTION 'Only moderators can hide a badge.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.profile_badges pb
     SET hidden_at = CASE WHEN hide THEN coalesce(pb.hidden_at, now()) END,
         hidden_by = CASE WHEN hide THEN coalesce(pb.hidden_by, private.current_profile_id()) END
   WHERE pb.profile_id = target AND pb.slug = badge;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed = 0 THEN
    RAISE EXCEPTION 'That profile does not hold that badge.' USING ERRCODE = '22023';
  END IF;
END
$$;
REVOKE ALL ON FUNCTION public.set_profile_badge_hidden(uuid, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_profile_badge_hidden(uuid, text, boolean) TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 5. Backfill: everything already earned, with the same rules.
-- ---------------------------------------------------------------------------

DO $backfill$
DECLARE
  family_name text;
BEGIN
  FOR family_name IN SELECT DISTINCT b.family FROM public.badges b ORDER BY 1 LOOP
    PERFORM private.award_badges(family_name, NULL);
  END LOOP;
END
$backfill$;
