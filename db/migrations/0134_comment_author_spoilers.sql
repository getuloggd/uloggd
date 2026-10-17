-- Comments gain an author's spoiler mark, apart from staff's.
--
-- Since 0116 a comment carries `contains_spoilers`, which only staff set
-- (moderate_spoiler). An author can now mark their own comment as a spoiler
-- when they post it and change that mark when they edit it, as they already
-- can on a review or a session. Staff's mark stays staff's: an author never
-- clears it, and staff marking or unmarking a comment never touches the
-- author's own.
--
--  1. Two columns on public.content_comments and public.profile_comments:
--     `author_spoilers` (the author's choice) and `staff_spoilers` (staff's
--     mark). Every mark stored before this file was staff's, so it becomes
--     `staff_spoilers`.
--  2. `contains_spoilers` stays the one flag readers read, now kept as
--     `author_spoilers OR staff_spoilers` by a trigger on both tables. A
--     write that names only `contains_spoilers`, as everything written
--     before this file does (a restore, a fixture), keeps its old meaning:
--     it sets or clears staff's mark, and the author's stays.
--  3. create_content_comment and create_profile_comment take a trailing
--     `spoilers boolean DEFAULT false`; update_content_comment and
--     update_profile_comment take `spoilers boolean DEFAULT NULL`, where
--     null keeps the author's mark as it is. Each checks the caller is the
--     author as before; neither writes `staff_spoilers`.
--  4. moderate_spoiler reads and writes `staff_spoilers` on a comment (its
--     answer for posts does not change): marking a comment its author
--     already marked is a change (staff's mark now holds whatever the author
--     does), and unmarking leaves the author's mark in place.
--  5. get_content_comments returns `author_spoilers` and `staff_spoilers`
--     after the columns it returned, so the author's edit form knows its own
--     mark and whether staff's holds the cover anyway. Profile comments are
--     read from the table, where the new columns are readable like the rest
--     of the row (the table-level SELECT of anon and authenticated).
--  6. A reply's notification stops quoting a spoiler. The two triggers that
--     write it give a marked comment no title at all, and an unmarked one
--     its words with each inline ||...|| span turned into an ellipsis. When
--     a comment is marked later, the notifications already written about it
--     lose their title, as those about the comments staff marked before
--     this file do now.
--  7. The moderation console's view of a reported comment
--     (private.moderation_report_target) gains `staff_spoilers`. A comment
--     its author marked can then still be given staff's mark, which the
--     author cannot lift.
--
-- Neither table has an INSERT, UPDATE or DELETE policy for anon or
-- authenticated, so the definer functions remain the only way to write a
-- comment, and none of them lets an author write `staff_spoilers`. The
-- privileges now say so too: profile_comments still granted anon INSERT,
-- UPDATE and DELETE and authenticated INSERT and UPDATE on the whole table,
-- from the old data API, which no policy ever let them use; they go, as
-- content_comments never had them.
--
-- The build running before this one keeps working:
--
--  - It calls the four write functions with their existing named arguments;
--    the new parameter is last and has a default, and the old signatures
--    are dropped in this transaction, so nothing is ambiguous. Its edit
--    keeps the author's mark (null). Their result is the table's row type,
--    of which it names the columns it reads.
--  - It reads `contains_spoilers`, which is now the combined flag, so a
--    comment the new build lets its author mark is covered on the old build
--    too.
--  - Its moderation console calls moderate_spoiler with the same signature.
--  - get_content_comments is dropped and created again because its result
--    gained two columns, which CREATE OR REPLACE cannot do (as 0116 and
--    0117 did); the route names the columns it reads.
--  - A notification about a marked comment has no title. Its inbox already
--    shows such a notification without one, and its push reads "uloggd".
--    Its console ignores the target's new key.
--
-- Locks. The file takes ACCESS EXCLUSIVE on public.content_comments and
-- public.profile_comments until the COMMIT, which follows within
-- milliseconds: two columns with a constant default rewrite nothing, and
-- the update that moves the existing marks touches the few rows staff
-- marked. Requests and an account deletion take the two tables in either
-- order (a deletion removes the account's comments from both), so no fixed
-- order is safe: both locks are taken together, each waiting at most 100
-- ms, and when one cannot be had both are released and tried again a moment
-- later, as 0132 does. After 50 attempts the file fails
-- (`lock_not_available`) without having changed anything, and can be run
-- again. It locks no other table; in public.notifications it updates only
-- the rows quoting a comment staff marked, under their row locks.
--
-- Apply it before the build that uses it (migration first, then the
-- replicas, one at a time).
--
-- Safe to run twice: the columns are IF NOT EXISTS, the update moves only a
-- mark that names neither source, the old signatures are dropped IF EXISTS,
-- functions and triggers are replaced, grants and revokes are restated,
-- and the titles cleared are those still set.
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
      LOCK TABLE public.content_comments, public.profile_comments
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
-- 1. The two marks.
-- ---------------------------------------------------------------------------

ALTER TABLE public.content_comments
  ADD COLUMN IF NOT EXISTS author_spoilers boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS staff_spoilers boolean NOT NULL DEFAULT false;
ALTER TABLE public.profile_comments
  ADD COLUMN IF NOT EXISTS author_spoilers boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS staff_spoilers boolean NOT NULL DEFAULT false;

-- Comments are written through the definer functions below and nothing
-- else; no policy ever let anon or authenticated write this table directly.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.profile_comments
  FROM uloggd_anon, uloggd_authenticated;

-- Only staff could mark a comment until now.
UPDATE public.content_comments
   SET staff_spoilers = true
 WHERE contains_spoilers AND NOT staff_spoilers AND NOT author_spoilers;
UPDATE public.profile_comments
   SET staff_spoilers = true
 WHERE contains_spoilers AND NOT staff_spoilers AND NOT author_spoilers;

-- ---------------------------------------------------------------------------
-- 2. The flag readers read.
-- ---------------------------------------------------------------------------

-- `contains_spoilers` is either mark. A write that changes it and neither
-- mark is one that knows only the combined flag, which until this file meant
-- staff's: it moves staff's mark, so a restore of an older dump or an older
-- fixture still means what it meant, and an author's mark still stands.
CREATE OR REPLACE FUNCTION private.derive_comment_spoilers()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
begin
  if tg_op = 'INSERT' then
    if new.contains_spoilers and not new.author_spoilers and not new.staff_spoilers then
      new.staff_spoilers := true;
    end if;
  elsif new.contains_spoilers is distinct from old.contains_spoilers
    and new.author_spoilers is not distinct from old.author_spoilers
    and new.staff_spoilers is not distinct from old.staff_spoilers then
    new.staff_spoilers := new.contains_spoilers;
  end if;
  new.contains_spoilers := new.author_spoilers or new.staff_spoilers;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.derive_comment_spoilers() FROM PUBLIC;

CREATE OR REPLACE TRIGGER derive_contains_spoilers
  BEFORE INSERT OR UPDATE OF contains_spoilers, author_spoilers, staff_spoilers
  ON public.content_comments
  FOR EACH ROW EXECUTE FUNCTION private.derive_comment_spoilers();
CREATE OR REPLACE TRIGGER derive_contains_spoilers
  BEFORE INSERT OR UPDATE OF contains_spoilers, author_spoilers, staff_spoilers
  ON public.profile_comments
  FOR EACH ROW EXECUTE FUNCTION private.derive_comment_spoilers();

-- ---------------------------------------------------------------------------
-- 3. The author's mark, through the functions that write comments.
-- ---------------------------------------------------------------------------

-- An overload with a default beside the old signature would make the old
-- named calls ambiguous, so the old ones go first.
DROP FUNCTION IF EXISTS public.create_content_comment(text, uuid, text, uuid);
DROP FUNCTION IF EXISTS public.create_profile_comment(uuid, text, uuid);
DROP FUNCTION IF EXISTS public.update_content_comment(uuid, text);
DROP FUNCTION IF EXISTS public.update_profile_comment(uuid, text);

CREATE OR REPLACE FUNCTION public.create_content_comment(
  target_type text,
  target_id uuid,
  comment_body text,
  parent_comment uuid DEFAULT NULL::uuid,
  spoilers boolean DEFAULT false
)
RETURNS public.content_comments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare result public.content_comments;
declare clean_body text;
declare parent_row public.content_comments;
declare thread_depth integer;
declare owner_id uuid;
declare owner_scope text;
declare post_scope text;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if target_type not in ('list', 'review', 'screenshot', 'diary', 'award') then raise exception 'invalid target' using errcode = '22023'; end if;
  clean_body := public.normalize_comment_body(comment_body);
  if not public.content_comments_visible(target_type, target_id) then raise exception 'content unavailable' using errcode = '42501'; end if;
  owner_id := public.content_comments_owner(target_type, target_id);
  if owner_id is null then raise exception 'content not found' using errcode = 'P0002'; end if;
  select content_comment_scope into owner_scope from public.profiles where id = owner_id;
  post_scope := public.content_comments_scope(target_type, target_id);
  if private.current_profile_id() <> owner_id and (owner_scope = 'NOBODY' or post_scope = 'NOBODY' or
    ((owner_scope = 'FOLLOWERS' or post_scope = 'FOLLOWERS') and not exists(
      select 1 from public.follows where follower_id = private.current_profile_id() and following_id = owner_id
    ))) then raise exception 'comments unavailable' using errcode = '42501'; end if;
  if parent_comment is not null then
    select * into parent_row from public.content_comments where id = parent_comment and content_type = target_type and content_id = target_id;
    if parent_row.id is null or parent_row.deleted_at is not null then raise exception 'parent comment not found' using errcode = 'P0002'; end if;
    if public.users_blocked(private.current_profile_id(), parent_row.author_id) then
      raise exception 'interaction unavailable' using errcode = '42501';
    end if;
    -- A suspended author's comment is not there for this reader to answer.
    if public.author_hidden_from_viewer(parent_row.author_id) then
      raise exception 'parent comment not found' using errcode = 'P0002';
    end if;
    with recursive chain as (
      select parent_row.id, parent_row.parent_id, 1 as depth
      union all select parent.id, parent.parent_id, chain.depth + 1 from public.content_comments parent join chain on parent.id = chain.parent_id
    ) select max(depth) into thread_depth from chain;
    if coalesce(thread_depth, 1) >= 3 then raise exception 'reply depth limit' using errcode = '22023'; end if;
  end if;
  insert into public.content_comments(content_type, content_id, author_id, parent_id, body, author_spoilers)
  values(target_type, target_id, private.current_profile_id(), parent_comment, clean_body, coalesce(spoilers, false))
  returning * into result;
  return result;
end;
$$;

CREATE OR REPLACE FUNCTION public.create_profile_comment(
  target_profile uuid,
  comment_body text,
  parent_comment uuid DEFAULT NULL::uuid,
  spoilers boolean DEFAULT false
)
RETURNS public.profile_comments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare target_scope text;
declare result public.profile_comments;
declare clean_body text;
declare parent_row public.profile_comments;
declare thread_depth integer;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  clean_body := public.normalize_comment_body(comment_body);
  if public.users_blocked(private.current_profile_id(), target_profile) then
    raise exception 'interaction unavailable' using errcode = '42501';
  end if;
  select profile_comment_scope into target_scope
  from public.profiles where id = target_profile;
  if target_scope is null then raise exception 'profile not found' using errcode = 'P0002'; end if;
  if private.current_profile_id() <> target_profile and (
    target_scope = 'NOBODY'
    or (target_scope = 'FOLLOWERS' and not exists(
      select 1 from public.follows
      where follower_id = private.current_profile_id() and following_id = target_profile
    ))
  ) then raise exception 'comments unavailable' using errcode = '42501'; end if;

  if parent_comment is not null then
    select * into parent_row from public.profile_comments
    where id = parent_comment and profile_id = target_profile;
    if parent_row.id is null then
      raise exception 'parent comment not found' using errcode = 'P0002';
    end if;
    if parent_row.deleted_at is not null then
      raise exception 'parent comment removed' using errcode = 'P0002';
    end if;
    if public.users_blocked(private.current_profile_id(), parent_row.author_id) then
      raise exception 'interaction unavailable' using errcode = '42501';
    end if;
    if public.author_hidden_from_viewer(parent_row.author_id) then
      raise exception 'parent comment not found' using errcode = 'P0002';
    end if;
    with recursive ancestors as (
      select id, parent_id, 1 as depth
      from public.profile_comments where id = parent_comment
      union all
      select parent.id, parent.parent_id, ancestors.depth + 1
      from public.profile_comments parent
      join ancestors on parent.id = ancestors.parent_id
      where ancestors.depth < 8
    )
    select max(depth) into thread_depth from ancestors;
    if coalesce(thread_depth, 0) >= 6 then
      raise exception 'thread depth limit' using errcode = '22023';
    end if;
  end if;

  if (select count(*) from public.profile_comments
      where author_id = private.current_profile_id() and created_at > now() - interval '1 minute') >= 5
  then raise exception 'comment rate limit' using errcode = 'P0001'; end if;
  if (select count(*) from public.profile_comments
      where author_id = private.current_profile_id() and created_at > now() - interval '1 day') >= 40
  then raise exception 'daily comment limit' using errcode = 'P0001'; end if;

  insert into public.profile_comments(profile_id, author_id, body, parent_id, author_spoilers)
  values(target_profile, private.current_profile_id(), clean_body, parent_comment, coalesce(spoilers, false))
  returning * into result;
  return result;
end;
$$;

-- `spoilers` null keeps the author's mark, so an edit from a client that
-- does not send it (the build before this one) changes the words only.
CREATE OR REPLACE FUNCTION public.update_content_comment(
  target_comment uuid,
  comment_body text,
  spoilers boolean DEFAULT NULL
)
RETURNS public.content_comments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare result public.content_comments;
declare clean_body text;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  clean_body := public.normalize_comment_body(comment_body);
  update public.content_comments
  set body = clean_body,
      author_spoilers = coalesce(spoilers, author_spoilers),
      updated_at = now()
  where id = target_comment
    and author_id = private.current_profile_id()
    and deleted_at is null
  returning * into result;
  if result.id is null then
    raise exception 'comment not found or not allowed' using errcode = '42501';
  end if;
  return result;
end;
$$;

CREATE OR REPLACE FUNCTION public.update_profile_comment(
  target_comment uuid,
  comment_body text,
  spoilers boolean DEFAULT NULL
)
RETURNS public.profile_comments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare result public.profile_comments;
declare clean_body text;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  clean_body := public.normalize_comment_body(comment_body);
  update public.profile_comments
  set body = clean_body,
      author_spoilers = coalesce(spoilers, author_spoilers),
      updated_at = now()
  where id = target_comment and author_id = private.current_profile_id() and deleted_at is null
  returning * into result;
  if result.id is null then raise exception 'comment not found' using errcode = 'P0002'; end if;
  return result;
end;
$$;

REVOKE ALL ON FUNCTION
  public.create_content_comment(text, uuid, text, uuid, boolean),
  public.create_profile_comment(uuid, text, uuid, boolean),
  public.update_content_comment(uuid, text, boolean),
  public.update_profile_comment(uuid, text, boolean)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.create_content_comment(text, uuid, text, uuid, boolean),
  public.create_profile_comment(uuid, text, uuid, boolean),
  public.update_content_comment(uuid, text, boolean),
  public.update_profile_comment(uuid, text, boolean)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 4. Staff's mark.
-- ---------------------------------------------------------------------------

-- As 0118 left it, except that on a comment the mark is `staff_spoilers`:
-- whether staff's mark changes is what decides "already marked", and the
-- author's own mark is neither read nor written here.
CREATE OR REPLACE FUNCTION public.moderate_spoiler(
  post_kind text,
  target_post uuid,
  spoilers boolean DEFAULT true,
  reason text DEFAULT NULL::text,
  target_report uuid DEFAULT NULL::uuid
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
    select author_id, staff_spoilers into author, was
    from public.content_comments
    where id = target_post and deleted_at is null for update;
  else
    select author_id, staff_spoilers into author, was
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
    update public.content_comments set staff_spoilers = spoilers where id = target_post;
  else
    update public.profile_comments set staff_spoilers = spoilers where id = target_post;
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

-- ---------------------------------------------------------------------------
-- 5. The thread reader.
-- ---------------------------------------------------------------------------

-- Gains `author_spoilers` and `staff_spoilers` at the end; callers name the
-- columns they read.
DROP FUNCTION IF EXISTS public.get_content_comments(text, uuid);
CREATE OR REPLACE FUNCTION public.get_content_comments(target_type text, target_id uuid)
RETURNS TABLE(id uuid, public_id text, parent_id uuid, author_id uuid, body text, deleted_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone, username text, display_name text, avatar_url text, verified boolean, like_count bigint, liked_by_viewer boolean, contains_spoilers boolean, removed_by_staff boolean, author_spoilers boolean, staff_spoilers boolean)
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
    comment.contains_spoilers, comment.removed_by_staff,
    comment.author_spoilers, comment.staff_spoilers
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

-- ---------------------------------------------------------------------------
-- 6. What a reply's notification quotes.
-- ---------------------------------------------------------------------------

-- A reply's notification is titled with the start of its words. The inbox
-- shows that title in bold and a push puts it on the lock screen, where no
-- cover asks before showing it. Until this file only staff marked a
-- comment, after its notification was written; the author's mark is there
-- when the comment is. A marked comment is not quoted at all, and an
-- unmarked one is quoted with each inline ||...|| span as an ellipsis.
-- The spans go before the cut to 80 characters, so a cut never leaves one
-- open. The pattern is the one the thread renders (SPOILER_PATTERN in
-- spoiler-syntax.ts: two pipes, anything including line breaks, two pipes),
-- so what the thread covers the notification leaves out.
CREATE OR REPLACE FUNCTION private.comment_notification_title(body text, spoilers boolean)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  select case when spoilers then null
    else left(regexp_replace(body, '\|\|.+?\|\|', '…', 'g'), 80) end
$$;
REVOKE ALL ON FUNCTION private.comment_notification_title(text, boolean) FROM PUBLIC;

-- As the baseline wrote them, with that title in place of left(new.body,
-- 80). They run after derive_contains_spoilers has settled the flag.
CREATE OR REPLACE FUNCTION public.notify_content_comment_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare destination uuid;
declare event_kind text;
begin
  if new.content_type not in ('screenshot', 'review', 'list', 'diary', 'award') then
    return new;
  end if;
  event_kind := case
    when new.content_type = 'screenshot' then 'screenshot_comment'
    else 'post_comment'
  end;

  if new.parent_id is null then
    if new.content_type = 'screenshot' then
      select profile_id into destination from public.screenshots where id = new.content_id;
    elsif new.content_type = 'review' then
      select profile_id into destination from public.reviews where id = new.content_id;
    elsif new.content_type = 'list' then
      select profile_id into destination from public.game_lists where id = new.content_id;
    elsif new.content_type = 'award' then
      select profile_id into destination from public.game_awards where id = new.content_id;
    else
      select profile_id into destination from public.diary_entries where id = new.content_id;
    end if;
  else
    select author_id into destination from public.content_comments where id = new.parent_id;
  end if;

  if destination is not null and destination <> new.author_id
    and public.notification_preference_enabled(destination, event_kind) then
    insert into public.notifications(
      recipient_id, actor_id, kind, target_id, target_title
    ) values (
      destination, new.author_id, event_kind, new.id,
      private.comment_notification_title(new.body, new.contains_spoilers)
    )
    on conflict (recipient_id, actor_id, kind, target_id)
    do update set
      created_at = excluded.created_at,
      read_at = null,
      target_title = excluded.target_title;
  end if;
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION public.notify_profile_comment_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare destination uuid;
begin
  if new.parent_id is not null then
    select author_id into destination
    from public.profile_comments where id = new.parent_id;
  end if;
  destination := coalesce(destination, new.profile_id);
  if destination <> new.author_id
    and public.notification_preference_enabled(destination, 'profile_comment')
  then
    insert into public.notifications(
      recipient_id, actor_id, kind, target_id, target_title
    ) values (
      destination, new.author_id, 'profile_comment', new.id,
      private.comment_notification_title(new.body, new.contains_spoilers)
    )
    on conflict (recipient_id, actor_id, kind, target_id)
      do update set created_at = excluded.created_at, read_at = null;
  end if;
  return new;
end;
$$;

REVOKE ALL ON FUNCTION
  public.notify_content_comment_activity(),
  public.notify_profile_comment_activity()
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.notify_content_comment_activity(),
  public.notify_profile_comment_activity()
  TO uloggd_backend;

-- A comment marked after its notifications were written (by its author's
-- edit, or by staff) stops being quoted by them. A push already shown
-- cannot be called back, but the inbox and a push still waiting both read
-- the title from the notification. A like on a comment notifies its
-- author, who wrote the words, so those notifications keep their title.
CREATE OR REPLACE FUNCTION private.forget_comment_title()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  update public.notifications
     set target_title = null
   where target_id = new.id
     and kind in ('post_comment', 'screenshot_comment', 'profile_comment')
     and target_title is not null;
  return null;
end;
$$;
REVOKE ALL ON FUNCTION private.forget_comment_title() FROM PUBLIC;

-- The author's edit names author_spoilers, not the flag the trigger above
-- derives, so the trigger listens to all three columns and acts on the flag.
CREATE OR REPLACE TRIGGER forget_spoiler_title
  AFTER UPDATE OF contains_spoilers, author_spoilers, staff_spoilers
  ON public.content_comments
  FOR EACH ROW WHEN (new.contains_spoilers AND NOT old.contains_spoilers)
  EXECUTE FUNCTION private.forget_comment_title();
CREATE OR REPLACE TRIGGER forget_spoiler_title
  AFTER UPDATE OF contains_spoilers, author_spoilers, staff_spoilers
  ON public.profile_comments
  FOR EACH ROW WHEN (new.contains_spoilers AND NOT old.contains_spoilers)
  EXECUTE FUNCTION private.forget_comment_title();

-- The comments staff marked before this file were marked after their
-- notifications were written, which still quote them. Read from the few
-- marked comments, so notifications are reached through their target index.
UPDATE public.notifications
   SET target_title = NULL
 WHERE target_id IN (
         SELECT id FROM public.content_comments WHERE contains_spoilers
         UNION ALL
         SELECT id FROM public.profile_comments WHERE contains_spoilers)
   AND kind IN ('post_comment', 'screenshot_comment', 'profile_comment')
   AND target_title IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 7. A reported comment, as the moderation console sees it.
-- ---------------------------------------------------------------------------

-- As 0128 left it, with `staff_spoilers` on the two comment kinds. Their
-- `contains_spoilers` is either mark now, and the console offers staff's
-- mark on a spoiler report only while staff's is not set. Read from the
-- combined flag, a comment its author marked offered nothing, and the
-- author could later lift the only mark the comment had.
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
          'igdb_id', s.igdb_id, 'game_slug', s.game_slug, 'created_at', s.created_at,
          'owner', private.moderation_party(s.profile_id))
         from public.screenshots s where s.id = report_content),
      jsonb_build_object('kind', 'SCREENSHOT', 'id', report_content, 'exists', false))
    when 'CONTENT_COMMENT' then coalesce(
      (select jsonb_build_object('kind', 'CONTENT_COMMENT', 'id', c.id, 'public_id', c.public_id,
          'exists', true, 'deleted', c.deleted_at is not null, 'deleted_at', c.deleted_at,
          'removed_by_staff', c.removed_by_staff,
          'title', null, 'excerpt', c.body, 'contains_spoilers', c.contains_spoilers,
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
          'title', null, 'excerpt', c.body, 'contains_spoilers', c.contains_spoilers,
          'staff_spoilers', c.staff_spoilers,
          'parent_id', c.parent_id, 'created_at', c.created_at,
          'owner', private.moderation_party(c.author_id),
          'posted_on', private.moderation_post_ref('profile', c.profile_id))
         from public.profile_comments c where c.id = report_content),
      jsonb_build_object('kind', 'PROFILE_COMMENT', 'id', report_content, 'exists', false))
    when 'ARCADE_APP' then coalesce(
      (select jsonb_build_object('kind', 'ARCADE_APP', 'id', a.id,
          'exists', true, 'deleted', a.status = 'removed',
          'title', l.name, 'excerpt', nullif(l.tagline, ''),
          'slug', a.slug, 'icon_url', private.arcade_media_key(l.id, 'icon', 0),
          'entry_url', r.entry_url, 'status', a.status, 'created_at', a.created_at,
          'owner', private.moderation_party(a.profile_id))
         from public.arcade_apps a
         left join public.arcade_listings l on l.id = a.approved_listing_id
         left join public.arcade_releases r on r.id = a.live_release_id
        where a.id = report_content),
      jsonb_build_object('kind', 'ARCADE_APP', 'id', report_content, 'exists', false))
    else jsonb_build_object('kind', report_kind, 'id', report_content, 'exists', false)
  end
$function$;
REVOKE ALL ON FUNCTION private.moderation_report_target(text, uuid, uuid) FROM PUBLIC;
