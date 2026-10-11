-- What a review of 0116 and 0117 found in the moderation and cleanup rules.
--
--  1. Who may decide a report. `moderate_report` only asked whether the caller
--     was staff, so a moderator could take, resolve or dismiss a report about
--     themselves or about an admin, one at a time or through the console's
--     bulk decision (which calls it once per report). Nobody decides a report
--     about themselves now, a moderator decides reports about ordinary
--     accounts only, and an admin decides any other report.
--  2. An undo that would make two open reports. Reopening a closed report
--     while the same person has filed a newer one about the same item failed
--     on `reports_one_open_*` with 23505, which the console answered as an
--     internal error. It is refused as a conflict (55006) naming the status of
--     that newer report.
--  3. Editing a review follows the same source rule as writing and deleting
--     one: the newest review that carries a rating sets the game's rating. A
--     newer text-only review used to stop an edit of the rated one from
--     reaching the card, and deleting it then left a score no review carried.
--  4. A removal or spoiler mark that changes nothing (the comment or the
--     screenshot is already removed, the flag already set) still resolves the
--     report it names, with an audit line, and still answers false.
--  5. Deleting a comment or a post behaves the same whether or not it has
--     likes. `content_likes` refuses a mutation from a suspended account or a
--     session missing its second factor, and the 0116 cleanup triggers delete
--     likes under the caller's identity: deleting a liked comment failed for
--     an API key of a two-factor account (keys never carry the second factor)
--     or for a suspended author, while an unliked one went through. A removed
--     comment now keeps its likes on the tombstone (they go when the row is
--     deleted), and the check no longer applies to likes deleted by a trigger,
--     the cleanup that follows a deletion already allowed.
--  6. A comment named by an open report outlives the post it was on. Deleting
--     a review, session, list, screenshot or award deleted every comment under
--     it, and the evidence of a report still waiting with it; those comments
--     (and the comments they answer) now stay until the last open report about
--     them closes, then go. The one-time removal of comments left on deleted
--     posts, which 0116 used to run, runs here under the same rule; 0116 was
--     edited before it reached production so that it no longer runs its own.
--  7. Deletions that met halfway. Since 0116 deleting a post deletes the likes
--     on it, which belong to other people, and an account's deletion reaches
--     its posts only after its notification cascades. Deleting an author and
--     somebody who liked their review at the same moment locked the like and
--     its notification in opposite orders and deadlocked, and so did deleting
--     a liked post or comment while its liker deleted their account. Account
--     deletions now take their turn; before any cascade a deleted account's
--     comments go (its own, those on its wall, those under its posts), then
--     its likes and the likes on its posts; and the cleanups delete comments,
--     then likes, then notifications, in that same order. So do the removals
--     that delete a comment's likes themselves (a moderator's, and the delete
--     of a profile comment), which emptied the comment first and so cleared
--     its notifications before reaching its likes. A moderator's removal of a
--     comment or a screenshot also met its author's own account deletion
--     halfway (the content, then the author's profile row, against the
--     reverse); it takes the profile row first now.
--
-- The build running before this one keeps working: every replaced function
-- keeps its signature and result, the triggers are internal, and the only new
-- answers it can meet are refusals it already maps (42501 and 22023 for a
-- report outside the caller's reach, 55006 for the undo). An account deletion
-- may now wait for another one to finish instead of failing with a deadlock,
-- and a removal that meets the deletion of its author, or of the owner of the
-- post or wall it is on, waits for it and answers P0002 (already gone), as it
-- did for content deleted earlier.
--
-- Safe to run twice: functions are replaced, triggers dropped and recreated,
-- and the cleanup of comments left on deleted posts finds nothing the second
-- time.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1 and 2. Who decides a report, and an undo that would open a second one.
-- ---------------------------------------------------------------------------

-- The status of another open report by the same person about the same thing,
-- matched the way the unique indexes match it: profiles by account, comments
-- and posts by content. Null when there is none.
CREATE OR REPLACE FUNCTION private.reporter_open_status(report public.reports)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  select other.status::text
    from public.reports other
   where other.id <> report.id
     and other.reporter_id = report.reporter_id
     and other.status in ('OPEN', 'REVIEWING')
     and other.content_type is not distinct from report.content_type
     and case
       when report.content_id is null
         then other.target_profile_id is not distinct from report.target_profile_id
       else other.content_id = report.content_id
     end
   order by other.created_at desc, other.id desc
   limit 1
$$;
REVOKE ALL ON FUNCTION private.reporter_open_status(public.reports) FROM PUBLIC;

-- 0116's decision rules, with who may decide checked first. A moderator meets
-- `assert_moderation_target`, the rule every other action uses (ordinary
-- accounts only, never themselves). An admin is only kept from their own
-- reports: a report about another admin has to be decided by somebody, and
-- nobody outranks an admin. A report whose account is gone (target set null)
-- names nobody to protect. The bulk decision calls this once per report, so
-- the same rule holds there.
CREATE OR REPLACE FUNCTION public.moderate_report(
  target_report uuid,
  next_status text,
  note text DEFAULT NULL,
  expected_status text DEFAULT NULL
)
RETURNS public.reports
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  current_row public.reports;
  result public.reports;
  clean_note text := nullif(trim(note), '');
  action_name text;
  allowed boolean;
  other_status text;
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if next_status is null
     or next_status not in ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED') then
    raise exception 'invalid report status' using errcode = '22023';
  end if;
  if expected_status is not null
     and expected_status not in ('OPEN', 'REVIEWING', 'RESOLVED', 'DISMISSED') then
    raise exception 'invalid expected status' using errcode = '22023';
  end if;
  if char_length(coalesce(clean_note, '')) > 1000 then
    raise exception 'moderator note too long' using errcode = '22023';
  end if;

  select * into current_row
  from public.reports
  where id = target_report
  for update;
  if current_row.id is null then
    raise exception 'report not found' using errcode = 'P0002';
  end if;

  if current_row.target_profile_id is not null then
    if private.moderation_actor_role() = 'ADMIN' then
      if current_row.target_profile_id = private.current_profile_id() then
        raise exception 'cannot moderate yourself' using errcode = '22023';
      end if;
    else
      perform private.assert_moderation_target(current_row.target_profile_id);
    end if;
  end if;

  if expected_status is not null and current_row.status::text <> expected_status then
    raise exception 'report changed'
      using errcode = '55006', hint = current_row.status::text;
  end if;

  allowed := case current_row.status::text
    when 'OPEN' then next_status in ('REVIEWING', 'RESOLVED', 'DISMISSED')
    when 'REVIEWING' then next_status in ('RESOLVED', 'DISMISSED', 'OPEN')
      or (next_status = 'REVIEWING' and expected_status is not null)
    else next_status = 'REVIEWING' and expected_status is not null
  end;
  if not allowed then
    raise exception 'report already %', lower(current_row.status::text)
      using errcode = '55006', hint = current_row.status::text;
  end if;

  -- An undo puts a closed report back among the open ones, where a person has
  -- at most one per item. If the reporter filed again after this one closed,
  -- that newer report is the open one, and the undo is a conflict with it.
  if current_row.status::text in ('RESOLVED', 'DISMISSED') then
    other_status := private.reporter_open_status(current_row);
    if other_status is not null then
      raise exception 'the reporter has another open report about this'
        using errcode = '55006', hint = other_status;
    end if;
  end if;

  begin
    update public.reports
    set
      status = next_status::public."ReportStatus",
      -- Who took it. Deciding a report somebody had taken keeps their name
      -- here; `decided_by` (set by the trigger) says who closed it.
      reviewed_by = case
        when next_status = 'OPEN' then null
        when next_status = 'REVIEWING' then private.current_profile_id()
        else coalesce(
          case when current_row.status::text = 'REVIEWING' then current_row.reviewed_by end,
          private.current_profile_id()
        )
      end,
      moderator_note = coalesce(clean_note, moderator_note),
      reviewed_at = case
        when next_status in ('RESOLVED', 'DISMISSED') then now()
        else null
      end,
      updated_at = now()
    where id = target_report
    returning * into result;
  exception when unique_violation then
    -- The newer report was filed between the check above and this update.
    raise exception 'the reporter has another open report about this'
      using errcode = '55006',
            hint = coalesce(private.reporter_open_status(current_row), 'OPEN');
  end;

  action_name := case
    when next_status = 'OPEN' then 'REPORT_RELEASED'
    when next_status = 'REVIEWING'
      and current_row.status::text in ('RESOLVED', 'DISMISSED') then 'REPORT_REOPENED'
    when next_status = 'REVIEWING' then 'REPORT_REVIEWING'
    when next_status = 'RESOLVED' then 'REPORT_RESOLVED'
    else 'REPORT_DISMISSED'
  end;
  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(), result.target_profile_id, result.id,
    action_name, clean_note,
    jsonb_build_object('from', current_row.status::text, 'to', next_status)
  );
  return result;
