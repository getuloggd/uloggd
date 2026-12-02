-- Drops the retired Arcade for good: every object 0125 and 0127 to 0132
-- created, the rows it left in shared tables, and every mention of it in the
-- functions it taught (docs/architecture/database.md, "Retired: Arcade").
--
-- The owner retired Arcade on 2026-12-01 and its code went with it; its
-- objects were kept inert until this decision ("pode apagar de vez as
-- tabelas do arcade"). What goes, in order:
--
--  1. Rows in shared tables. Arcade's notices (the arcade_* kinds) and their
--     push outbox rows (by cascade), its rate-limit marks
--     (private.rate_events, arcade_* actions), its reports (content type
--     ARCADE_APP, with their side table by cascade), and its lines in the
--     audit log: every ARCADE_* action, every line written about a game
--     (metadata kind ARCADE_APP) and every decision on one of those reports.
--     The audit log keeps staff history, but these lines describe games,
--     listings and reports that this file deletes, the action column is
--     text under a CHECK rather than an enum (so no value has to stay for
--     them), and keeping them would keep a reader for a product that no
--     longer exists. The store media rows are deleted before their table is
--     dropped, so their cleanup trigger queues the files like any other
--     deleted image; the cleanup worker removes each one that nothing else
--     points at (the same key can still be an avatar).
--  2. The two triggers Arcade put on shared tables:
--     developer_apps_arcade_guard (0127, the remove_from_arcade_first
--     refusal) and profile_moderation_state_arcade (0128).
--  3. The shared functions that still named Arcade, replaced with the same
--     signatures and result types minus their Arcade branch:
--     media_is_referenced, export_account_data (no more arcade_* keys),
--     notification_preference_enabled, moderation_reason_weight (no SCAM),
--     moderation_report_target, moderation_case_target,
--     moderation_content_ref, moderation_cases (no ARCADE_APP filter),
--     moderation_case (no ARCADE_APP key, no report's play) and
--     moderation_account_content (no games).
--  4. The reports index that kept one open ARCADE_APP report per reporter,
--     the 27 arcade_* tables (their indexes, sequence, policies, grants and
--     triggers with them) and the 227 arcade functions.
--  5. The CHECKs that listed Arcade's notification kinds and audit actions,
--     written again without them, NOT VALID as before.
--  6. SCAM, out of public."ReportReason". Only report_arcade_app ever wrote
--     it and the reports route never accepted it. PostgreSQL cannot drop an
--     enum value, so the type is made again: the old one renamed, the new
--     one created with the other eleven values in the same order, the only
--     column of that type (public.reports.reason) moved to it and the old
--     one dropped. A SCAM report on anything else, which no path could
--     write, would keep its report as OTHER rather than block the file.
--     Two plpgsql functions name the type: moderation_cases is replaced
--     above, and moderation_reports is altered (its unchanged search_path
--     set again) so that every session compiles it again against the new
--     type instead of reusing a plan that holds the dropped one.
--
-- What a build does against the new schema:
--
--  - The build that removed the Arcade code (17b5e2e7 onwards, which this
--    file follows) calls none of the dropped objects and reads none of the
--    deleted rows: its readers already ignored them. It keeps working.
--  - A build from before 17b5e2e7 calls Arcade's functions and lists 0129 to
--    0132's objects in its replica health (PRODUCT_SCHEMA), so a replica of
--    it reports itself down after a restart. This file runs only once every
--    replica serves a build without Arcade, and no rollback goes back past
--    it (docs/operations/local-ci-and-deploy.md, "Dropping the Arcade").
--
-- Locks. Dropping the arcade tables drops their foreign keys' triggers on
-- public.profiles, public.developer_apps and public.reports, which takes
-- ACCESS EXCLUSIVE on each, and the triggers, CHECKs and column type below
-- take it on the other shared tables. They are all taken first, together,
-- profiles before the tables that reference it, waiting at most 100 ms at a
-- time and tried again a moment later (database.md, "Migration rules"), so
-- a long read in progress does not queue every request behind this file.
-- They are held to the COMMIT: public.reports is rewritten (its reason
-- column changes type) and the rest is catalogue work and a few deletes of
-- rows nothing reads.
--
-- Safe to run twice: every drop is IF EXISTS, the deletes find nothing the
-- second time, the functions are replaced, the CHECKs dropped and added, and
-- the type is made again only while it still has SCAM. The last block
-- refuses to commit while any Arcade object is left.
--
-- Forward only.

DO $locks$
DECLARE
  attempt integer := 0;
  runner_timeout text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '100ms', true);
  LOOP
    BEGIN
      LOCK TABLE public.profiles, public.profile_moderation_state,
        public.developer_apps, public.reports, public.moderation_actions,
        public.notifications
        IN ACCESS EXCLUSIVE MODE;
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

-- ---------------------------------------------------------------------------
-- 1. Arcade's rows in shared tables.
-- ---------------------------------------------------------------------------

-- The store's icons, tiles, covers and screenshots: deleting the rows fires
-- arcade_app_media_cleanup, which queues each key on public.media_delete_queue.
DO $media$
BEGIN
  IF to_regclass('public.arcade_app_media') IS NOT NULL THEN
    DELETE FROM public.arcade_app_media;
  END IF;
END
$media$;

-- Before the reports, whose deletion would only null report_id here.
DELETE FROM public.moderation_actions
 WHERE starts_with(action, 'ARCADE_')
    OR metadata ->> 'kind' = 'ARCADE_APP'
    OR report_id IN (
      SELECT id FROM public.reports WHERE content_type = 'ARCADE_APP'
    );

DELETE FROM public.reports WHERE content_type = 'ARCADE_APP';

-- Their push outbox rows go with them (push_outbox_notification_id_fkey).
DELETE FROM public.notifications WHERE starts_with(kind, 'arcade_');

DELETE FROM private.rate_events WHERE starts_with(action, 'arcade_');

-- ---------------------------------------------------------------------------
-- 2. The triggers on shared tables.
-- ---------------------------------------------------------------------------

DROP TRIGGER IF EXISTS developer_apps_arcade_guard ON public.developer_apps;
DROP TRIGGER IF EXISTS profile_moderation_state_arcade ON public.profile_moderation_state;

-- ---------------------------------------------------------------------------
-- 3. The shared functions, without Arcade. Each is the latest definition
-- (the file named above it) with its Arcade part removed and nothing else
-- changed.
-- ---------------------------------------------------------------------------

-- 0136's, without arcade_app_media.
CREATE OR REPLACE FUNCTION public.media_is_referenced(key text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select exists(select 1 from public.profiles where avatar_url=key or banner_url=key)
 or exists(select 1 from public.profile_image_history where image_url=key)
 or exists(select 1 from public.screenshots where image_url=key or thumbnail_url=key or video_url=key)
 or exists(select 1 from public.diary_entry_images where image_url=key)
 or exists(select 1 from public.drafts where image_url=key)
 or exists(select 1 from public.developer_apps where icon_url=key)
 or exists(select 1 from public.profile_layout_media where storage_key=key)
$$;
REVOKE ALL ON FUNCTION public.media_is_referenced(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.media_is_referenced(text) TO uloggd_backend;

-- 0142's, without the arcade_* keys.
CREATE OR REPLACE FUNCTION public.export_account_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is not null
     and not private.current_mfa_verified()
     and exists (
       select 1 from uloggd_auth."user" u
        where u.id = private.current_profile_id()
          and (u.two_factor_enabled or u.legacy_mfa_reenrollment)
     ) then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  return (
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (
      select to_jsonb(p) - 'verified_by'
        from public.profiles p where p.id = private.current_profile_id()
    ),
    'library', (
      select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb)
        from public.user_games g where g.profile_id = private.current_profile_id()
    ),
    'copies', (
      select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at), '[]'::jsonb)
        from public.library_entries e where e.profile_id = private.current_profile_id()
    ),
    'ignored_games', (
      select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at), '[]'::jsonb)
        from public.ignored_games i where i.profile_id = private.current_profile_id()
    ),
    'reviews', (
      select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
        from public.reviews r where r.profile_id = private.current_profile_id()
    ),
    'sessions', (
      select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb)
        from public.diary_entries d where d.profile_id = private.current_profile_id()
    ),
    'journeys', (
      select coalesce(jsonb_agg(to_jsonb(j)), '[]'::jsonb)
        from public.journeys j where j.profile_id = private.current_profile_id()
    ),
    'lists', (
      select coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object(
          'items', (
            select coalesce(jsonb_agg(to_jsonb(item) order by item.position, item.created_at), '[]'::jsonb)
              from public.game_list_items item where item.list_id = l.id
          ),
          'tiers', (
            select coalesce(jsonb_agg(to_jsonb(tier) order by tier.position), '[]'::jsonb)
              from public.tierlist_tiers tier where tier.list_id = l.id
          ),
          'tier_items', (
            select coalesce(jsonb_agg(to_jsonb(placed) order by placed.tier_id, placed.position), '[]'::jsonb)
              from public.tierlist_items placed where placed.list_id = l.id
          )
        )), '[]'::jsonb)
        from public.game_lists l where l.profile_id = private.current_profile_id()
    ),
    'list_folders', (
      select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object(
          'list_ids', (
            select coalesce(jsonb_agg(item.list_id order by item.created_at), '[]'::jsonb)
              from public.list_folder_items item where item.folder_id = f.id
          )
        ) order by f.position), '[]'::jsonb)
        from public.list_folders f where f.profile_id = private.current_profile_id()
    ),
    'awards', (
      select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at), '[]'::jsonb)
        from public.game_awards a where a.profile_id = private.current_profile_id()
    ),
    'screenshots', (
      select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb)
        from public.screenshots s where s.profile_id = private.current_profile_id()
    ),
    'comments', (
      select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
        from public.content_comments c where c.author_id = private.current_profile_id()
    ),
    'profile_comments', (
      select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
        from public.profile_comments c where c.author_id = private.current_profile_id()
    ),
    'likes', (
      select coalesce(jsonb_agg(to_jsonb(k) order by k.created_at), '[]'::jsonb)
        from public.content_likes k where k.profile_id = private.current_profile_id()
    ),
    -- Like a like: the mark and what it is on, by id, not the card's
    -- contents, which are its owner's.
    'bingo_marks', (
      select coalesce(jsonb_agg(
          to_jsonb(m) || jsonb_build_object('list_id', i.list_id)
          order by m.created_at, m.item_id
        ), '[]'::jsonb)
        from public.list_bingo_marks m
        join public.game_list_items i on i.id = m.item_id
       where m.profile_id = private.current_profile_id()
    ),
    'follows', (
      select coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb)
        from public.follows f where f.follower_id = private.current_profile_id()
    ),
    'drafts', (
      select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at), '[]'::jsonb)
        from public.drafts d where d.profile_id = private.current_profile_id()
    ),
    'profile_layout', (
      select to_jsonb(layout)
        from public.profile_layouts layout
       where layout.profile_id = private.current_profile_id()
    ),
    'minerals', (
      select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb)
        from public.mineral_grants m where m.profile_id = private.current_profile_id()
    ),
    'recently_viewed', (
      select coalesce(jsonb_agg(to_jsonb(v)), '[]'::jsonb)
        from public.content_views v where v.viewer_id = private.current_profile_id()
    ),
    'developer_apps', (
      select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at), '[]'::jsonb)
        from public.developer_apps d where d.profile_id = private.current_profile_id()
    )
  )
  where private.current_profile_id() is not null
  );
