-- What the moderation console and the follow requests needed after 0116, and
-- the game rating a deleted review used to take with it.
--
--  1. Approving follow requests is not following. The follow limit (30 in five
--     minutes) charged every row inserted into `follows` to the session that
--     inserted it, and the approval paths insert the requester's follow under
--     the approver's session: opening a private account with 31 waiting
--     requests, or approving the 31st in five minutes, failed with 53400. The
--     requester already paid when the request was filed.
--  2. `review_all_follow_requests(approve)` answers every waiting request in
--     one statement, with the effects of `review_follow_request` for each.
--  3. Who removed a comment: `removed_by_staff` on both comment tables, set by
--     the staff removal functions and never by the author's delete, returned
--     by `get_content_comments` and backfilled from the audit log.
--  4. One open report per person per thing, for every kind. Only profiles and
--     profile comments had a unique index; the other kinds relied on a read in
--     the API that two racing requests both pass. Existing duplicates are
--     closed first (the oldest stays open).
--  5. Deleting or removing a review gives the game's rating back to the review
--     that set it before, and leaves it alone when the review never set it.
--  6. The console: a "taken by me" view and count, reading reports by id, and
--     audit lines that say what content they were about.
--  7. People search can leave suspended accounts out with one call per query
--     instead of one per profile.
--
-- Every existing function keeps its positional parameters. Where a reader
-- grew a parameter (moderation_reports) or a result column
-- (moderation_report_counts, moderation_audit_log, get_content_comments) the
-- old one is dropped and recreated in this transaction, because an overload
-- with defaults would make the existing named calls ambiguous and CREATE OR
-- REPLACE cannot change a result. Callers name their columns or select *, so
-- the build running before this one keeps working; none of these readers is
-- called by the build in production before 0116 either.
--
-- Safe to run twice: columns, constraints and indexes are guarded, functions
-- are replaced, the backfill and the duplicate cleanup find nothing the
-- second time.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. Approving a follow request is not a follow by the approver.
-- ---------------------------------------------------------------------------

-- The same trigger guards `follow_requests` (the requester filing one) and
-- `follows`. A follow whose followed account is the caller can only come from
-- an approval: `review_follow_request`, `review_all_follow_requests` and
-- `set_profile_privacy(false)` write it under the approver's session, and
-- nobody can follow themselves (`follows_no_self_check`) or insert a follow
-- directly (no insert grant or policy). The nested IF matters: a
-- `follow_requests` row has no `following_id`, and PL/pgSQL only resolves the
-- field when the inner condition runs.
CREATE OR REPLACE FUNCTION private.rate_limit_follow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  if tg_table_name = 'follows' then
    if new.following_id = private.current_profile_id() then
      return new;
    end if;
  end if;
  -- Counts the follow, not the unfollow: the notification fires on the way in,
  -- so a follow and unfollow loop is what this is for.
  perform private.claim_rate_limit('follow', 30, interval '5 minutes');
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.rate_limit_follow() FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 2. Answering every waiting follow request at once.
-- ---------------------------------------------------------------------------

-- What `review_follow_request` does for one requester, for all of them: the
-- requests waiting on the caller are removed, and on approval each requester
-- follows the caller. The follows go through the same triggers (the `follow`
-- notification to the caller, where the caller's preference allows it, and
-- the suspension and second-factor check on `follows`), so an approval asks
-- for the second factor exactly when the single version would, and a decline,
-- which only deletes requests, does not. A null answer is refused rather than
-- read as a decline, since it would empty the whole list. Returns how many
-- requests were answered.
CREATE OR REPLACE FUNCTION public.review_all_follow_requests(approve boolean)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
  answered integer;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if approve is null then
    raise exception 'approve must be true or false' using errcode = '22023';
  end if;

  with removed as (
    delete from public.follow_requests
     where target_id = caller
    returning requester_id
  ), followed as (
    insert into public.follows(follower_id, following_id)
    select requester_id, caller from removed where approve
    on conflict do nothing
    returning 1
  )
  select count(*)::integer into answered from removed;
  return answered;
