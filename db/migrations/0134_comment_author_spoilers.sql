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
-- again. It locks no other table.
--
-- Apply it before the build that uses it (migration first, then the
-- replicas, one at a time).
--
-- Safe to run twice: the columns are IF NOT EXISTS, the update moves only a
-- mark that names neither source, the old signatures are dropped IF EXISTS,
-- functions and triggers are replaced, grants and revokes are restated.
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
