-- A notice when a game on the wishlist comes out: the owner (2026-12-06)
-- approved "Calendário da lista de desejos com aviso no lançamento". The
-- calendar itself only reads (user_games and the catalogue); this file is
-- the notice.
--
-- A release notice is from nobody, like moderation's: no actor, the game's
-- name as its title and the game's IGDB id in the new target_igdb_id
-- column. target_id is a uuid derived from the game ('wishlist_release:'
-- and the id, md5), so notifications_event_key (recipient, actor, kind,
-- target, nulls not distinct) holds one notice per game per person.
-- private.wishlist_release_notices is the ledger that keeps it once even
-- when the person deleted the notice before the worker came round again.
--
-- The catalogue worker calls private.notify_wishlist_releases with the games
-- whose release day has come (src/features/library/server/wishlist-release-job.ts);
-- it writes the notices, and the existing trigger queues their pushes.
-- notification_preferences.releases_enabled turns them off.
--
-- The build running before this one never writes the kind and reads the new
-- column nowhere. A notice reaching it during a rollout reads as "sent an
-- update" in its inbox and its push is retried by the next replica.
--
-- Locks: ADD COLUMN of nullable or defaulted columns (catalogue changes) on
-- notifications and notification_preferences; the CHECKs are replaced NOT
-- VALID, as 0145 left them, so no row is scanned.
--
-- Safe to run twice: IF NOT EXISTS, DROP ... IF EXISTS before each
-- constraint, CREATE OR REPLACE, grants restated.
--
-- Forward only.

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS target_igdb_id integer;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_target_igdb_id_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_target_igdb_id_check
  CHECK (target_igdb_id IS NULL OR target_igdb_id > 0) NOT VALID;

-- A notice from nobody is moderation's, or a release.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_system_actor_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_system_actor_check
  CHECK (
    actor_id IS NOT NULL
    OR starts_with(kind, 'moderation_')
    OR kind = 'wishlist_release'
  ) NOT VALID;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind = ANY (ARRAY['follow'::text, 'review_like'::text, 'list_like'::text, 'journal_like'::text, 'profile_comment'::text, 'profile_comment_like'::text, 'post_comment'::text, 'post_comment_like'::text, 'screenshot_like'::text, 'screenshot_comment'::text, 'screenshot_comment_like'::text, 'mineral_transfer'::text, 'moderation_comment_removed'::text, 'moderation_screenshot_removed'::text, 'moderation_review_removed'::text, 'moderation_entry_removed'::text, 'moderation_list_removed'::text, 'moderation_warning'::text, 'moderation_suspended'::text, 'moderation_reinstated'::text, 'award_like'::text, 'list_collaborator'::text, 'wishlist_release'::text])) NOT VALID;

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS releases_enabled boolean NOT NULL DEFAULT true;

-- 0145's, with the release notice under its own switch.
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
    else false end
  from (select 1) seed
  left join public.notification_preferences p on p.profile_id = owner_id
$function$;

CREATE TABLE IF NOT EXISTS private.wishlist_release_notices (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  igdb_id integer NOT NULL CHECK (igdb_id > 0),
  noticed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, igdb_id)
);
REVOKE ALL ON TABLE private.wishlist_release_notices FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

/*
 * Tells everyone who has one of `releases` on their wishlist that it is out,
 * once per person and game, and returns how many notices it wrote.
 * `releases` is a JSON array of {"igdb_id": integer, "name": text}, the
 * games whose release day has come, from the catalogue database (which this
 * one cannot read). Banned accounts and those who turned the notice off are
 * skipped, and are not marked: turning it back on before the worker comes
 * round still brings the notice.
 */
CREATE OR REPLACE FUNCTION private.notify_wishlist_releases(releases jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  written integer;
BEGIN
  IF releases IS NULL OR jsonb_typeof(releases) <> 'array' THEN
    RAISE EXCEPTION 'releases must be a JSON array' USING errcode = '22023';
  END IF;
  WITH released AS (
    SELECT DISTINCT ON (r.igdb_id) r.igdb_id, left(btrim(r.name), 200) AS name
    FROM jsonb_to_recordset(releases) AS r(igdb_id integer, name text)
    WHERE r.igdb_id > 0 AND nullif(btrim(r.name), '') IS NOT NULL
  ),
  due AS (
    SELECT g.profile_id, r.igdb_id, r.name
    FROM released r
    JOIN public.user_games g ON g.igdb_id = r.igdb_id
    WHERE (g.wishlist OR g.status = 'WISHLIST')
      AND NOT EXISTS (
        SELECT 1 FROM public.profile_moderation_state m
        WHERE m.profile_id = g.profile_id
          AND (m.banned_until IS NULL OR m.banned_until > now())
      )
      AND public.notification_preference_enabled(g.profile_id, 'wishlist_release')
  ),
  claimed AS (
    INSERT INTO private.wishlist_release_notices (profile_id, igdb_id)
    SELECT profile_id, igdb_id FROM due
    ON CONFLICT (profile_id, igdb_id) DO NOTHING
    RETURNING profile_id, igdb_id
  ),
  written_rows AS (
    INSERT INTO public.notifications
      (recipient_id, actor_id, kind, target_id, target_title, target_igdb_id)
    SELECT c.profile_id, NULL, 'wishlist_release',
      md5('wishlist_release:' || c.igdb_id)::uuid, d.name, c.igdb_id
    FROM claimed c JOIN due d USING (profile_id, igdb_id)
    ON CONFLICT ON CONSTRAINT notifications_event_key DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO written FROM written_rows;
  RETURN written;
END
$$;
REVOKE ALL ON FUNCTION private.notify_wishlist_releases(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.notify_wishlist_releases(jsonb) TO uloggd_backend;
