-- Badges for every part of the site that had none, and secret ones. The
-- owner, 2026-12-07: "faça insignias que ainda não supre tudo do site,
-- conquistas secretas também igual o backloggd tem, tipo de achar um erro
-- 404". The design is docs/architecture/badges.md, which this file
-- extends.
--
--  1. Nine families for the parts no badge counted:
--     - shop_buys, shop_gifts, frames: the shop (0163 to 0165), what was
--       bought for oneself, what was given, the frames owned;
--     - connections: Steam, Twitch and Xbox linked (1 and all 3);
--     - imports: a Backloggd import that brought a game in;
--     - developer: a developer app or a personal API key;
--     - security: two-factor authentication or a passkey;
--     - profile_complete: a picture, a banner, a bio and a display name;
--     - folders: folders of lists and of the gallery.
--  2. Ten secret badges, each a family of one, that the interface shows as
--     "???" with a hint until they are earned (badge-catalogue.ts says
--     which; the database treats them as any other badge, and a profile's
--     earned secrets are read as its other badges are). Seven are counted
--     from rows the database already holds: a session logged between 3h
--     and 5h, a session of 8 hours or more, a session 180 days after the
--     one before, a ruby drawn, a review of 5,000 characters or more, a
--     review written between midnight and 1h, a gift received in the shop.
--     Three happen only in the browser (a page that does not exist, the
--     Konami code, the branding page) and are recorded by
--     public.claim_discovery(kind), a closed list of kinds, once each per
--     person, for a signed-in caller.
--  3. public.profile_discoveries holds those three, written only by
--     claim_discovery.
--
-- earned_at keeps 0147's meaning: the row's own time where it says when
-- the threshold was crossed (purchases, frames, imports, keys, folders,
-- sessions, reviews, draws, discoveries); when it was first seen for
-- connections, security and the complete profile, whose rows keep no time
-- of the change that matters.
--
-- Triggers: the sessions' and reviews' existing triggers evaluate the
-- secret families of their rows too; new statement triggers on
-- shop_purchases, shop_cosmetics, mineral_grants, xbox_accounts, profiles
-- (an update that links a platform or completes the profile; any other
-- update evaluates nothing), backloggd_imports, developer_apps, api_keys,
-- list_folders and gallery_folders. Better Auth's tables get none: the
-- security badge is written by the owner's own read (claim_my_badges) and
-- this file's backfill.
--
-- The build running before this one keeps working: it draws only the slugs
-- its catalogue knows (badgeEntries drops the others), and its API answers
-- carry the new ones as slugs. The new build's health probe asks for
-- public.claim_discovery(text).
--
-- Locks, with the 100 ms retry of 0156, 0158 and 0162, held to the end:
-- ACCESS EXCLUSIVE on badges (its family check); SHARE ROW EXCLUSIVE on
-- the tables that get a trigger, through the new families' backfill, which
-- reads small tables (production has a few thousand profiles).
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, DROP ... IF EXISTS,
-- catalogue rows upserted, the backfill inserting only what is missing.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. What the browser finds.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.profile_discoveries (
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  kind text NOT NULL,
  discovered_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT profile_discoveries_pkey PRIMARY KEY (profile_id, kind)
);
ALTER TABLE public.profile_discoveries DROP CONSTRAINT IF EXISTS profile_discoveries_kind_known;
ALTER TABLE public.profile_discoveries ADD CONSTRAINT profile_discoveries_kind_known
  CHECK (kind IN ('not_found', 'konami', 'branding'));
COMMENT ON TABLE public.profile_discoveries IS 'Something a person found in the browser (a page that does not exist, the Konami code, the branding page), once each, for a secret badge. Written only by public.claim_discovery.';

ALTER TABLE public.profile_discoveries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS profile_discoveries_owner_read ON public.profile_discoveries;
CREATE POLICY profile_discoveries_owner_read ON public.profile_discoveries
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
REVOKE ALL ON TABLE public.profile_discoveries FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.profile_discoveries TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 2. What each family counts, and the trigger functions.
-- ---------------------------------------------------------------------------