end;
$$;
REVOKE ALL ON FUNCTION public.moderate_report(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_report(uuid, text, text, text)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 3. An edit follows the newest rated review, like a new review and a delete.
-- ---------------------------------------------------------------------------

-- 0116's update_review, with `later.rating is not null` in the newer-review
-- test: a text-only review written after the rated one never set the rating,
-- so it does not stop an edit of the rated one from setting it either.
CREATE OR REPLACE FUNCTION public.update_review(
  review_id uuid,
  review_rating integer DEFAULT NULL,
  review_content text DEFAULT NULL,
  spoilers boolean DEFAULT false,
  review_visibility public."Visibility" DEFAULT 'PUBLIC',
  review_title text DEFAULT NULL,
  review_rating_mode text DEFAULT 'stars_5',
  review_recommended boolean DEFAULT NULL,
  review_mastered boolean DEFAULT false,
  review_replay boolean DEFAULT false,
  review_started_on date DEFAULT NULL,
  review_finished_on date DEFAULT NULL,
  review_platform text DEFAULT NULL,
  review_aspects jsonb DEFAULT '[]'::jsonb,
  review_journey uuid DEFAULT NULL
)
RETURNS public.reviews
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare result public.reviews;
declare aspect jsonb;
declare previous_rating integer;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if review_rating is not null and review_rating not between 0 and 100 then raise exception 'invalid rating' using errcode = '22023'; end if;
  if review_rating_mode not in ('stars_5', 'level_5', 'score_10', 'score_100', 'recommend') then raise exception 'invalid rating mode' using errcode = '22023'; end if;
  if review_rating_mode = 'recommend' and review_recommended is null then raise exception 'recommendation required' using errcode = '22023'; end if;
  if review_rating_mode <> 'recommend' and review_rating is null and nullif(trim(coalesce(review_content, '')), '') is null and jsonb_array_length(coalesce(review_aspects, '[]'::jsonb)) = 0 then raise exception 'empty review' using errcode = '22023'; end if;
  if char_length(trim(coalesce(review_content, ''))) > 5000 then raise exception 'review too long' using errcode = '22023'; end if;
  if char_length(trim(coalesce(review_title, ''))) > 80 then raise exception 'title too long' using errcode = '22023'; end if;
  if review_started_on is not null and review_started_on > current_date then raise exception 'invalid start date' using errcode = '22023'; end if;
  if review_finished_on is not null and (review_finished_on > current_date or (review_started_on is not null and review_finished_on < review_started_on)) then raise exception 'invalid finish date' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(review_aspects, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(review_aspects, '[]'::jsonb)) > 8 then raise exception 'invalid aspects' using errcode = '22023'; end if;
  if (select count(*) from jsonb_array_elements(coalesce(review_aspects, '[]'::jsonb)) item where coalesce((item ->> 'custom')::boolean, false)) > 5 then raise exception 'too many custom aspects' using errcode = '22023'; end if;
  for aspect in select value from jsonb_array_elements(coalesce(review_aspects, '[]'::jsonb)) loop
    if jsonb_typeof(aspect) <> 'object'
      or char_length(trim(coalesce(aspect ->> 'label', ''))) not between 1 and 32
      or (aspect ->> 'rating')::integer not between 0 and 100
      or char_length(coalesce(aspect ->> 'note', '')) > 240
    then raise exception 'invalid aspect' using errcode = '22023'; end if;
  end loop;
  if review_journey is not null and not exists(
    select 1 from public.journeys j
    where j.id = review_journey and j.profile_id = private.current_profile_id()
      and j.igdb_id = (select r.igdb_id from public.reviews r where r.id = review_id)
  ) then raise exception 'journey not found' using errcode = 'P0002'; end if;

  select rating into previous_rating
  from public.reviews
  where id = review_id and profile_id = private.current_profile_id();

  update public.reviews set
    rating = review_rating,
    content = nullif(trim(review_content), ''),
    contains_spoilers = spoilers,
    visibility = review_visibility,
    title = nullif(trim(review_title), ''),
    rating_mode = review_rating_mode,
    recommended = review_recommended,
    mastered = review_mastered,
    replay = review_replay,
    started_on = review_started_on,
    finished_on = review_finished_on,
    platform = nullif(trim(review_platform), ''),
    aspect_ratings = coalesce(review_aspects, '[]'::jsonb),
    journey_id = review_journey,
    updated_at = now()
  where id = review_id and profile_id = private.current_profile_id()
  returning * into result;
  if result.id is null then raise exception 'review not found' using errcode = 'P0002'; end if;

  if review_rating is not null
     and review_rating is distinct from previous_rating
     and not exists (
       select 1 from public.reviews later
        where later.profile_id = result.profile_id
          and later.igdb_id = result.igdb_id
          and later.rating is not null
          and (later.created_at, later.id) > (result.created_at, result.id)
     )
  then
    update public.user_games
       set quick_rating = least(100, greatest(10, round(review_rating / 10.0)::integer * 10)),
           updated_at = now()
     where profile_id = private.current_profile_id() and igdb_id = result.igdb_id;
  end if;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. A removal that changes nothing still resolves the report it names.
-- ---------------------------------------------------------------------------

-- The console names the report it is acting from. When the content was
-- already removed or already marked, the action itself is a no-op, but the
-- report is answered: the thing it asked for is true. Only an open report
-- about this content is resolved, under the caller's name (the bookkeeping
-- trigger sets `decided_by`), with a REPORT_RESOLVED line, since no removal
-- line will name it. Returns whether a report was resolved.
CREATE OR REPLACE FUNCTION private.resolve_named_report(
  target_report uuid,
  report_kind text,
  target_content uuid,
  decision_note text
)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $$
declare
  was text;
  closed public.reports;