end;
$$;
REVOKE ALL ON FUNCTION public.review_all_follow_requests(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_all_follow_requests(boolean)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 3. Who removed a comment.
-- ---------------------------------------------------------------------------

-- A removed comment stays in its thread as a tombstone so its replies keep
-- their place, and the tombstone could only say "removed": the author's own
-- delete and a moderator's removal looked the same. Only the staff functions
-- below set this; the author's and the wall owner's deletes leave it false.
-- Readable like the rest of the row (a table-level grant on content_comments,
-- the table's grants on profile_comments); neither table has an update policy
-- for the API roles, so nobody writes it but those functions.
ALTER TABLE public.content_comments
  ADD COLUMN IF NOT EXISTS removed_by_staff boolean NOT NULL DEFAULT false;
ALTER TABLE public.profile_comments
  ADD COLUMN IF NOT EXISTS removed_by_staff boolean NOT NULL DEFAULT false;

-- Only something removed can have been removed by staff.
ALTER TABLE public.content_comments
  DROP CONSTRAINT IF EXISTS content_comments_removed_by_staff_check;
ALTER TABLE public.content_comments
  ADD CONSTRAINT content_comments_removed_by_staff_check
  CHECK (NOT removed_by_staff OR deleted_at IS NOT NULL);
ALTER TABLE public.profile_comments
  DROP CONSTRAINT IF EXISTS profile_comments_removed_by_staff_check;
ALTER TABLE public.profile_comments
  ADD CONSTRAINT profile_comments_removed_by_staff_check
  CHECK (NOT removed_by_staff OR deleted_at IS NOT NULL);

-- The removals already made. Every COMMENT_REMOVED line is a staff removal
-- that happened (the functions return early, without a line, for a comment
-- already deleted), and names the comment in `comment_id`. Matched as text so
-- an odd legacy value cannot fail the migration.
DO $$
declare
  content_marked integer;
  profile_marked integer;
begin
  update public.content_comments c
     set removed_by_staff = true
    from public.moderation_actions a
   where a.action = 'COMMENT_REMOVED'
     and a.metadata ->> 'comment_id' = c.id::text
     and c.deleted_at is not null
     and not c.removed_by_staff;
  get diagnostics content_marked = row_count;
  update public.profile_comments c
     set removed_by_staff = true
    from public.moderation_actions a
   where a.action = 'COMMENT_REMOVED'
     and a.metadata ->> 'comment_id' = c.id::text
     and c.deleted_at is not null
     and not c.removed_by_staff;
  get diagnostics profile_marked = row_count;
  raise notice 'marked % content comments and % profile comments as removed by staff',
    content_marked, profile_marked;
end;
$$;

CREATE OR REPLACE FUNCTION public.moderate_content_comment(
  target_comment uuid,
  reason text DEFAULT NULL,
  target_report uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  comment_row public.content_comments;
  clean_reason text := nullif(trim(reason), '');
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  select * into comment_row
  from public.content_comments
  where id = target_comment
  for update;
  if comment_row.id is null then
    raise exception 'comment not found' using errcode = 'P0002';
  end if;
  perform private.assert_moderation_target(comment_row.author_id);
  if comment_row.deleted_at is not null then return false; end if;

  -- The body check constraint on this table insists a deleted row is empty, so
  -- the two have to move together.
  update public.content_comments
  set body = '', deleted_at = now(), updated_at = now(), removed_by_staff = true
  where id = target_comment;
  delete from public.content_likes
  where content_type = 'content_comment' and content_id = target_comment;

  if target_report is not null then
    update public.reports
    set
      status = 'RESOLVED',
      reviewed_by = private.current_profile_id(),
      moderator_note = clean_reason,
      reviewed_at = now(),
      updated_at = now()
    where id = target_report
      and content_type = 'CONTENT_COMMENT'
      and content_id = target_comment;
  end if;

  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(),
    comment_row.author_id,
    target_report,
    'COMMENT_REMOVED',
    clean_reason,
    jsonb_build_object(
      'comment_id', target_comment,
      'content_type', comment_row.content_type,
      'content_id', comment_row.content_id
    )
  );

  insert into public.notifications(
    recipient_id, actor_id, kind, target_id, target_title
  ) values (
    comment_row.author_id,
    private.current_profile_id(),
    'moderation_comment_removed',
    target_comment,
    coalesce(clean_reason, 'Removido por violar as regras da comunidade.')
  )
  on conflict (recipient_id, actor_id, kind, target_id)
    do update set
      target_title = excluded.target_title,
      created_at = excluded.created_at,
      read_at = null;
  return true;
end;
$$;

CREATE OR REPLACE FUNCTION public.moderate_profile_comment(
  target_comment uuid,
  reason text DEFAULT NULL,
  target_report uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  comment_row public.profile_comments;
  clean_reason text := nullif(trim(reason), '');
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  select * into comment_row
  from public.profile_comments
  where id = target_comment
  for update;
  if comment_row.id is null then
    raise exception 'comment not found' using errcode = 'P0002';
  end if;
  perform private.assert_moderation_target(comment_row.author_id);
  if comment_row.deleted_at is not null then return false; end if;

  update public.profile_comments
  set body = '', deleted_at = now(), updated_at = now(), removed_by_staff = true
  where id = target_comment;
  delete from public.content_likes
  where content_type = 'profile_comment' and content_id = target_comment;

  if target_report is not null then
    update public.reports
    set
      status = 'RESOLVED',
      reviewed_by = private.current_profile_id(),
      moderator_note = clean_reason,
      reviewed_at = now(),
      updated_at = now()
    where id = target_report
      and content_type = 'PROFILE_COMMENT'
      and content_id = target_comment;
  end if;

  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(),
    comment_row.author_id,
    target_report,
    'COMMENT_REMOVED',
    clean_reason,
    jsonb_build_object(
      'comment_id', target_comment,
      'profile_id', comment_row.profile_id
    )
  );

  insert into public.notifications(
    recipient_id, actor_id, kind, target_id, target_title
  ) values (
    comment_row.author_id,
    private.current_profile_id(),
    'moderation_comment_removed',
    target_comment,
    coalesce(clean_reason, 'Removido por violar as regras da comunidade.')
  )
  on conflict (recipient_id, actor_id, kind, target_id)
    do update set
      target_title = excluded.target_title,
      created_at = excluded.created_at,
      read_at = null;
  return true;
end;
$$;

-- Gains `removed_by_staff` at the end; callers name the columns they read.
DROP FUNCTION IF EXISTS public.get_content_comments(text, uuid);
CREATE OR REPLACE FUNCTION public.get_content_comments(target_type text, target_id uuid)
RETURNS TABLE(id uuid, public_id text, parent_id uuid, author_id uuid, body text, deleted_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone, username text, display_name text, avatar_url text, verified boolean, like_count bigint, liked_by_viewer boolean, contains_spoilers boolean, removed_by_staff boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select comment.id, comment.public_id, comment.parent_id, comment.author_id,
    comment.body::text, comment.deleted_at, comment.created_at, comment.updated_at,
    author.username::text, author.display_name::text, author.avatar_url::text,
    author.verified, count(likes.profile_id)::bigint,
    coalesce(bool_or(likes.profile_id = private.current_profile_id()), false),
    comment.contains_spoilers, comment.removed_by_staff
  from public.content_comments comment
  join public.profiles author on author.id = comment.author_id
  left join public.content_likes likes
    on likes.content_type = 'content_comment' and likes.content_id = comment.id
  where comment.content_type = target_type and comment.content_id = target_id
    and public.content_comments_visible(target_type, target_id)
    and not public.author_hidden_from_viewer(comment.author_id)
  group by comment.id, author.username, author.display_name, author.avatar_url,
    author.verified
  order by comment.created_at
$$;
REVOKE ALL ON FUNCTION public.get_content_comments(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_content_comments(text, uuid)
  TO uloggd_anon, uloggd_authenticated, uloggd_backend;

-- The console's preview of a reported comment says who removed it, too.
CREATE OR REPLACE FUNCTION private.moderation_report_target(report_kind text, report_content uuid, report_account uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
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
          'igdb_id', s.igdb_id, 'game_slug', s.game_slug, 'created_at', s.created_at,
          'owner', private.moderation_party(s.profile_id))
         from public.screenshots s where s.id = report_content),
      jsonb_build_object('kind', 'SCREENSHOT', 'id', report_content, 'exists', false))
    when 'CONTENT_COMMENT' then coalesce(
      (select jsonb_build_object('kind', 'CONTENT_COMMENT', 'id', c.id, 'public_id', c.public_id,
          'exists', true, 'deleted', c.deleted_at is not null, 'deleted_at', c.deleted_at,
          'removed_by_staff', c.removed_by_staff,
          'title', null, 'excerpt', c.body, 'contains_spoilers', c.contains_spoilers,
          'parent_id', c.parent_id, 'created_at', c.created_at,
          'owner', private.moderation_party(c.author_id),
          'posted_on', private.moderation_post_ref(c.content_type, c.content_id))
         from public.content_comments c where c.id = report_content),
      jsonb_build_object('kind', 'CONTENT_COMMENT', 'id', report_content, 'exists', false))
    when 'PROFILE_COMMENT' then coalesce(
      (select jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', c.id, 'public_id', c.public_id,
          'exists', true, 'deleted', c.deleted_at is not null, 'deleted_at', c.deleted_at,
          'removed_by_staff', c.removed_by_staff,
          'title', null, 'excerpt', c.body, 'contains_spoilers', c.contains_spoilers,
          'parent_id', c.parent_id, 'created_at', c.created_at,
          'owner', private.moderation_party(c.author_id),
          'posted_on', private.moderation_post_ref('profile', c.profile_id))
         from public.profile_comments c where c.id = report_content),
      jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', report_content, 'exists', false))
    else jsonb_build_object('kind', report_kind, 'id', report_content, 'exists', false)
  end
$$;
REVOKE ALL ON FUNCTION private.moderation_report_target(text, uuid, uuid) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 4. One open report per person per thing, for every kind.
-- ---------------------------------------------------------------------------

-- Held until the end of the migration so no report can be filed between the
-- cleanup and the index that keeps it clean. The table is small, and the
-- index build below takes a lock that blocks writes anyway.
LOCK TABLE public.reports IN SHARE ROW EXCLUSIVE MODE;

-- Duplicates already filed: the oldest open report (OPEN or REVIEWING) of
-- each person about each item stays, the others are dismissed with a note
-- naming the one kept. No audit line is written, since no moderator decided
-- it; `decided_by` stays empty (the trigger reads the migration's empty
-- session) and `reviewed_by` keeps whoever had taken the report. The note
-- comes first so a long existing note is what gets cut at the column's 1000
-- characters, not the reason the report closed.
DO $$
declare closed integer;
begin
  with ranked as (
    select r.id,
      first_value(r.id) over same_item as kept,
      row_number() over same_item as place
    from public.reports r
    where r.content_type in ('REVIEW', 'LIST', 'SCREENSHOT', 'DIARY', 'CONTENT_COMMENT')
      and r.content_id is not null
      and r.status in ('OPEN', 'REVIEWING')
    window same_item as (
      partition by r.reporter_id, r.content_type, r.content_id
      order by r.created_at, r.id
    )
  )
  update public.reports r
     set status = 'DISMISSED',
         moderator_note = left(
           'Closed automatically as a duplicate of report ' || ranked.kept
             || ', filed earlier by the same person about the same content.'
             || coalesce(E'\n\n' || nullif(r.moderator_note, ''), ''),
           1000),
         reviewed_at = now(),
         updated_at = now()
    from ranked
   where ranked.id = r.id
     and ranked.place > 1;
  get diagnostics closed = row_count;
  raise notice 'dismissed % duplicate open reports', closed;
end;
$$;

-- The API reads for an open report before filing and answers 409 when it
-- finds one; two requests racing past that read now meet this index, and the
-- insert fails with 23505 (unique_violation), which the reports route and
-- `fromDatabase` both answer as 409 conflict. Profiles and profile comments
-- keep their own indexes (reports_one_open_profile_idx,
-- reports_one_open_profile_comment_idx).
CREATE UNIQUE INDEX IF NOT EXISTS reports_one_open_content_idx
  ON public.reports (reporter_id, content_type, content_id)
  WHERE content_type IN ('REVIEW', 'LIST', 'SCREENSHOT', 'DIARY', 'CONTENT_COMMENT')
    AND status IN ('OPEN', 'REVIEWING');

-- ---------------------------------------------------------------------------
-- 5. A deleted review gives the game's rating back.
-- ---------------------------------------------------------------------------

-- `create_review` writes the game's rating (`user_games.quick_rating`, in the
-- card's steps of ten) from a rated review, and `update_review` from the
-- newest review when its score changes. Deleting or removing any review used
-- to clear it, text-only ones included, so deleting a comment-only review
-- erased stars the person had set by hand. Now a removed review touches the
-- rating only when it was the rating's source: it carried a score, no newer
-- review of the game carries one, and the card still shows that score as
-- create_review rounds it. Then the rating falls back to the newest remaining
-- rated review, or to none when no rated review is left. Called with the
-- removed row, after the delete, by `delete_review` and `moderate_post`;
-- `r.id <> removed.id` keeps it right if it is ever called before.
CREATE OR REPLACE FUNCTION private.release_review_rating(removed public.reviews)
RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
declare
  shown integer;
  fallback integer;
begin
  if removed.id is null or removed.rating is null then
    return;
  end if;
  if exists (
    select 1 from public.reviews later
     where later.profile_id = removed.profile_id
       and later.igdb_id = removed.igdb_id
       and later.id <> removed.id
       and later.rating is not null
       and (later.created_at, later.id) > (removed.created_at, removed.id)
  ) then
    return;
  end if;

  shown := least(100, greatest(10, round(removed.rating / 10.0)::integer * 10));
  select least(100, greatest(10, round(r.rating / 10.0)::integer * 10))
    into fallback
    from public.reviews r
   where r.profile_id = removed.profile_id
     and r.igdb_id = removed.igdb_id
     and r.id <> removed.id
     and r.rating is not null
   order by r.created_at desc, r.id desc
   limit 1;

  update public.user_games
     set quick_rating = fallback, updated_at = now()
   where profile_id = removed.profile_id
     and igdb_id = removed.igdb_id
     and quick_rating = shown
     and fallback is distinct from shown;
end;
$$;
REVOKE ALL ON FUNCTION private.release_review_rating(public.reviews) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.delete_review(review_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare removed public.reviews;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  delete from public.reviews
   where id = review_id and profile_id = private.current_profile_id()
  returning * into removed;
  if removed.id is null then
    return false;
  end if;
  perform private.release_review_rating(removed);
  return true;
end;
$$;

CREATE OR REPLACE FUNCTION public.moderate_post(
  post_kind text,
  target_post uuid,
  reason text DEFAULT NULL,
  target_report uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  author uuid;
  removed_review public.reviews;
  clean_reason text := nullif(trim(reason), '');
  notice text;
  logged text;
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if post_kind not in ('REVIEW', 'DIARY', 'LIST') then
    raise exception 'invalid content kind' using errcode = '22023';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  if post_kind = 'REVIEW' then
    select profile_id into author
    from public.reviews where id = target_post for update;
    notice := 'moderation_review_removed';
    logged := 'REVIEW_REMOVED';
  elsif post_kind = 'DIARY' then
    select profile_id into author
    from public.diary_entries where id = target_post for update;
    notice := 'moderation_entry_removed';
    logged := 'ENTRY_REMOVED';
  else
    select profile_id into author
    from public.game_lists where id = target_post for update;
    notice := 'moderation_list_removed';
    logged := 'LIST_REMOVED';
  end if;

  if author is null then
    raise exception 'content not found' using errcode = 'P0002';
  end if;
  perform private.assert_moderation_target(author);

  if post_kind = 'REVIEW' then
    delete from public.reviews where id = target_post
    returning * into removed_review;
    -- The rating the review set on the library card goes back to what it was
    -- before, the way it does when the author deletes their own.
    perform private.release_review_rating(removed_review);
  elsif post_kind = 'DIARY' then
    delete from public.diary_entries where id = target_post;
  else
    delete from public.game_lists where id = target_post;
  end if;

  if target_report is not null then
    update public.reports
    set
      status = 'RESOLVED',
      reviewed_by = private.current_profile_id(),
      moderator_note = clean_reason,
      reviewed_at = now(),
      updated_at = now()
    where id = target_report and content_id = target_post;
  end if;

  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(), author, target_report, logged, clean_reason,
    jsonb_build_object('content_id', target_post, 'kind', post_kind)
  );

  insert into public.notifications(
    recipient_id, actor_id, kind, target_id, target_title
  ) values (
    author, private.current_profile_id(), notice, target_post,
    coalesce(clean_reason, 'Removido por violar as regras da comunidade.')
  )
  on conflict (recipient_id, actor_id, kind, target_id)
    do update set
      target_title = excluded.target_title,
      created_at = excluded.created_at,
      read_at = null;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. The console: my reports, reports by id, and what an audit line was about.
-- ---------------------------------------------------------------------------

-- Two filters join the queue. `taken_by_me` reads the REVIEWING reports the
-- caller has taken (`reviewed_by`), whatever `report_status` says, in the
-- active order; `report_ids` reads the reports named (at most 100), in any
-- status unless `taken_by_me` narrows it, which is how an audit line links to
-- its report whatever has happened to it since. Reason and kind filters still
-- apply to both. Everything else is 0116's queue.
DROP FUNCTION IF EXISTS public.moderation_reports(text, text, text, text, integer, integer);
CREATE OR REPLACE FUNCTION public.moderation_reports(
  report_status text DEFAULT 'OPEN',
  report_reason text DEFAULT NULL,
  target_kind text DEFAULT NULL,
  sort text DEFAULT NULL,
  page_limit integer DEFAULT 12,
  page_offset integer DEFAULT 0,
  taken_by_me boolean DEFAULT false,
  report_ids uuid[] DEFAULT NULL
)
RETURNS TABLE(
  id uuid,
  reporter_id uuid,
  target_profile_id uuid,
  content_type text,
  content_id uuid,
  reason text,
  details text,
  status text,
  created_at timestamptz,
  updated_at timestamptz,
  moderator_note text,
  reviewed_at timestamptz,
  reviewed_by uuid,
  decided_by uuid,
  critical boolean,
  same_target_open integer,
  same_account_open integer,
  total_count bigint,
  target jsonb,
  reporter jsonb,
  reviewer jsonb,
  decider jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
declare
  wanted_status text := coalesce(report_status, 'OPEN');
  mine boolean := coalesce(taken_by_me, false);
  caller uuid := private.current_profile_id();
  active boolean;
  oldest boolean;
begin
  if not (select private.is_moderator()) then
    return;
  end if;
  if wanted_status not in ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED', 'ALL') then
    raise exception 'invalid report status' using errcode = '22023';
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
  if sort is not null and sort not in ('oldest', 'newest') then
    raise exception 'invalid sort' using errcode = '22023';
  end if;
  if coalesce(cardinality(report_ids), 0) > 100 then
    raise exception 'at most 100 report ids' using errcode = '22023';
  end if;
  active := mine or wanted_status in ('OPEN', 'REVIEWING');
  oldest := coalesce(sort = 'oldest', active);

  return query
  with filtered as (
    select r.*,
      r.reason::text in ('CHILD_SAFETY', 'SELF_HARM', 'VIOLENCE') as is_critical
    from public.reports r
    where case
        when mine then r.status = 'REVIEWING' and r.reviewed_by = caller
        when report_ids is not null then true
        else wanted_status = 'ALL' or r.status::text = wanted_status
      end
      and (report_ids is null or r.id = any(report_ids))
      and (report_reason is null or r.reason::text = report_reason)
      and (target_kind is null or coalesce(r.content_type, 'PROFILE') = target_kind)
  ),
  page as (
    select f.*,
      count(*) over () as total,
      row_number() over (order by
        case when active and f.is_critical then 0 else 1 end,
        case when oldest then f.created_at end asc,
        case when not oldest then f.created_at end desc,
        f.id) as place
    from filtered f
    order by place
    limit greatest(1, least(coalesce(page_limit, 12), 100))
    offset greatest(0, coalesce(page_offset, 0))
  )
  select p.id, p.reporter_id, p.target_profile_id, p.content_type::text, p.content_id,
    p.reason::text, p.details::text, p.status::text, p.created_at, p.updated_at,
    p.moderator_note::text, p.reviewed_at, p.reviewed_by, p.decided_by,
    p.is_critical,
    (select count(*)::integer from public.reports other
      where other.id <> p.id
        and other.status in ('OPEN', 'REVIEWING')
        and case when p.content_id is not null
          then other.content_id = p.content_id
               and other.content_type is not distinct from p.content_type
          else coalesce(other.content_type, 'PROFILE') = 'PROFILE'
               and other.target_profile_id = p.target_profile_id
        end),
    (select count(*)::integer from public.reports other
      where other.id <> p.id
        and other.status in ('OPEN', 'REVIEWING')
        and other.target_profile_id = p.target_profile_id),
    p.total,
    private.moderation_report_target(p.content_type::text, p.content_id, p.target_profile_id),
    private.moderation_party(p.reporter_id),
    private.moderation_party(p.reviewed_by),
    private.moderation_party(p.decided_by)
  from page p
  order by p.place;
end;
$$;
REVOKE ALL ON FUNCTION public.moderation_reports(text, text, text, text, integer, integer, boolean, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_reports(text, text, text, text, integer, integer, boolean, uuid[])
  TO uloggd_authenticated, uloggd_backend;

-- The status tabs' counts, plus `mine`: how many of the REVIEWING reports
-- under the same filters the caller has taken, the "Minhas" view's count. It
-- is 0 on every other row, because only a report under review is anybody's.
DROP FUNCTION IF EXISTS public.moderation_report_counts(text, text);
CREATE OR REPLACE FUNCTION public.moderation_report_counts(
  report_reason text DEFAULT NULL,
  target_kind text DEFAULT NULL
)
RETURNS TABLE(status text, report_count bigint, mine bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select s.value::text, count(r.id),
    count(r.id) filter (
      where s.value = 'REVIEWING' and r.reviewed_by = private.current_profile_id()
    )
  from unnest(enum_range(null::public."ReportStatus")) as s(value)
  left join public.reports r
    on r.status = s.value
   and (report_reason is null or r.reason::text = report_reason)
   and (target_kind is null or coalesce(r.content_type, 'PROFILE') = target_kind)
  where (select private.is_moderator())
  group by s.value
  order by s.value
$$;
REVOKE ALL ON FUNCTION public.moderation_report_counts(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_report_counts(text, text)
  TO uloggd_authenticated, uloggd_backend;

-- What an audit line was about, in the shape the console's links already read
-- (`kind`, `id`, `exists`, `public_id`, `deleted`, `username`, `posted_on`):
-- posts through `moderation_post_ref`, comments with the post or wall they
-- hang from, profiles with their handle. A removed review, session or list is
-- deleted, so it answers `exists: false` and has no public id left to link to.
CREATE OR REPLACE FUNCTION private.moderation_content_ref(ref_kind text, ref_content uuid, ref_account uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;
REVOKE ALL ON FUNCTION private.moderation_content_ref(text, uuid, uuid) FROM PUBLIC;

-- The audit log gains `content`: what the line acted on, from its metadata
-- (a comment, a screenshot, or a post with its kind) or else from the report
-- it names, and null for decisions about an account, whose target columns
-- already say who. `report_id` was already there for the link to the report.
DROP FUNCTION IF EXISTS public.moderation_audit_log(uuid, text, text, integer, integer);
CREATE OR REPLACE FUNCTION public.moderation_audit_log(
  by_moderator uuid DEFAULT NULL,
  with_action text DEFAULT NULL,
  target_handle text DEFAULT NULL,
  page_limit integer DEFAULT 12,
  page_offset integer DEFAULT 0
)
RETURNS TABLE(
  id uuid,
  moderator_id uuid,
  moderator_username text,
  moderator_display_name text,
  moderator_avatar_url text,
  moderator_deleted boolean,
  target_profile_id uuid,
  target_username text,
  target_display_name text,
  target_avatar_url text,
  report_id uuid,
  action text,
  reason text,
  metadata jsonb,
  created_at timestamptz,
  total_count bigint,
  content jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select line.id, line.moderator_id, line.moderator_username, line.moderator_display_name,
    line.moderator_avatar_url, line.moderator_deleted, line.target_profile_id,
    line.target_username, line.target_display_name, line.target_avatar_url,
    line.report_id, line.action, line.reason, line.metadata, line.created_at,
    line.total_count,
    private.moderation_content_ref(
      line.ref_kind,
      case when line.ref_content ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then line.ref_content::uuid end,
      line.ref_account)
  from (
    select a.id, a.moderator_id, m.username::text as moderator_username,
      m.display_name::text as moderator_display_name,
      m.avatar_url::text as moderator_avatar_url,
      a.moderator_id is null as moderator_deleted,
      a.target_profile_id, t.username::text as target_username,
      t.display_name::text as target_display_name,
      t.avatar_url::text as target_avatar_url,
      a.report_id, a.action::text as action, a.reason::text as reason, a.metadata,
      a.created_at,
      count(*) over () as total_count,
      case
        when a.metadata ? 'comment_id' then
          case when a.metadata ? 'content_type' then 'CONTENT_COMMENT' else 'PROFILE_COMMENT' end
        when a.metadata ? 'screenshot_id' then 'SCREENSHOT'
        when a.metadata ? 'kind' and a.metadata ? 'content_id' then a.metadata ->> 'kind'
        when report.id is not null then coalesce(report.content_type::text, 'PROFILE')
      end as ref_kind,
      case
        when a.metadata ? 'comment_id' then a.metadata ->> 'comment_id'
        when a.metadata ? 'screenshot_id' then a.metadata ->> 'screenshot_id'
        when a.metadata ? 'kind' and a.metadata ? 'content_id' then a.metadata ->> 'content_id'
        when report.id is not null then report.content_id::text
      end as ref_content,
      coalesce(report.target_profile_id, a.target_profile_id) as ref_account
    from public.moderation_actions a
    left join public.profiles m on m.id = a.moderator_id
    left join public.profiles t on t.id = a.target_profile_id
    left join public.reports report on report.id = a.report_id
    where (select private.is_moderator())
      and (by_moderator is null or a.moderator_id = by_moderator)
      and (nullif(btrim(coalesce(with_action, '')), '') is null or a.action = btrim(with_action))
      and (
        nullif(ltrim(btrim(coalesce(target_handle, '')), '@'), '') is null
        or lower(t.username) = lower(ltrim(btrim(target_handle), '@'))
      )
    order by a.created_at desc, a.id desc
    limit greatest(1, least(coalesce(page_limit, 12), 100))
    offset greatest(0, coalesce(page_offset, 0))
  ) line
  order by line.created_at desc, line.id desc
$$;
REVOKE ALL ON FUNCTION public.moderation_audit_log(uuid, text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_audit_log(uuid, text, text, integer, integer)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 7. Suspended accounts out of people search, in one call per query.
-- ---------------------------------------------------------------------------

-- The accounts `author_hidden_from_viewer` hides for being suspended: every
-- active suspension except the caller's own, and none at all for staff. Read
-- once per query, not once per profile: the people search can leave these out
-- with an anti-join against a few rows instead of calling
-- `profile_suspension` for every profile it matches, which with an empty query
-- is every profile there is. A suspension is already public one account at a
-- time (`profile_suspension` and the profile page answer anyone), so the set
-- says nothing new. ROWS tells the planner it is a handful, so it hashes it.
CREATE OR REPLACE FUNCTION public.hidden_suspended_profiles()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
ROWS 20
AS $$
  select state.profile_id
    from public.profile_moderation_state state
   where (state.banned_until is null or state.banned_until > now())
     and state.profile_id is distinct from private.current_profile_id()
     and not (select private.is_moderator())
$$;
REVOKE ALL ON FUNCTION public.hidden_suspended_profiles() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.hidden_suspended_profiles()
  TO uloggd_anon, uloggd_authenticated, uloggd_backend;