-- The badges' evaluator, as 0162 left it, with the families of this file.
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
    -- 0166. The shop: what somebody bought for themselves, what they gave
    -- (a gift to oneself is refused, but the join says so anyway), and
    -- the frames they own, however they came.
    WHEN 'shop_buys' THEN $q$
      SELECT s.buyer_id AS profile_id, s.buyer_id::text AS grp, s.created_at AS ord, s.created_at AS at, 1 AS amount
        FROM public.shop_purchases s
       WHERE s.recipient_id IS NULL
         AND ($1::uuid[] IS NULL OR s.buyer_id = ANY ($1::uuid[]))
    $q$
    WHEN 'shop_gifts' THEN $q$
      SELECT s.buyer_id AS profile_id, s.buyer_id::text AS grp, s.created_at AS ord, s.created_at AS at, 1 AS amount
        FROM public.shop_purchases s
       WHERE s.recipient_id IS NOT NULL AND s.recipient_id <> s.buyer_id
         AND ($1::uuid[] IS NULL OR s.buyer_id = ANY ($1::uuid[]))
    $q$
    WHEN 'frames' THEN $q$
      SELECT c.profile_id, c.profile_id::text AS grp, c.created_at AS ord, c.created_at AS at, 1 AS amount
        FROM public.shop_cosmetics c
       WHERE ($1::uuid[] IS NULL OR c.profile_id = ANY ($1::uuid[]))
    $q$
    -- The platforms linked to the profile: Steam, Twitch and Xbox, one
    -- each. A link keeps no time of its first connection (a relink writes
    -- it again), so the crossing is when it is seen.
    WHEN 'connections' THEN $q$
      SELECT p.id AS profile_id, p.id::text AS grp, now() AS ord, now() AS at, 1 AS amount
        FROM public.profiles p
       CROSS JOIN LATERAL (VALUES
         (p.steam_id IS NOT NULL),
         (p.twitch_user_id IS NOT NULL),
         (EXISTS (SELECT 1 FROM public.xbox_accounts x WHERE x.profile_id = p.id))
       ) AS linked(is_linked)
       WHERE linked.is_linked
         AND ($1::uuid[] IS NULL OR p.id = ANY ($1::uuid[]))
    $q$
    -- A Backloggd import that brought at least one game in.
    WHEN 'imports' THEN $q$
      SELECT i.profile_id, i.profile_id::text AS grp, i.committed_at AS ord, i.committed_at AS at, 1 AS amount
        FROM public.backloggd_imports i
       WHERE i.status = 'COMPLETED' AND i.committed_at IS NOT NULL AND i.imported_count > 0
         AND ($1::uuid[] IS NULL OR i.profile_id = ANY ($1::uuid[]))
    $q$
    -- A developer app, or a personal API key (a key with an app_id is an
    -- app's access on somebody's behalf, not their own development).
    WHEN 'developer' THEN $q$
      SELECT a.profile_id, a.profile_id::text AS grp, a.created_at AS ord, a.created_at AS at, 1 AS amount
        FROM public.developer_apps a
       WHERE ($1::uuid[] IS NULL OR a.profile_id = ANY ($1::uuid[]))
      UNION ALL
      SELECT k.profile_id, k.profile_id::text, k.created_at, k.created_at, 1
        FROM public.api_keys k
       WHERE k.app_id IS NULL
         AND ($1::uuid[] IS NULL OR k.profile_id = ANY ($1::uuid[]))
    $q$
    -- Two-factor authentication on, or a passkey. Better Auth's tables
    -- keep no time of it, so the crossing is when it is seen; no trigger
    -- reaches them, the owner's own read (claim_my_badges) does.
    WHEN 'security' THEN $q$
      SELECT u.id AS profile_id, u.id::text AS grp, now() AS ord, now() AS at, 1 AS amount
        FROM uloggd_auth."user" u
       WHERE u.two_factor_enabled
         AND ($1::uuid[] IS NULL OR u.id = ANY ($1::uuid[]))
      UNION ALL
      SELECT k.user_id, k.user_id::text, now(), now(), 1
        FROM uloggd_auth.passkey k
       WHERE ($1::uuid[] IS NULL OR k.user_id = ANY ($1::uuid[]))
    $q$
    -- A picture, a banner, a bio and a display name, all at once.
    WHEN 'profile_complete' THEN $q$
      SELECT p.id AS profile_id, p.id::text AS grp, now() AS ord, now() AS at, 1 AS amount
        FROM public.profiles p
       WHERE p.avatar_url IS NOT NULL AND p.banner_url IS NOT NULL
         AND nullif(btrim(p.bio), '') IS NOT NULL
         AND nullif(btrim(p.display_name), '') IS NOT NULL
         AND ($1::uuid[] IS NULL OR p.id = ANY ($1::uuid[]))
    $q$
    -- Folders of lists and of the gallery.
    WHEN 'folders' THEN $q$
      SELECT f.profile_id, f.profile_id::text AS grp, f.created_at AS ord, f.created_at AS at, 1 AS amount
        FROM public.list_folders f
       WHERE ($1::uuid[] IS NULL OR f.profile_id = ANY ($1::uuid[]))
      UNION ALL
      SELECT f.profile_id, f.profile_id::text, f.created_at, f.created_at, 1
        FROM public.gallery_folders f
       WHERE ($1::uuid[] IS NULL OR f.profile_id = ANY ($1::uuid[]))
    $q$
    -- The secret ones, each a family of one badge. The hour is São
    -- Paulo's, the site's day, and when a row was written, never a date
    -- typed.
    WHEN 'secret_night_owl' THEN $q$
      SELECT d.profile_id, d.profile_id::text AS grp, d.created_at AS ord, d.created_at AS at, 1 AS amount
        FROM public.diary_entries d
       WHERE d.open_since IS NULL
         AND extract(hour FROM d.created_at AT TIME ZONE 'America/Sao_Paulo') IN (3, 4)
         AND ($1::uuid[] IS NULL OR d.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'secret_marathon' THEN $q$
      SELECT d.profile_id, d.profile_id::text AS grp, d.created_at AS ord, d.created_at AS at, 1 AS amount
        FROM public.diary_entries d
       WHERE d.open_since IS NULL AND d.minutes >= 480
         AND ($1::uuid[] IS NULL OR d.profile_id = ANY ($1::uuid[]))
    $q$
    -- A session logged 180 days or more after the one before it.
    WHEN 'secret_comeback' THEN $q$
      SELECT g.profile_id, g.profile_id::text AS grp, g.created_at AS ord, g.created_at AS at, 1 AS amount
        FROM (
          SELECT d.profile_id, d.created_at,
                 lag(d.created_at) OVER (PARTITION BY d.profile_id ORDER BY d.created_at) AS previous
            FROM public.diary_entries d
           WHERE d.open_since IS NULL
             AND ($1::uuid[] IS NULL OR d.profile_id = ANY ($1::uuid[]))
        ) g
       WHERE g.previous IS NOT NULL AND g.created_at - g.previous >= interval '180 days'
    $q$
    WHEN 'secret_ruby' THEN $q$
      SELECT m.profile_id, m.profile_id::text AS grp, m.created_at AS ord, m.created_at AS at, 1 AS amount
        FROM public.mineral_grants m
       WHERE m.mineral = 'RUBY'
         AND ($1::uuid[] IS NULL OR m.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'secret_essay' THEN $q$
      SELECT r.profile_id, r.profile_id::text AS grp, r.created_at AS ord, r.created_at AS at, 1 AS amount
        FROM public.reviews r
       WHERE char_length(coalesce(r.content, '')) >= 5000
         AND ($1::uuid[] IS NULL OR r.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'secret_midnight' THEN $q$
      SELECT r.profile_id, r.profile_id::text AS grp, r.created_at AS ord, r.created_at AS at, 1 AS amount
        FROM public.reviews r
       WHERE extract(hour FROM r.created_at AT TIME ZONE 'America/Sao_Paulo') = 0
         AND ($1::uuid[] IS NULL OR r.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'secret_gifted' THEN $q$
      SELECT s.recipient_id AS profile_id, s.recipient_id::text AS grp, s.created_at AS ord, s.created_at AS at, 1 AS amount
        FROM public.shop_purchases s
       WHERE s.recipient_id IS NOT NULL AND s.recipient_id <> s.buyer_id
         AND ($1::uuid[] IS NULL OR s.recipient_id = ANY ($1::uuid[]))
    $q$
    -- Found in the browser and recorded by public.claim_discovery.
    WHEN 'secret_lost' THEN $q$
      SELECT d.profile_id, d.profile_id::text AS grp, d.discovered_at AS ord, d.discovered_at AS at, 1 AS amount
        FROM public.profile_discoveries d
       WHERE d.kind = 'not_found'
         AND ($1::uuid[] IS NULL OR d.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'secret_konami' THEN $q$
      SELECT d.profile_id, d.profile_id::text AS grp, d.discovered_at AS ord, d.discovered_at AS at, 1 AS amount
        FROM public.profile_discoveries d
       WHERE d.kind = 'konami'
         AND ($1::uuid[] IS NULL OR d.profile_id = ANY ($1::uuid[]))
    $q$
    WHEN 'secret_brand' THEN $q$
      SELECT d.profile_id, d.profile_id::text AS grp, d.discovered_at AS ord, d.discovered_at AS at, 1 AS amount
        FROM public.profile_discoveries d
       WHERE d.kind = 'branding'
         AND ($1::uuid[] IS NULL OR d.profile_id = ANY ($1::uuid[]))
    $q$
  END
$$;
REVOKE ALL ON FUNCTION private.badge_events_sql(text) FROM PUBLIC;


-- A purchase: the buyer's purchases or gifts, and the recipient's gift.
CREATE OR REPLACE FUNCTION private.badges_after_shop_purchase()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  buyers uuid[];
  givers uuid[];
  recipients uuid[];
BEGIN
  SELECT array_agg(DISTINCT c.buyer_id) FILTER (WHERE c.recipient_id IS NULL),
         array_agg(DISTINCT c.buyer_id) FILTER (WHERE c.recipient_id IS NOT NULL),
         array_agg(DISTINCT c.recipient_id) FILTER (WHERE c.recipient_id IS NOT NULL)
    INTO buyers, givers, recipients
    FROM changed c;
  IF buyers IS NOT NULL THEN
    PERFORM private.award_badges_quietly('shop_buys', buyers);
  END IF;
  IF givers IS NOT NULL THEN
    PERFORM private.award_badges_quietly('shop_gifts', givers);
    PERFORM private.award_badges_quietly('secret_gifted', recipients);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.badges_after_shop_purchase() FROM PUBLIC;

-- A profile written: only the rows that now link a platform or are
-- complete are evaluated, so the many other updates of a profile count
-- nothing, and a family once earned costs an index lookup.
CREATE OR REPLACE FUNCTION private.badges_after_profile_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  linked uuid[];
  complete uuid[];
BEGIN
  SELECT array_agg(DISTINCT c.id) FILTER (WHERE c.steam_id IS NOT NULL OR c.twitch_user_id IS NOT NULL),
         array_agg(DISTINCT c.id) FILTER (
           WHERE c.avatar_url IS NOT NULL AND c.banner_url IS NOT NULL
             AND nullif(btrim(c.bio), '') IS NOT NULL
             AND nullif(btrim(c.display_name), '') IS NOT NULL
         )
    INTO linked, complete
    FROM changed c;
  IF linked IS NOT NULL THEN
    PERFORM private.award_badges_quietly('connections', linked);
  END IF;
  IF complete IS NOT NULL THEN
    PERFORM private.award_badges_quietly('profile_complete', complete);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.badges_after_profile_update() FROM PUBLIC;

-- Something found in the browser, for the signed-in caller: recorded once
-- (true the first time, false after) and its secret badge awarded. Only
-- the kinds of the list; anything else is 22023.
CREATE OR REPLACE FUNCTION public.claim_discovery(kind text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  me uuid := private.current_profile_id();
  family text;
  added integer;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;
  family := CASE claim_discovery.kind
    WHEN 'not_found' THEN 'secret_lost'
    WHEN 'konami' THEN 'secret_konami'
    WHEN 'branding' THEN 'secret_brand'
  END;
  IF family IS NULL THEN
    RAISE EXCEPTION 'unknown discovery' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.profile_discoveries (profile_id, kind)
  VALUES (me, claim_discovery.kind)
  ON CONFLICT ON CONSTRAINT profile_discoveries_pkey DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  PERFORM private.award_badges_quietly(family, ARRAY[me]);
  RETURN added > 0;
END
$$;
REVOKE ALL ON FUNCTION public.claim_discovery(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_discovery(text) TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 3. The locked part: the family check, the catalogue, the triggers, and
--    the new families over everybody.
-- ---------------------------------------------------------------------------

DO $locks$
DECLARE
  attempt integer := 0;
  runner_timeout text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '100ms', true);
  LOOP
    BEGIN
      LOCK TABLE public.badges IN ACCESS EXCLUSIVE MODE;
      LOCK TABLE public.diary_entries, public.reviews, public.shop_purchases,
                 public.shop_cosmetics, public.mineral_grants, public.xbox_accounts,
                 public.profiles, public.backloggd_imports, public.developer_apps,
                 public.api_keys, public.list_folders, public.gallery_folders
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
  'collabs', 'ratings', 'active_months', 'perfect_days',
  'shop_buys', 'shop_gifts', 'frames', 'connections', 'imports', 'developer',
  'security', 'profile_complete', 'folders',
  'secret_night_owl', 'secret_marathon', 'secret_comeback', 'secret_ruby',
  'secret_essay', 'secret_midnight', 'secret_gifted', 'secret_lost',
  'secret_konami', 'secret_brand'
));

INSERT INTO public.badges (slug, family, threshold, "position") VALUES
  ('shop-buys-1', 'shop_buys', 1, 103),
  ('shop-buys-10', 'shop_buys', 10, 104),
  ('shop-buys-50', 'shop_buys', 50, 105),
  ('gifts-given-1', 'shop_gifts', 1, 106),
  ('gifts-given-10', 'shop_gifts', 10, 107),
  ('gifts-given-25', 'shop_gifts', 25, 108),
  ('frames-1', 'frames', 1, 109),
  ('frames-3', 'frames', 3, 110),
  ('frames-6', 'frames', 6, 111),
  ('connected-1', 'connections', 1, 112),
  ('connected-3', 'connections', 3, 113),
  ('imported-1', 'imports', 1, 114),
  ('developer-1', 'developer', 1, 115),
  ('secure-1', 'security', 1, 116),
  ('profile-complete-1', 'profile_complete', 1, 117),
  ('folders-1', 'folders', 1, 118),
  ('folders-10', 'folders', 10, 119),
  ('secret-night-owl', 'secret_night_owl', 1, 120),
  ('secret-marathon', 'secret_marathon', 1, 121),
  ('secret-comeback', 'secret_comeback', 1, 122),
  ('secret-ruby', 'secret_ruby', 1, 123),
  ('secret-essay', 'secret_essay', 1, 124),
  ('secret-midnight', 'secret_midnight', 1, 125),
  ('secret-gifted', 'secret_gifted', 1, 126),
  ('secret-lost', 'secret_lost', 1, 127),
  ('secret-konami', 'secret_konami', 1, 128),
  ('secret-brand', 'secret_brand', 1, 129)
ON CONFLICT (slug) DO UPDATE
  SET family = excluded.family,
      threshold = excluded.threshold,
      "position" = excluded."position";

DROP TRIGGER IF EXISTS badges_after_insert ON public.diary_entries;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.diary_entries
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows(
    'streak', 'hours', 'active_months', 'secret_night_owl', 'secret_marathon', 'secret_comeback');
-- An open session becomes one when it is stopped, which is an update.
DROP TRIGGER IF EXISTS badges_after_update ON public.diary_entries;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.diary_entries
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows(
    'streak', 'hours', 'active_months', 'secret_night_owl', 'secret_marathon', 'secret_comeback');

DROP TRIGGER IF EXISTS badges_after_insert ON public.reviews;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.reviews
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows(
    'reviews', 'active_months', 'secret_essay', 'secret_midnight');
-- A review edited into an essay.
DROP TRIGGER IF EXISTS badges_after_update ON public.reviews;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.reviews
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('secret_essay');

DROP TRIGGER IF EXISTS badges_after_insert ON public.shop_purchases;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.shop_purchases
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_shop_purchase();

DROP TRIGGER IF EXISTS badges_after_insert ON public.shop_cosmetics;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.shop_cosmetics
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('frames');

DROP TRIGGER IF EXISTS badges_after_insert ON public.mineral_grants;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.mineral_grants
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('secret_ruby');

DROP TRIGGER IF EXISTS badges_after_insert ON public.xbox_accounts;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.xbox_accounts
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('connections');

DROP TRIGGER IF EXISTS badges_after_update ON public.profiles;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.profiles
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_profile_update();

-- An import is written while it is fetched and previewed, and completed
-- by an update.
DROP TRIGGER IF EXISTS badges_after_insert ON public.backloggd_imports;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.backloggd_imports
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('imports');
DROP TRIGGER IF EXISTS badges_after_update ON public.backloggd_imports;
CREATE TRIGGER badges_after_update AFTER UPDATE ON public.backloggd_imports
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('imports');

DROP TRIGGER IF EXISTS badges_after_insert ON public.developer_apps;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.developer_apps
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('developer');
DROP TRIGGER IF EXISTS badges_after_insert ON public.api_keys;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.api_keys
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('developer');

DROP TRIGGER IF EXISTS badges_after_insert ON public.list_folders;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.list_folders
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('folders');
DROP TRIGGER IF EXISTS badges_after_insert ON public.gallery_folders;
CREATE TRIGGER badges_after_insert AFTER INSERT ON public.gallery_folders
  REFERENCING NEW TABLE AS changed
  FOR EACH STATEMENT EXECUTE FUNCTION private.badges_after_owned_rows('folders');

-- The new families, over everybody.
DO $backfill$
DECLARE
  family_name text;
BEGIN
  FOREACH family_name IN ARRAY ARRAY[
    'shop_buys', 'shop_gifts', 'frames', 'connections', 'imports', 'developer',
    'security', 'profile_complete', 'folders',
    'secret_night_owl', 'secret_marathon', 'secret_comeback', 'secret_ruby',
    'secret_essay', 'secret_midnight', 'secret_gifted', 'secret_lost',
    'secret_konami', 'secret_brand'
  ] LOOP
    PERFORM private.award_badges(family_name, NULL);
  END LOOP;
END
$backfill$;