begin
  if target_report is null then
    return false;
  end if;
  select status::text into was
    from public.reports
   where id = target_report
     and content_type = report_kind
     and content_id = target_content
     and status in ('OPEN', 'REVIEWING')
   for update;
  if was is null then
    return false;
  end if;

  update public.reports
     set status = 'RESOLVED',
         reviewed_by = coalesce(reviewed_by, private.current_profile_id()),
         moderator_note = coalesce(decision_note, moderator_note),
         reviewed_at = now(),
         updated_at = now()
   where id = target_report
  returning * into closed;

  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(), closed.target_profile_id, closed.id,
    'REPORT_RESOLVED', decision_note,
    jsonb_build_object('from', was, 'to', 'RESOLVED', 'content_unchanged', true)
  );
  return true;
end;
$$;
REVOKE ALL ON FUNCTION private.resolve_named_report(uuid, text, uuid, text) FROM PUBLIC;

-- 0116's moderate_spoiler; marking what is already marked resolves the named
-- report and still returns false.
CREATE OR REPLACE FUNCTION public.moderate_spoiler(
  post_kind text,
  target_post uuid,
  spoilers boolean DEFAULT true,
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
  was boolean;
  clean_reason text := nullif(trim(reason), '');
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if post_kind is null or post_kind not in (
    'REVIEW', 'DIARY', 'SCREENSHOT', 'CONTENT_COMMENT', 'PROFILE_COMMENT'
  ) then
    raise exception 'invalid content kind' using errcode = '22023';
  end if;
  if spoilers is null then
    raise exception 'spoilers must be true or false' using errcode = '22023';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  if post_kind = 'REVIEW' then
    select profile_id, contains_spoilers into author, was
    from public.reviews where id = target_post for update;
  elsif post_kind = 'DIARY' then
    select profile_id, contains_spoilers into author, was
    from public.diary_entries where id = target_post for update;
  elsif post_kind = 'SCREENSHOT' then
    select profile_id, contains_spoilers into author, was
    from public.screenshots
    where id = target_post and deleted_at is null for update;
  elsif post_kind = 'CONTENT_COMMENT' then
    select author_id, contains_spoilers into author, was
    from public.content_comments
    where id = target_post and deleted_at is null for update;
  else
    select author_id, contains_spoilers into author, was
    from public.profile_comments
    where id = target_post and deleted_at is null for update;
  end if;

  if author is null then
    raise exception 'content not found' using errcode = 'P0002';
  end if;
  perform private.assert_moderation_target(author);
  if was = spoilers then
    perform private.resolve_named_report(target_report, post_kind, target_post, clean_reason);
    return false;
  end if;

  if post_kind = 'REVIEW' then
    update public.reviews set contains_spoilers = spoilers where id = target_post;
  elsif post_kind = 'DIARY' then
    update public.diary_entries set contains_spoilers = spoilers where id = target_post;
  elsif post_kind = 'SCREENSHOT' then
    update public.screenshots set contains_spoilers = spoilers where id = target_post;
  elsif post_kind = 'CONTENT_COMMENT' then
    update public.content_comments set contains_spoilers = spoilers where id = target_post;
  else
    update public.profile_comments set contains_spoilers = spoilers where id = target_post;
  end if;

  if target_report is not null then
    update public.reports
    set
      status = 'RESOLVED',
      reviewed_by = coalesce(reviewed_by, private.current_profile_id()),
      moderator_note = coalesce(clean_reason, moderator_note),
      reviewed_at = now(),
      updated_at = now()
    where id = target_report
      and content_id = target_post
      and status in ('OPEN', 'REVIEWING');
  end if;

  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(), author, target_report,
    case when spoilers then 'SPOILER_MARKED' else 'SPOILER_UNMARKED' end,
    clean_reason,
    jsonb_build_object('content_id', target_post, 'kind', post_kind)
  );
  return true;
