-- A notice when somebody earns a badge. The owner chose it on 2026-12-08
-- ("as duas": badge notices first, then the Steam import), as
-- docs/architecture/badges.md had left it for later.
--
--  1. badge_earned: a notice from nobody, under the new
--     notification_preferences.badges_enabled switch (on by default). Its
--     target_title is the badge's slug, which the build names, and its
--     target_id md5('badge_earned:' || slug), so the event key keeps it to
--     one per person and badge.
--  2. private.notify_badges_earned(), an AFTER INSERT statement trigger on
--     profile_badges, writes it for each badge the statement wrote, except:
--     - a backfill: private.award_badges over everybody (null profiles)
--       sets uloggd.badge_backfill for its transaction, so a migration that
--       derives a family for the whole site tells nobody;
--     - a crossing written more than two days after it happened (an
--       anniversary or a badge healed by the owner's read long after), which
--       is no longer news;
--     - early-member, which every account made before 2027 has from its
--       first moment: signing up is not news;
--     - a banned account, or one that turned the switch off.
--     It never fails the write that earned the badge: an error is a warning
--     in the log, as private.award_badges_quietly's are.
--  3. private.award_badges restated from 0147 with that setting, and
--     notification_preference_enabled from 0163 with the new kind.
--
-- notifications_kind_check and notifications_system_actor_check keep every
-- kind before them (shop_gift from 0163 included).
--
-- The build running before this one never reads badges_enabled and does not
-- know the kind: a badge_earned reaching its inbox reads as a generic
-- update, with no link. The new build's health probe asks for
-- private.notify_badges_earned().
--
-- Locks: ADD COLUMN with a default (catalogue only) on
-- notification_preferences; the notification CHECKs are replaced NOT VALID,
-- as 0160 and 0163 left them; a trigger on profile_badges (SHARE ROW
-- EXCLUSIVE for an instant); everything else is CREATE OR REPLACE.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, DROP ... IF EXISTS.
--
-- Forward only.

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind = ANY (ARRAY['follow'::text, 'review_like'::text, 'list_like'::text, 'journal_like'::text, 'profile_comment'::text, 'profile_comment_like'::text, 'post_comment'::text, 'post_comment_like'::text, 'screenshot_like'::text, 'screenshot_comment'::text, 'screenshot_comment_like'::text, 'mineral_transfer'::text, 'moderation_comment_removed'::text, 'moderation_screenshot_removed'::text, 'moderation_review_removed'::text, 'moderation_entry_removed'::text, 'moderation_list_removed'::text, 'moderation_warning'::text, 'moderation_suspended'::text, 'moderation_reinstated'::text, 'award_like'::text, 'list_collaborator'::text, 'wishlist_release'::text, 'list_invitation'::text, 'list_invitation_accepted'::text, 'list_collaborator_left'::text, 'mission_streak_risk'::text, 'mission_reward'::text, 'shop_gift'::text, 'badge_earned'::text])) NOT VALID;

-- A notice from nobody is moderation's, a release, Missões' or a badge.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_system_actor_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_system_actor_check
  CHECK (
    actor_id IS NOT NULL
    OR starts_with(kind, 'moderation_')
    OR kind = 'wishlist_release'
    OR kind = 'mission_streak_risk'
    OR kind = 'mission_reward'
    OR kind = 'badge_earned'
  ) NOT VALID;

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS badges_enabled boolean NOT NULL DEFAULT true;

-- 0163's, with the badge under its own switch.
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
    when 'shop_gift' then true
    when 'badge_earned' then coalesce(p.badges_enabled, true)
    else false end
  from (select 1) seed
  left join public.notification_preferences p on p.profile_id = owner_id
$function$;

-- 0147's, unchanged but for uloggd.badge_backfill: set for the rest of the
-- transaction while it awards over everybody, so the notice trigger knows a
-- backfill from a person's own doing. An error rolls the setting back with
-- the rest.
CREATE OR REPLACE FUNCTION private.award_badges(family text, profiles uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  pending uuid[] := profiles;
  added integer;
  backfill boolean := profiles IS NULL;
  previous text := current_setting('uloggd.badge_backfill', true);
BEGIN
  IF backfill THEN
    PERFORM set_config('uloggd.badge_backfill', 'on', true);
  END IF;
  IF family IN ('tenure', 'early') THEN
    added := private.award_time_badges(profiles);
  ELSE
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
  END IF;
  IF backfill THEN
    PERFORM set_config('uloggd.badge_backfill', coalesce(previous, ''), true);
  END IF;
  RETURN added;
END
$$;
REVOKE ALL ON FUNCTION private.award_badges(text, uuid[]) FROM PUBLIC;

CREATE OR REPLACE FUNCTION private.notify_badges_earned()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF coalesce(current_setting('uloggd.badge_backfill', true), '') = 'on' THEN
    RETURN NULL;
  END IF;
  BEGIN
    INSERT INTO public.notifications (recipient_id, actor_id, kind, target_id, target_title)
    SELECT e.profile_id, NULL, 'badge_earned', md5('badge_earned:' || e.slug)::uuid, e.slug
      FROM earned e
     WHERE e.hidden_at IS NULL
       -- Every account made before 2027 has it from its first moment:
       -- signing up is not news.
       AND e.slug <> 'early-member'
       AND e.earned_at >= now() - interval '2 days'
       AND NOT EXISTS (
         SELECT 1 FROM public.profile_moderation_state m
          WHERE m.profile_id = e.profile_id
            AND (m.banned_until IS NULL OR m.banned_until > now())
       )
       AND public.notification_preference_enabled(e.profile_id, 'badge_earned')
    ON CONFLICT ON CONSTRAINT notifications_event_key DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'badges: the notice could not be written (%: %)', SQLSTATE, SQLERRM;
  END;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION private.notify_badges_earned() FROM PUBLIC;

DROP TRIGGER IF EXISTS badges_notify_after_insert ON public.profile_badges;
CREATE TRIGGER badges_notify_after_insert AFTER INSERT ON public.profile_badges
  REFERENCING NEW TABLE AS earned
  FOR EACH STATEMENT EXECUTE FUNCTION private.notify_badges_earned();