end;
$function$;

-- 0128's, without the arcade_* kinds.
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
    else false end
  from (select 1) seed
  left join public.notification_preferences p on p.profile_id = owner_id
$function$;

-- 0128's, without SCAM.
CREATE OR REPLACE FUNCTION private.moderation_reason_weight(reason text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  select case reason
    when 'CHILD_SAFETY' then 100
    when 'SELF_HARM' then 100
    when 'VIOLENCE' then 100
    when 'HATE_SPEECH' then 50
    when 'SEXUAL_CONTENT' then 50
    when 'HARASSMENT' then 45
    when 'PRIVACY' then 45
    when 'IMPERSONATION' then 35
    when 'SPAM' then 25
    when 'SPOILER' then 5
    else 20
  end
$$;
REVOKE ALL ON FUNCTION private.moderation_reason_weight(text) FROM PUBLIC;

-- 0140's, without the ARCADE_APP branch.
CREATE OR REPLACE FUNCTION private.moderation_report_target(report_kind text, report_content uuid, report_account uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case coalesce(report_kind, 'PROFILE')
    when 'PROFILE' then coalesce(
      (select jsonb_build_object('kind', 'PROFILE', 'id', p.id, 'exists', true,
          'title', p.display_name, 'excerpt', left(p.bio, 500), 'username', p.username,
          'avatar_url', p.avatar_url, 'banner_url', p.banner_url,
          'owner', private.moderation_party(p.id))
         from public.profiles p where p.id = report_account),
      jsonb_build_object('kind', 'PROFILE', 'id', report_account, 'exists', false))
    when 'REVIEW' then coalesce(
      (select jsonb_build_object('kind', 'REVIEW', 'id', r.id, 'public_id', r.public_id,
          'exists', true, 'deleted', false, 'title', r.title, 'excerpt', left(r.content, 500),
          'rating', r.rating, 'rating_mode', r.rating_mode, 'recommended', r.recommended,
          'contains_spoilers', r.contains_spoilers, 'visibility', r.visibility,
          'igdb_id', r.igdb_id, 'game_slug', r.game_slug, 'created_at', r.created_at,
          'owner', private.moderation_party(r.profile_id))
         from public.reviews r where r.id = report_content),
      jsonb_build_object('kind', 'REVIEW', 'id', report_content, 'exists', false))
    when 'DIARY' then coalesce(
      (select jsonb_build_object('kind', 'DIARY', 'id', d.id, 'public_id', d.public_id,
          'exists', true, 'deleted', false, 'title', null, 'excerpt', left(d.note, 500),
          'played_on', d.played_on, 'minutes', d.minutes,
          'contains_spoilers', d.contains_spoilers, 'sensitive', d.sensitive,
          'visibility', d.visibility, 'igdb_id', d.igdb_id, 'game_slug', d.game_slug,
          'created_at', d.created_at, 'owner', private.moderation_party(d.profile_id))
         from public.diary_entries d where d.id = report_content),
      jsonb_build_object('kind', 'DIARY', 'id', report_content, 'exists', false))
    when 'LIST' then coalesce(
      (select jsonb_build_object('kind', 'LIST', 'id', l.id, 'public_id', l.public_id,
          'exists', true, 'deleted', false, 'title', l.name, 'excerpt', left(l.description, 500),
          'list_kind', l.kind, 'ranked', l.ranked, 'visibility', l.visibility,
          'item_count', case when l.kind = 'TIERLIST'
            then (select count(*) from public.tierlist_items t where t.list_id = l.id)
            else (select count(*) from public.game_list_items i where i.list_id = l.id) end,
          'created_at', l.created_at, 'owner', private.moderation_party(l.profile_id))
         from public.game_lists l where l.id = report_content),
      jsonb_build_object('kind', 'LIST', 'id', report_content, 'exists', false))
    when 'SCREENSHOT' then coalesce(
      (select jsonb_build_object('kind', 'SCREENSHOT', 'id', s.id, 'public_id', s.public_id,
          'exists', true, 'deleted', s.deleted_at is not null, 'deleted_at', s.deleted_at,
          'title', null, 'excerpt', s.description, 'image_url', s.image_url,
          'width', s.width, 'height', s.height, 'contains_spoilers', s.contains_spoilers,
          'sensitive', s.sensitive, 'visibility', s.visibility,
          'media_kind', s.media_kind, 'video_url', s.video_url, 'duration_ms', s.duration_ms,
          'igdb_id', s.igdb_id, 'game_slug', s.game_slug, 'created_at', s.created_at,
          'owner', private.moderation_party(s.profile_id))
         from public.screenshots s where s.id = report_content),
      jsonb_build_object('kind', 'SCREENSHOT', 'id', report_content, 'exists', false))
    when 'CONTENT_COMMENT' then coalesce(
      (select jsonb_build_object('kind', 'CONTENT_COMMENT', 'id', c.id, 'public_id', c.public_id,
          'exists', true, 'deleted', c.deleted_at is not null, 'deleted_at', c.deleted_at,
          'removed_by_staff', c.removed_by_staff,
          'title', null, 'excerpt', c.body, 'gif', c.gif,
          'contains_spoilers', c.contains_spoilers,
          'staff_spoilers', c.staff_spoilers,
          'parent_id', c.parent_id, 'created_at', c.created_at,
          'owner', private.moderation_party(c.author_id),
          'posted_on', private.moderation_post_ref(c.content_type, c.content_id))
         from public.content_comments c where c.id = report_content),
      jsonb_build_object('kind', 'CONTENT_COMMENT', 'id', report_content, 'exists', false))
    when 'PROFILE_COMMENT' then coalesce(
      (select jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', c.id, 'public_id', c.public_id,
          'exists', true, 'deleted', c.deleted_at is not null, 'deleted_at', c.deleted_at,
          'removed_by_staff', c.removed_by_staff,
          'title', null, 'excerpt', c.body, 'gif', c.gif,
          'contains_spoilers', c.contains_spoilers,
          'staff_spoilers', c.staff_spoilers,
          'parent_id', c.parent_id, 'created_at', c.created_at,
          'owner', private.moderation_party(c.author_id),
          'posted_on', private.moderation_post_ref('profile', c.profile_id))
         from public.profile_comments c where c.id = report_content),
      jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', report_content, 'exists', false))
    else jsonb_build_object('kind', report_kind, 'id', report_content, 'exists', false)
  end
$function$;
REVOKE ALL ON FUNCTION private.moderation_report_target(text, uuid, uuid) FROM PUBLIC;

-- 0140's, without the ARCADE_APP branch.
CREATE OR REPLACE FUNCTION private.moderation_case_target(report_kind text, report_content uuid, report_account uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select private.moderation_report_target(report_kind, report_content, report_account)
    || coalesce(case coalesce(report_kind, 'PROFILE')
      when 'PROFILE' then (
        select jsonb_build_object('body', p.bio)
          from public.profiles p where p.id = report_account)
      when 'REVIEW' then (
        select jsonb_build_object('body', r.content)
          from public.reviews r where r.id = report_content)
      when 'DIARY' then (
        select jsonb_build_object('body', d.note)
          from public.diary_entries d where d.id = report_content)
      when 'LIST' then (
        select jsonb_build_object('body', l.description, 'items',
          case when l.kind = 'TIERLIST' then (
            select coalesce(jsonb_agg(jsonb_build_object('igdb_id', t.igdb_id,
                'game_slug', t.game_slug, 'position', t.position)
                order by t.position, t.id), '[]'::jsonb)
              from (select * from public.tierlist_items ti where ti.list_id = l.id
                     order by ti.position, ti.id limit 8) t)
          else (
            select coalesce(jsonb_agg(jsonb_build_object('igdb_id', i.igdb_id,
                'game_slug', i.game_slug, 'position', i.position)
                order by i.position, i.id), '[]'::jsonb)
              from (select * from public.game_list_items gi where gi.list_id = l.id
                     order by gi.position, gi.id limit 8) i)
          end)
          from public.game_lists l where l.id = report_content)
      when 'SCREENSHOT' then (
        select jsonb_build_object('body', s.description)
          from public.screenshots s where s.id = report_content)
      when 'CONTENT_COMMENT' then (
        select jsonb_build_object('body', c.body, 'parent', (
            select jsonb_build_object('id', parent.id,
              'excerpt', left(parent.body, 280),
              'gif', parent.gif,
              'deleted', parent.deleted_at is not null,
              'owner', private.moderation_party(parent.author_id))
              from public.content_comments parent where parent.id = c.parent_id))
          from public.content_comments c where c.id = report_content)
      when 'PROFILE_COMMENT' then (
        select jsonb_build_object('body', c.body, 'parent', (
            select jsonb_build_object('id', parent.id,
              'excerpt', left(parent.body, 280),
              'gif', parent.gif,
              'deleted', parent.deleted_at is not null,
              'owner', private.moderation_party(parent.author_id))
              from public.profile_comments parent where parent.id = c.parent_id))
          from public.profile_comments c where c.id = report_content)
    end, '{}'::jsonb)
$$;
REVOKE ALL ON FUNCTION private.moderation_case_target(text, uuid, uuid) FROM PUBLIC;

-- 0128's, without the ARCADE_APP branch.
CREATE OR REPLACE FUNCTION private.moderation_content_ref(ref_kind text, ref_content uuid, ref_account uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case ref_kind
    when 'PROFILE' then case when ref_account is not null then coalesce(
      (select jsonb_build_object('kind', 'PROFILE', 'id', p.id, 'exists', true,
          'title', p.display_name, 'username', p.username)
         from public.profiles p where p.id = ref_account),
      jsonb_build_object('kind', 'PROFILE', 'id', ref_account, 'exists', false)) end
    when 'REVIEW' then private.moderation_post_ref('review', ref_content)
    when 'DIARY' then private.moderation_post_ref('diary', ref_content)
    when 'LIST' then private.moderation_post_ref('list', ref_content)
    when 'SCREENSHOT' then private.moderation_post_ref('screenshot', ref_content)
    when 'CONTENT_COMMENT' then coalesce(
      (select jsonb_build_object('kind', 'CONTENT_COMMENT', 'id', c.id, 'public_id', c.public_id,
          'exists', true, 'deleted', c.deleted_at is not null,
          'removed_by_staff', c.removed_by_staff,
          'posted_on', private.moderation_post_ref(c.content_type, c.content_id))
         from public.content_comments c where c.id = ref_content),
      jsonb_build_object('kind', 'CONTENT_COMMENT', 'id', ref_content, 'exists', false))
    when 'PROFILE_COMMENT' then coalesce(
      (select jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', c.id, 'public_id', c.public_id,
          'exists', true, 'deleted', c.deleted_at is not null,
          'removed_by_staff', c.removed_by_staff,
          'posted_on', private.moderation_post_ref('profile', c.profile_id))
         from public.profile_comments c where c.id = ref_content),
      jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', ref_content, 'exists', false))
  end
$function$;
REVOKE ALL ON FUNCTION private.moderation_content_ref(text, uuid, uuid) FROM PUBLIC;

-- 0128's, without ARCADE_APP among the kinds a queue may be narrowed to.
CREATE OR REPLACE FUNCTION public.moderation_cases(
  case_status text DEFAULT 'OPEN',
  report_reason text DEFAULT NULL,
  target_kind text DEFAULT NULL,
  sort text DEFAULT 'priority',
  search text DEFAULT NULL,
  page_limit integer DEFAULT 25,
  page_offset integer DEFAULT 0,
  case_keys text[] DEFAULT NULL
)
RETURNS TABLE(
  case_key text,
  content_type text,
  content_id uuid,
  target_profile_id uuid,
  status text,
  open_count integer,
  report_count integer,
  reporter_count integer,
  reasons jsonb,
  critical boolean,
  priority integer,
  priority_level text,
  first_reported_at timestamptz,
  last_reported_at timestamptz,
  claimed_by jsonb,
  claimed_by_me boolean,
  report_ids uuid[],
  target jsonb,
  author jsonb,
  author_open_cases integer,
  author_upheld_90d integer,
  total_count bigint,
  decided_at timestamptz,
  report_statuses text[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
declare
  wanted_status text := coalesce(case_status, 'OPEN');
  wanted_sort text := coalesce(sort, 'priority');
  term text := lower(ltrim(btrim(coalesce(search, '')), '@'));
  keys text[];
begin
  if not (select private.is_moderator()) then
    return;
  end if;
  if wanted_status not in ('OPEN', 'REVIEWING', 'MINE', 'RESOLVED', 'DISMISSED', 'ALL') then
    raise exception 'invalid case status' using errcode = '22023';
  end if;
  if report_reason is not null and report_reason not in (
    select unnest(enum_range(null::public."ReportReason"))::text
  ) then
    raise exception 'invalid report reason' using errcode = '22023';
  end if;
  if target_kind is not null and target_kind not in (
    'PROFILE', 'REVIEW', 'LIST', 'SCREENSHOT', 'DIARY', 'PROFILE_COMMENT', 'CONTENT_COMMENT'
  ) then
    raise exception 'invalid target kind' using errcode = '22023';
  end if;
  if wanted_sort not in ('priority', 'oldest', 'newest') then
    raise exception 'invalid sort' using errcode = '22023';
  end if;
  if term = '' then
    term := null;
  elsif char_length(term) < 2 then
    raise exception 'a search needs at least two characters' using errcode = '22023';
  elsif char_length(term) > 80 then
    raise exception 'search too long' using errcode = '22023';
  end if;
  if coalesce(cardinality(case_keys), 0) > 100 then
    raise exception 'at most 100 case keys' using errcode = '22023';
  end if;
  -- Keys are built with the kind in capitals and the uuid in lower case; a
  -- key typed or copied another way still names the same case.
  keys := case when case_keys is not null then array(
    select upper(split_part(named.value, ':', 1)) || ':' || lower(split_part(named.value, ':', 2))
      from unnest(case_keys) named(value)
  ) end;

  return query
  with page as (
    select i.*,
      count(*) over () as total,
      row_number() over (order by
        case when wanted_sort = 'priority' then i.priority end desc nulls last,
        case when wanted_sort = 'newest'
          then coalesce(i.decided_at, i.last_reported_at) end desc nulls last,
        i.first_reported_at,
        i.case_key) as place
    from private.moderation_case_index(
      wanted_status, report_reason, target_kind, term, keys, null) i
    order by place
    limit greatest(1, least(coalesce(page_limit, 25), 100))
    offset greatest(0, coalesce(page_offset, 0))
  )
  select p.case_key, p.content_type, p.content_id, p.author_id, p.status,
    p.open_count, p.report_count, p.reporter_count, p.reasons, p.critical,
    p.priority, p.priority_level, p.first_reported_at, p.last_reported_at,
    private.moderation_party(p.claimed_by),
    p.claimed_by_me, p.report_ids,
    private.moderation_report_target(p.content_type, p.content_id, p.author_id),
    private.moderation_party(p.author_id),
    coalesce((
      select count(distinct private.moderation_case_key(o.content_type::text,
          o.content_id, o.target_profile_id, o.id))::integer
        from public.reports o
       where o.target_profile_id = p.author_id
         and o.status in ('OPEN', 'REVIEWING')
         and private.moderation_case_key(o.content_type::text, o.content_id,
           o.target_profile_id, o.id) <> p.case_key
    ), 0),
    p.author_upheld_90d, p.total, p.decided_at, p.report_statuses
  from page p
  order by p.place;
end;
$$;
REVOKE ALL ON FUNCTION public.moderation_cases(text, text, text, text, text, integer, integer, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_cases(text, text, text, text, text, integer, integer, text[])
  TO uloggd_authenticated, uloggd_backend;

-- 0128's, without the ARCADE_APP key and the play of a game's report.
CREATE OR REPLACE FUNCTION public.moderation_case(case_key text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_variable
declare
  wanted text;
  subject_kind text;
  subject uuid;
  head jsonb;
  author uuid;
  members uuid[];
  reports_json jsonb;
  history_json jsonb;
  record_json jsonb;
  others_json jsonb;
begin
  if not (select private.is_moderator()) then
    return null;
  end if;
  if case_key is null or case_key !~* (
    '^(PROFILE|REVIEW|DIARY|LIST|SCREENSHOT|CONTENT_COMMENT|PROFILE_COMMENT|REPORT):'
    || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception 'invalid case key' using errcode = '22023';
  end if;
  subject_kind := upper(split_part(case_key, ':', 1));
  subject := split_part(case_key, ':', 2)::uuid;
  wanted := subject_kind || ':' || subject::text;

  select to_jsonb(c) - 'total_count' into head
    from public.moderation_cases(case_status => 'ALL', case_keys => array[wanted],
      page_limit => 1) c;
  if head is null then
    raise exception 'case not found' using errcode = 'P0002';
  end if;
  author := (head ->> 'target_profile_id')::uuid;
  head := head || jsonb_build_object('target', private.moderation_case_target(
    head ->> 'content_type', (head ->> 'content_id')::uuid, author));

  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id,
      'reason', r.reason,
      'details', r.details,
      'status', r.status,
      'created_at', r.created_at,
      'updated_at', r.updated_at,
      'moderator_note', r.moderator_note,
      'reviewed_at', r.reviewed_at,
      'reviewer', private.moderation_party(r.reviewed_by),
      'decider', private.moderation_party(r.decided_by),
      'decided_at', case when r.status in ('RESOLVED', 'DISMISSED') then r.reviewed_at end,
      'reporter', private.moderation_party(r.reporter_id),
      'reporter_stats', (
        select jsonb_build_object(
          'filed', count(*),
          'resolved', count(*) filter (where filed.status = 'RESOLVED'),
          'dismissed', count(*) filter (where filed.status = 'DISMISSED'),
          'open', count(*) filter (where filed.status in ('OPEN', 'REVIEWING')))
          from public.reports filed where filed.reporter_id = r.reporter_id)
    )
    order by r.status in ('OPEN', 'REVIEWING') desc, r.created_at desc, r.id), '[]'::jsonb),
    coalesce(array_agg(r.id), '{}')
    into reports_json, members
  from public.reports r
  where case subject_kind
      when 'PROFILE' then r.target_profile_id = subject
      when 'REPORT' then r.id = subject
      else r.content_id = subject
    end
    and private.moderation_case_key(r.content_type::text, r.content_id,
      r.target_profile_id, r.id) = wanted;

  -- The lines about the case, newest first. One decision over many reports
  -- (a bulk decision, a warning or a removal from the case) writes one
  -- REPORT_* line per report in the same instant; those are folded into one
  -- line with `count` and `report_ids`: same action, moderator, instant, note
  -- and metadata but for `from`, which stays only when every folded line had
  -- the same. A case of 130 reports warned at once reads as two lines, the
  -- warning and "130 resolved", instead of 130 lines of which the newest 50
  -- often left the warning out. Lines of one instant list the action (a
  -- warning, a removal) before the report moves it caused, then by action and
  -- id, so the order no longer falls to random ids.
  select coalesce(jsonb_agg(line.value
      order by line.created_at desc, line.per_report, line.action, line.id), '[]'::jsonb)
    into history_json
  from (
    select g.id, g.created_at, g.per_report, g.action,
      jsonb_build_object(
        'id', g.id,
        'moderator_id', g.moderator_id,
        'moderator_username', m.username,
        'moderator_display_name', m.display_name,
        'moderator_avatar_url', m.avatar_url,
        'moderator_deleted', g.moderator_id is null,
        'target_profile_id', g.target_profile_id,
        'target_username', t.username,
        'target_display_name', t.display_name,
        'target_avatar_url', t.avatar_url,
        'report_id', g.report_ids[1],
        'report_ids', to_jsonb(coalesce(g.report_ids, '{}'::uuid[])),
        'count', g.lines,
        'action', g.action,
        'reason', g.reason,
        'metadata', g.metadata,
        'created_at', g.created_at,
        'content', private.moderation_content_ref(
          case
            when g.metadata ? 'comment_id' then
              case when g.metadata ? 'content_type' then 'CONTENT_COMMENT' else 'PROFILE_COMMENT' end
            when g.metadata ? 'screenshot_id' then 'SCREENSHOT'
            when g.metadata ? 'kind' and g.metadata ? 'content_id' then g.metadata ->> 'kind'
            when report.id is not null then coalesce(report.content_type::text, 'PROFILE')
          end,
          case
            when g.metadata ? 'comment_id' then g.metadata ->> 'comment_id'
            when g.metadata ? 'screenshot_id' then g.metadata ->> 'screenshot_id'
            when g.metadata ? 'kind' and g.metadata ? 'content_id' then g.metadata ->> 'content_id'
            when report.id is not null then report.content_id::text
          end::uuid,
          coalesce(report.target_profile_id, g.target_profile_id))
      ) as value
    from (
      select
        (array_agg(a.id order by a.id))[1] as id,
        a.created_at,
        a.action::text as action,
        a.reason::text as reason,
        a.moderator_id,
        a.target_profile_id,
        starts_with(a.action::text, 'REPORT_') as per_report,
        count(*)::integer as lines,
        array_agg(a.report_id order by a.report_id) filter (
          where a.report_id is not null) as report_ids,
        case
          when count(*) = 1 then (array_agg(a.metadata))[1]
          else (a.metadata - 'from') || case
            when count(distinct a.metadata ->> 'from') = 1
             and bool_and(a.metadata ? 'from')
              then jsonb_build_object('from', min(a.metadata ->> 'from'))
            else '{}'::jsonb
          end
        end as metadata
      from public.moderation_actions a
      where a.report_id = any(members)
         or (subject_kind not in ('PROFILE', 'REPORT')
             and a.target_profile_id = author
             and (a.metadata ->> 'comment_id' = subject::text
               or a.metadata ->> 'screenshot_id' = subject::text
               or (a.metadata ->> 'kind' = subject_kind
                   and a.metadata ->> 'content_id' = subject::text)))
      group by
        case when starts_with(a.action::text, 'REPORT_') then null else a.id end,
        a.created_at, a.action, a.reason, a.moderator_id, a.target_profile_id,
        a.metadata - 'from'
      order by a.created_at desc, starts_with(a.action::text, 'REPORT_'),
        a.action, 1
      limit 100
    ) g
    left join public.profiles m on m.id = g.moderator_id
    left join public.profiles t on t.id = g.target_profile_id
    left join public.reports report on report.id = g.report_ids[1]
  ) line;

  if author is not null then
    select jsonb_build_object(
        'profile_id', p.id,
        'username', p.username,
        'display_name', p.display_name,
        'avatar_url', p.avatar_url,
        'role', p.role,
        'verified', p.verified,
        'created_at', p.created_at,
        'account_age_days', (current_date - p.created_at::date),
        'suspended', state.profile_id is not null
          and (state.banned_until is null or state.banned_until > now()),
        'banned_at', state.banned_at,
        'banned_until', state.banned_until,
        'ban_reason', state.reason,
        'warning_count', tally.warnings,
        'ban_count', tally.bans,
        'unban_count', tally.unbans,
        'removal_count', tally.removals,
        'spoiler_count', tally.spoilers,
        'upheld_90d', tally.upheld,
        'reports_received', (select count(*) from public.reports x
          where x.target_profile_id = p.id),
        'open_reports_against', (select count(*) from public.reports x
          where x.target_profile_id = p.id and x.status in ('OPEN', 'REVIEWING'))
      )
      into record_json
    from public.profiles p
    left join public.profile_moderation_state state on state.profile_id = p.id
    cross join lateral (
      select
        count(*) filter (where a.action = 'USER_WARNED') as warnings,
        count(*) filter (where a.action = 'USER_BANNED') as bans,
        count(*) filter (where a.action = 'USER_UNBANNED') as unbans,
        count(*) filter (where a.action in ('COMMENT_REMOVED', 'SCREENSHOT_REMOVED',
          'REVIEW_REMOVED', 'ENTRY_REMOVED', 'LIST_REMOVED')) as removals,
        count(*) filter (where a.action = 'SPOILER_MARKED') as spoilers,
        count(*) filter (where a.created_at > now() - interval '90 days'
          and a.action in ('USER_WARNED', 'USER_BANNED', 'COMMENT_REMOVED',
            'SCREENSHOT_REMOVED', 'REVIEW_REMOVED', 'ENTRY_REMOVED', 'LIST_REMOVED')) as upheld
      from public.moderation_actions a
      where a.target_profile_id = p.id
    ) tally
    where p.id = author;

    select coalesce(jsonb_agg(jsonb_build_object(
        'case_key', o.case_key,
        'content_type', o.content_type,
        'priority', o.priority,
        'priority_level', o.priority_level,
        'critical', o.critical,
        'reasons', o.reasons,
        'open_count', o.open_count,
        'last_reported_at', o.last_reported_at)
      order by o.priority desc, o.first_reported_at, o.case_key), '[]'::jsonb)
      into others_json
    from (
      select i.*
        from private.moderation_case_index('OPEN', null, null, null, null, author) i
       where i.case_key <> wanted
       order by i.priority desc, i.first_reported_at, i.case_key
       limit 10
    ) o;
  end if;

  return jsonb_build_object(
    'case', head,
    'reports', reports_json,
    'history', history_json,
    'author_record', record_json,
    'author_other_cases', coalesce(others_json, '[]'::jsonb)
  );
end;
$$;
REVOKE ALL ON FUNCTION public.moderation_case(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_case(text)
  TO uloggd_authenticated, uloggd_backend;

-- 0141's, without the account's games.
CREATE OR REPLACE FUNCTION public.moderation_account_content(target_profile uuid, max_rows integer DEFAULT 24)
 RETURNS TABLE(kind text, id uuid, body text, context text, created_at timestamp with time zone, removed boolean, gif jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select written.kind, written.id, written.body, written.context,
         written.created_at, written.removed, written.gif
  from (
    select
      'REVIEW'::text as kind,
      review.id,
      coalesce(nullif(review.title, ''), review.content, '')::text as body,
      review.game_slug::text as context,
      review.created_at::timestamptz as created_at,
      false as removed,
      null::jsonb as gif
    from public.reviews review
    where review.profile_id = target_profile
    union all
    select
      'DIARY'::text,
      entry.id,
      coalesce(entry.note, '')::text,
      entry.game_slug::text,
      entry.created_at::timestamptz,
      false,
      null::jsonb
    from public.diary_entries entry
    where entry.profile_id = target_profile
    union all
    select
      'LIST'::text,
      list.id,
      list.name::text,
      coalesce(list.description, '')::text,
      list.created_at::timestamptz,
      false,
      null::jsonb
    from public.game_lists list
    where list.profile_id = target_profile
    union all
    select
      'PROFILE_COMMENT'::text,
      comment.id,
      comment.body::text,
      coalesce('@' || wall.username, '')::text,
      comment.created_at::timestamptz,
      comment.deleted_at is not null,
      comment.gif
    from public.profile_comments comment
    join public.profiles wall on wall.id = comment.profile_id
    where comment.author_id = target_profile
    union all
    select
      'CONTENT_COMMENT'::text,
      comment.id,
      comment.body::text,
      comment.content_type::text,
      comment.created_at::timestamptz,
      comment.deleted_at is not null,
      comment.gif
    from public.content_comments comment
    where comment.author_id = target_profile
    union all
    select
      'SCREENSHOT'::text,
      shot.id,
      coalesce(shot.description, '')::text,
      shot.game_slug::text,
      shot.created_at::timestamptz,
      shot.deleted_at is not null,
      null::jsonb
    from public.screenshots shot
    where shot.profile_id = target_profile
  ) written
  where (select private.is_moderator())
  order by written.created_at desc
  limit least(greatest(coalesce(max_rows, 24), 1), 50)
$function$;
REVOKE ALL ON FUNCTION public.moderation_account_content(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_account_content(uuid, integer)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 4. The index, the tables and the functions.
-- ---------------------------------------------------------------------------

DROP INDEX IF EXISTS public.reports_one_open_arcade_app_idx;

-- CASCADE takes the functions whose arguments or results are these tables'
-- row types. Nothing outside Arcade depends on them: the two triggers above
-- were the only objects on other tables, and the last block below checks
-- that nothing named after Arcade is left.
DROP TABLE IF EXISTS
  public.arcade_app_events, public.arcade_app_media, public.arcade_apps,
  public.arcade_dev_overrides, public.arcade_grants, public.arcade_listings,
  public.arcade_notices, public.arcade_plays, public.arcade_releases,
  public.arcade_reviews, public.arcade_url_checks,
  private.arcade_address_facts, private.arcade_data_events,
  private.arcade_developer_terms, private.arcade_domain_facts,
  private.arcade_flags, private.arcade_host_denylist,
  private.arcade_network_denylist, private.arcade_origin_domains,
  private.arcade_origins, private.arcade_publisher_blocks,
  private.arcade_publishers, private.arcade_report_context,
  private.arcade_rereview_weeks, private.arcade_retired_slugs,
  private.arcade_reviewers, private.arcade_settings
  CASCADE;

-- What is left of 0127 to 0132's functions: every function in public and
-- private with arcade as a word of its name (arcade_*, *_arcade_*,
-- *_arcade). None of them is depended on, so no CASCADE.
DO $functions$
DECLARE
  target regprocedure;
BEGIN
  FOR target IN
    SELECT p.oid::regprocedure
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname IN ('public', 'private')
       AND p.proname ~ '(^|_)arcade(_|$)'
  LOOP
    EXECUTE format('DROP FUNCTION %s', target);
  END LOOP;
END
$functions$;

-- ---------------------------------------------------------------------------
-- 5. The CHECKs, without Arcade. NOT VALID as 0128 left them: the rows
-- that matched the dropped values are gone, and nothing else changes.
-- ---------------------------------------------------------------------------

-- 0128's, without the arcade_ prefix: a notice from nobody is a
-- moderation notice.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_system_actor_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_system_actor_check
  CHECK (
    actor_id IS NOT NULL
    OR starts_with(kind, 'moderation_')
  ) NOT VALID;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind = ANY (ARRAY['follow'::text, 'review_like'::text, 'list_like'::text, 'journal_like'::text, 'profile_comment'::text, 'profile_comment_like'::text, 'post_comment'::text, 'post_comment_like'::text, 'screenshot_like'::text, 'screenshot_comment'::text, 'screenshot_comment_like'::text, 'mineral_transfer'::text, 'moderation_comment_removed'::text, 'moderation_screenshot_removed'::text, 'moderation_review_removed'::text, 'moderation_entry_removed'::text, 'moderation_list_removed'::text, 'moderation_warning'::text, 'moderation_suspended'::text, 'moderation_reinstated'::text, 'award_like'::text, 'list_collaborator'::text])) NOT VALID;

ALTER TABLE public.moderation_actions
  DROP CONSTRAINT IF EXISTS moderation_actions_type_check;
ALTER TABLE public.moderation_actions
  ADD CONSTRAINT moderation_actions_type_check CHECK (action IN (
    'REPORT_REVIEWING', 'REPORT_RESOLVED', 'REPORT_DISMISSED',
    'REPORT_RELEASED', 'REPORT_REOPENED',
    'USER_WARNED', 'USER_BANNED', 'USER_UNBANNED',
    'USER_VERIFIED', 'USER_UNVERIFIED', 'USER_ORG_REVOKED',
    'COMMENT_REMOVED', 'SCREENSHOT_REMOVED', 'REVIEW_REMOVED',
    'ENTRY_REMOVED', 'LIST_REMOVED',
    'SPOILER_MARKED', 'SPOILER_UNMARKED'
  )) NOT VALID;

-- ---------------------------------------------------------------------------
-- 6. SCAM, out of the report reasons.
-- ---------------------------------------------------------------------------

DO $reasons$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum
     WHERE enumtypid = 'public."ReportReason"'::regtype AND enumlabel = 'SCAM'
  ) THEN
    RETURN;
  END IF;
  UPDATE public.reports SET reason = 'OTHER' WHERE reason::text = 'SCAM';
  ALTER TYPE public."ReportReason" RENAME TO "ReportReason_retired";
  CREATE TYPE public."ReportReason" AS ENUM (
    'HARASSMENT', 'HATE_SPEECH', 'SPAM', 'IMPERSONATION', 'SEXUAL_CONTENT',
    'CHILD_SAFETY', 'SELF_HARM', 'VIOLENCE', 'PRIVACY', 'OTHER', 'SPOILER'
  );
  ALTER TABLE public.reports
    ALTER COLUMN reason TYPE public."ReportReason"
    USING reason::text::public."ReportReason";
  DROP TYPE public."ReportReason_retired";
END
$reasons$;

-- Rewrites moderation_reports' catalogue row without changing it, so each
-- session compiles it again (moderation_cases was replaced above).
ALTER FUNCTION public.moderation_reports(text, text, text, text, integer, integer, boolean, uuid[])
  SET search_path = '';

-- ---------------------------------------------------------------------------
-- 7. Nothing of Arcade is left.
-- ---------------------------------------------------------------------------

DO $check$
DECLARE
  leftover text;
BEGIN
  SELECT string_agg(name, ', ') INTO leftover FROM (
    SELECT c.oid::regclass::text AS name
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname IN ('public', 'private') AND c.relname ~* 'arcade'
    UNION ALL
    SELECT p.oid::regprocedure::text
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname IN ('public', 'private')
       AND (p.proname ~* 'arcade' OR p.prosrc ~* 'arcade')
    UNION ALL
    SELECT tgname FROM pg_trigger WHERE tgname ~* 'arcade'
    UNION ALL
    SELECT polname FROM pg_policy WHERE polname ~* 'arcade'
    UNION ALL
    SELECT conname FROM pg_constraint
     WHERE conname ~* 'arcade' OR pg_get_constraintdef(oid) ~* 'arcade'
    UNION ALL
    SELECT policyname FROM pg_policies
     WHERE coalesce(qual, '') ~* 'arcade' OR coalesce(with_check, '') ~* 'arcade'
    UNION ALL
    SELECT 'ReportReason.' || enumlabel FROM pg_enum
     WHERE enumtypid = 'public."ReportReason"'::regtype AND enumlabel = 'SCAM'
  ) left_behind;
  IF leftover IS NOT NULL THEN
    RAISE EXCEPTION 'Arcade objects left: %', leftover;
  END IF;
END
$check$;