end;
$$;
REVOKE ALL ON FUNCTION public.moderate_spoiler(text, uuid, boolean, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_spoiler(text, uuid, boolean, text, uuid)
  TO uloggd_authenticated, uloggd_backend;

-- 0117's comment removals; removing what is already deleted resolves the named
-- report and still returns false. They delete the comment's likes before the
-- update that empties it, whose trigger clears its notifications (section 7):
-- the other way round, a removal held a like's notification while it waited
-- for the like, which the liker's account deletion takes first, and the two
-- deadlocked. The likes and notifications that go are the same. They also
-- take the author's profile row, shared, before the comment, so a removal and
-- the author's own account deletion wait for each other (section 7); the
-- author never changes, and the check after the lock only makes sure of it.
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
  comment_author uuid;
  clean_reason text := nullif(trim(reason), '');
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  -- The author's profile row before the comment, the order their account
  -- deletion takes the two in (section 7).
  select c.author_id into comment_author
    from public.content_comments c
   where c.id = target_comment;
  perform 1 from public.profiles where id = comment_author for key share;
  if not found then
    raise exception 'comment not found' using errcode = 'P0002';
  end if;

  select * into comment_row
  from public.content_comments
  where id = target_comment
  for update;
  if comment_row.id is null then
    raise exception 'comment not found' using errcode = 'P0002';
  end if;
  if comment_row.author_id <> comment_author then
    raise exception 'comment author changed' using errcode = '55006';
  end if;
  perform private.assert_moderation_target(comment_row.author_id);
  if comment_row.deleted_at is not null then
    perform private.resolve_named_report(
      target_report, 'CONTENT_COMMENT', target_comment, clean_reason);
    return false;
  end if;

  delete from public.content_likes
  where content_type = 'content_comment' and content_id = target_comment;
  -- The body check constraint on this table insists a deleted row is empty, so
  -- the two have to move together.
  update public.content_comments
  set body = '', deleted_at = now(), updated_at = now(), removed_by_staff = true
  where id = target_comment;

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
  comment_author uuid;
  clean_reason text := nullif(trim(reason), '');
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  select c.author_id into comment_author
    from public.profile_comments c
   where c.id = target_comment;
  perform 1 from public.profiles where id = comment_author for key share;
  if not found then
    raise exception 'comment not found' using errcode = 'P0002';
  end if;

  select * into comment_row
  from public.profile_comments
  where id = target_comment
  for update;
  if comment_row.id is null then
    raise exception 'comment not found' using errcode = 'P0002';
  end if;
  if comment_row.author_id <> comment_author then
    raise exception 'comment author changed' using errcode = '55006';
  end if;
  perform private.assert_moderation_target(comment_row.author_id);
  if comment_row.deleted_at is not null then
    perform private.resolve_named_report(
      target_report, 'PROFILE_COMMENT', target_comment, clean_reason);
    return false;
  end if;

  delete from public.content_likes
  where content_type = 'profile_comment' and content_id = target_comment;
  update public.profile_comments
  set body = '', deleted_at = now(), updated_at = now(), removed_by_staff = true
  where id = target_comment;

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

-- 0102's screenshot removal; removing a screenshot that is already removed (by
-- its owner, or by another moderator acting on a different report) resolves
-- the named report and still returns false, like the three above.
CREATE OR REPLACE FUNCTION public.moderate_screenshot(
  target_screenshot uuid,
  reason text DEFAULT NULL,
  target_report uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  shot public.screenshots;
  shot_owner uuid;
  clean_reason text := nullif(trim(reason), '');
begin
  if not (select private.is_moderator()) then
    raise exception 'moderator access required' using errcode = '42501';
  end if;
  if char_length(coalesce(clean_reason, '')) > 1000 then
    raise exception 'moderation reason too long' using errcode = '22023';
  end if;

  -- The owner's profile row before the screenshot, as in the two above.
  select s.profile_id into shot_owner
    from public.screenshots s
   where s.id = target_screenshot;
  perform 1 from public.profiles where id = shot_owner for key share;
  if not found then
    raise exception 'screenshot not found' using errcode = 'P0002';
  end if;

  select * into shot
  from public.screenshots
  where id = target_screenshot
  for update;
  if shot.id is null then
    raise exception 'screenshot not found' using errcode = 'P0002';
  end if;
  if shot.profile_id <> shot_owner then
    raise exception 'screenshot owner changed' using errcode = '55006';
  end if;
  perform private.assert_moderation_target(shot.profile_id);
  if shot.deleted_at is not null then
    perform private.resolve_named_report(
      target_report, 'SCREENSHOT', target_screenshot, clean_reason);
    return false;
  end if;

  update public.screenshots
  set description = null, deleted_at = now(), updated_at = now()
  where id = target_screenshot;
  delete from public.content_likes
  where content_type = 'screenshot' and content_id = target_screenshot;

  if target_report is not null then
    update public.reports
    set
      status = 'RESOLVED',
      reviewed_by = private.current_profile_id(),
      moderator_note = clean_reason,
      reviewed_at = now(),
      updated_at = now()
    where id = target_report
      and content_type = 'SCREENSHOT'
      and content_id = target_screenshot;
  end if;

  insert into public.moderation_actions(
    moderator_id, target_profile_id, report_id, action, reason, metadata
  ) values (
    private.current_profile_id(),
    shot.profile_id,
    target_report,
    'SCREENSHOT_REMOVED',
    clean_reason,
    jsonb_build_object(
      'screenshot_id', target_screenshot,
      'igdb_id', shot.igdb_id
    )
  );

  insert into public.notifications(
    recipient_id, actor_id, kind, target_id, target_title
  ) values (
    shot.profile_id,
    private.current_profile_id(),
    'moderation_screenshot_removed',
    target_screenshot,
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
REVOKE ALL ON FUNCTION public.moderate_screenshot(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderate_screenshot(uuid, text, uuid)
  TO uloggd_authenticated, uloggd_backend;

-- 0102's delete of a profile comment by its author or the wall's owner, in the
-- same order as the two comment removals above: the row is locked first, under
-- the condition its update used to carry, then its likes go, then the update.
-- It still deletes the likes itself (a removed profile comment never kept
-- them) and answers false, changing nothing, for a comment that is already
-- removed or not the caller's to delete.
CREATE OR REPLACE FUNCTION public.delete_profile_comment(target_comment uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  perform 1
    from public.profile_comments
   where id = target_comment
     and deleted_at is null
     and (author_id = private.current_profile_id()
          or profile_id = private.current_profile_id())
     for update;
  if not found then
    return false;
  end if;

  delete from public.content_likes
  where content_type = 'profile_comment' and content_id = target_comment;
  update public.profile_comments
  set body = '', deleted_at = now(), updated_at = now()
  where id = target_comment;
  return true;
end;
$$;
REVOKE ALL ON FUNCTION public.delete_profile_comment(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_profile_comment(uuid)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 5. Deleting behaves the same whether or not there are likes.
-- ---------------------------------------------------------------------------

-- The check on suspension and on the second factor protects a person's own
-- data from a session that has not proven itself. A like deleted by a trigger
-- is not that: it is the cleanup after a deletion the schema already allowed
-- (a comment, a post, a screenshot, an award, an account), and whether it ran
-- depended only on whether somebody had liked the thing. pg_trigger_depth()
-- is above one exactly when the delete was issued from inside another
-- trigger, which no statement of a caller's own can be: content_likes has no
-- delete policy, and toggle_content_like, the only way to remove a like of
-- your own, deletes at depth one, where both checks still apply. Everything
-- else here is 0101's function as it was.
CREATE OR REPLACE FUNCTION private.require_mfa_for_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF tg_table_schema = 'public' AND tg_table_name = 'content_likes'
     AND tg_op = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN old;
  END IF;
  IF private.current_profile_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profile_moderation_state state
    WHERE state.profile_id=private.current_profile_id() AND (state.banned_until IS NULL OR state.banned_until>now())
  ) THEN
    RAISE EXCEPTION 'account suspended' USING errcode='42501', hint='This account cannot perform mutations.';
  END IF;
  IF private.current_profile_id() IS NOT NULL AND NOT private.current_mfa_verified() AND EXISTS (
    SELECT 1 FROM uloggd_auth."user" u WHERE u.id=private.current_profile_id() AND (u.two_factor_enabled OR u.legacy_mfa_reenrollment)
  ) THEN
    RAISE EXCEPTION 'second factor required' USING errcode='42501', hint='Complete MFA verification before changing account data.';
  END IF;
  IF tg_op='DELETE' THEN RETURN old; END IF;
  RETURN new;
END
$function$;
REVOKE ALL ON FUNCTION private.require_mfa_for_mutation() FROM PUBLIC;

-- A removed comment (deleted_at set, body emptied) stays in its thread as a
-- tombstone and keeps its likes until the row itself is deleted; before 0116
-- the author's delete never touched them either. Its notifications go at
-- once, because they quote the words that were taken back. A deleted row
-- takes both, likes first: a liker's account deletion takes their likes
-- before the notifications, and taking them the other way round here
-- deadlocked with it (section 7). The staff removals and the profile comment
-- delete still remove likes themselves, under the checks their own tables
-- already ask for, and before the update that runs this, for the same reason.
CREATE OR REPLACE FUNCTION private.forget_comment_social()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  if tg_op = 'DELETE' then
    delete from public.content_likes
     where content_type = case tg_table_name
         when 'profile_comments' then 'profile_comment'
         else 'content_comment'
       end
       and content_id = old.id;
  end if;
  delete from public.notifications
   where target_id = old.id
     and kind in (
       'post_comment', 'post_comment_like',
       'screenshot_comment', 'screenshot_comment_like',
       'profile_comment', 'profile_comment_like'
     );
  return null;
end;
$$;
REVOKE ALL ON FUNCTION private.forget_comment_social() FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 6. A comment named by an open report outlives the post it was on.
-- ---------------------------------------------------------------------------

-- Whether what a comment hangs from still exists. A screenshot removed by its
-- owner keeps its row (deleted_at) until it is purged, and its comments wait
-- for that. A kind this does not know is treated as present, so nothing is
-- ever removed for a reason nobody wrote down.
CREATE OR REPLACE FUNCTION private.comment_post_exists(post_type text, post uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  select case post_type
    when 'review' then exists (select 1 from public.reviews where id = post)
    when 'diary' then exists (select 1 from public.diary_entries where id = post)
    when 'list' then exists (select 1 from public.game_lists where id = post)
    when 'screenshot' then exists (select 1 from public.screenshots where id = post)
    when 'award' then exists (select 1 from public.game_awards where id = post)
    else true
  end
$$;
REVOKE ALL ON FUNCTION private.comment_post_exists(text, uuid) FROM PUBLIC;

-- Deletes the comments under a post that is being deleted or is already gone,
-- except the ones an open report (OPEN or REVIEWING) is about and the comments
-- they answer. The answered ones stay because a reply is read against what it
-- replied to, and because `parent_id` cascades: deleting a parent would take
-- the reported reply with it. Readers cannot reach what stays (a comment is
-- only as visible as its post), the console still shows it, and it goes when
-- the last open report about it closes (below). Each deleted row's own trigger
-- clears its likes and notifications. Returns how many rows were deleted
-- directly, replies taken by the cascade not counted.
CREATE OR REPLACE FUNCTION private.forget_post_comments(post_type text, post uuid)
RETURNS integer
LANGUAGE plpgsql
SET search_path = ''
AS $$
declare
  removed integer;
begin
  with recursive kept as (
    select c.id, c.parent_id, 1 as depth
      from public.content_comments c
     where c.content_type = post_type
       and c.content_id = post
       and exists (
         select 1 from public.reports r
          where r.content_type = 'CONTENT_COMMENT'
            and r.content_id = c.id
            and r.status in ('OPEN', 'REVIEWING')
       )
    union all
    select parent.id, parent.parent_id, kept.depth + 1
      from public.content_comments parent
      join kept on parent.id = kept.parent_id
     where kept.depth < 64
  )
  delete from public.content_comments c
   where c.content_type = post_type
     and c.content_id = post
     and not exists (select 1 from kept where kept.id = c.id);
  get diagnostics removed = row_count;
  return removed;
end;
$$;
REVOKE ALL ON FUNCTION private.forget_post_comments(text, uuid) FROM PUBLIC;

-- 0116's cleanup for a deleted review, session or list, keeping what an open
-- report needs. Comments, then likes, then notifications, the order every
-- cleanup here follows (section 7).
CREATE OR REPLACE FUNCTION private.forget_post_social()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  post_type text := case tg_table_name
    when 'reviews' then 'review'
    when 'diary_entries' then 'diary'
    else 'list'
  end;
begin
  perform private.forget_post_comments(post_type, old.id);
  delete from public.content_likes
   where content_type = post_type and content_id = old.id;
  delete from public.notifications
   where target_id = old.id
     and kind = any(case tg_table_name
       when 'reviews' then array['review_like']
       when 'diary_entries' then array['journal_like']
       else array['list_like', 'list_collaborator']
     end);
  return null;
end;
$$;
REVOKE ALL ON FUNCTION private.forget_post_social() FROM PUBLIC;

-- Awards and screenshots had their own cleanups before 0116 and deleted every
-- comment the same way. The comments' notifications and likes are now cleared
-- by the comments' own trigger as each row goes, so these only clear what
-- points at the post itself, in the same order as above.
CREATE OR REPLACE FUNCTION private.forget_award_social()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  perform private.forget_post_comments('award', old.id);
  delete from public.content_likes where content_type = 'award' and content_id = old.id;
  delete from public.notifications where kind = 'award_like' and target_id = old.id;
  return old;
end;
$$;
REVOKE ALL ON FUNCTION private.forget_award_social() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.cleanup_screenshot_notifications()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  perform private.forget_post_comments('screenshot', old.id);
  delete from public.content_likes where content_type = 'screenshot' and content_id = old.id;
  delete from public.notifications where kind = 'screenshot_like' and target_id = old.id;
  return old;
end;
$$;
REVOKE ALL ON FUNCTION public.cleanup_screenshot_notifications() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cleanup_screenshot_notifications() TO uloggd_backend;

-- When an open report about a comment closes, or goes with its reporter's
-- account, a comment kept for it on a deleted post is no longer needed. The
-- same rule runs again for that post, so the comment and the thread above it
-- go unless another open report still needs them. An undo after that reopens
-- a report whose comment is gone, which the console shows as `exists: false`.
CREATE OR REPLACE FUNCTION private.release_reported_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  post_type text;
  post uuid;
begin
  select c.content_type, c.content_id into post_type, post
    from public.content_comments c
   where c.id = old.content_id;
  if post is not null and not private.comment_post_exists(post_type, post) then
    perform private.forget_post_comments(post_type, post);
  end if;
  return null;
end;
$$;
REVOKE ALL ON FUNCTION private.release_reported_comment() FROM PUBLIC;

DROP TRIGGER IF EXISTS reports_release_comment_on_close ON public.reports;
CREATE TRIGGER reports_release_comment_on_close
  AFTER UPDATE OF status ON public.reports
  FOR EACH ROW
  WHEN (old.content_type = 'CONTENT_COMMENT'
        AND old.status IN ('OPEN', 'REVIEWING')
        AND new.status IN ('RESOLVED', 'DISMISSED'))
  EXECUTE FUNCTION private.release_reported_comment();
DROP TRIGGER IF EXISTS reports_release_comment_on_delete ON public.reports;
CREATE TRIGGER reports_release_comment_on_delete
  AFTER DELETE ON public.reports
  FOR EACH ROW
  WHEN (old.content_type = 'CONTENT_COMMENT'
        AND old.status IN ('OPEN', 'REVIEWING'))
  EXECUTE FUNCTION private.release_reported_comment();

-- What was left on posts deleted before 0116's triggers existed, under the
-- rule above. 0116 used to delete all of it in one statement, the comments an
-- open report was about included; it was edited before reaching production so
-- this runs instead. Where 0116 already ran (only test databases), this finds
-- nothing.
DO $$
declare
  gone record;
  posts integer := 0;
  removed integer := 0;
begin
  for gone in
    select distinct c.content_type, c.content_id
      from public.content_comments c
     where not private.comment_post_exists(c.content_type, c.content_id)
  loop
    removed := removed + private.forget_post_comments(gone.content_type, gone.content_id);
    posts := posts + 1;
  end loop;
  raise notice 'removed % comments left on % deleted posts', removed, posts;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Deletions that meet halfway.
-- ---------------------------------------------------------------------------

-- Deleting an account runs every cascade from its profile first, one table at
-- a time in the order of the cascade triggers' names (which come from their
-- oids, so the order is whatever the database happened to create), and only
-- then the cleanups those cascades queued, such as forget_post_social for each
-- of its reviews. Two accounts that touched each other share rows across that
-- order. The author's deletion took the notification of a like through its
-- recipient cascade and reached the like itself in the review's cleanup, while
-- the liker's took the like first and the notification after. Two accounts
-- that liked or notified each other, or a report and its audit lines naming
-- both, are taken in opposite orders whatever the cleanups do. So:
--
--  - Account deletions take their turn. A statement trigger on profiles takes
--    one transaction lock before the first profile row is touched, held until
--    commit. Before it a deletion holds only its own user's auth rows, which no
--    other deletion reaches, so the wait itself cannot close a cycle.
--    Deletions are rare and short, so the queue is short; one that waits
--    longer than the request's lock_timeout fails with 55P03 and can be
--    retried, as a deadlock could be before.
--  - What the deletion removes of other people's comments and likes goes
--    before any cascade, each delete followed at once by what its rows' own
--    triggers clear (the likes on a comment, the notifications of a comment
--    or a like). Comments first: the account's own, every comment on its wall,
--    and the comments under its posts, by section 6's rule, so a comment an
--    open report is about stays exactly as the posts' own cleanups would
--    leave it. Then likes: its own, and the ones on its posts. The cascades
--    and cleanups would delete these same rows later, when the account's own
--    like on a comment under its review, or a like's notification, was already
--    taken; taking them here puts every comment before every like and every
--    like before its notification, which the trigger names no longer decide.
--  - The cleanups of a deleted post or comment (above) take comments, then
--    likes, then notifications: the same order, so deleting a liked post or
--    comment while its liker deletes their account waits instead. The comment
--    removals that delete likes themselves (moderate_content_comment,
--    moderate_profile_comment and delete_profile_comment, in section 4) take
--    them before the update whose trigger clears the notifications, for the
--    same reason, and taking back a like takes the like before its
--    notification. None of these take the lock: posts are deleted far more
--    often than accounts, and their own rows never meet another post's.
--  - A moderator's removal of a comment or a screenshot (section 4) takes its
--    author's profile row, shared (FOR KEY SHARE), before the content. It used
--    to lock the content first and reach that row only when its audit line and
--    notice checked their foreign keys, while the author's deletion holds the
--    row from its first step and reaches the content after. Now one waits for
--    the other at the profile row; a removal that waited for the deletion
--    finds the content gone and answers P0002, as it does for anything already
--    deleted.
CREATE OR REPLACE FUNCTION private.serialize_account_deletion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('uloggd:account-deletion', 0));
  return null;
end;
$$;
REVOKE ALL ON FUNCTION private.serialize_account_deletion() FROM PUBLIC;

DROP TRIGGER IF EXISTS profiles_serialize_deletion ON public.profiles;
CREATE TRIGGER profiles_serialize_deletion
  BEFORE DELETE ON public.profiles
  FOR EACH STATEMENT EXECUTE FUNCTION private.serialize_account_deletion();

-- The posts an account owns, under the kind their comments and likes name
-- them by. Every one of them goes with the account (each table cascades from
-- profiles).
CREATE OR REPLACE FUNCTION private.account_posts(account uuid)
RETURNS TABLE (kind text, id uuid)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  select 'review', r.id from public.reviews r where r.profile_id = account
  union all
  select 'diary', d.id from public.diary_entries d where d.profile_id = account
  union all
  select 'list', l.id from public.game_lists l where l.profile_id = account
  union all
  select 'screenshot', s.id
    from public.screenshots s where s.profile_id = account
  union all
  select 'award', a.id from public.game_awards a where a.profile_id = account
$$;
REVOKE ALL ON FUNCTION private.account_posts(uuid) FROM PUBLIC;

-- Definer, because content_likes has no delete policy and the deleting role is
-- uloggd_backend; every row here is one the cascades and the posts' cleanups
-- would delete anyway, under the same triggers.
CREATE OR REPLACE FUNCTION private.forget_account_social()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  delete from public.content_comments where author_id = old.id;
  delete from public.profile_comments
   where author_id = old.id or profile_id = old.id;
  perform private.forget_post_comments(post.kind, post.id)
     from private.account_posts(old.id) post;
  delete from public.content_likes where profile_id = old.id;
  delete from public.content_likes l
   using private.account_posts(old.id) post
   where l.content_type = post.kind and l.content_id = post.id;
  return old;
end;
$$;
REVOKE ALL ON FUNCTION private.forget_account_social() FROM PUBLIC;

DROP TRIGGER IF EXISTS profiles_forget_social_first ON public.profiles;
CREATE TRIGGER profiles_forget_social_first
  BEFORE DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.forget_account_social();
