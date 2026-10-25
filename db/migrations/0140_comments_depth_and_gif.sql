-- Comments under a post go six levels deep, and a comment may carry one GIF.
--
-- Depth. A reply under a review, list, tier list, shot, clip, session or
-- award stopped at the third level (create_content_comment refused a
-- parent chain of three), while the wall went to six. The thread now draws
-- three levels inline and opens deeper replies on the comment's own page,
-- so both kinds of thread go to six: the same refusal (22023 `reply depth
-- limit`) at a chain of six. It stays far below the 64 levels
-- private.forget_post_comments walks up to keep the ancestors of a
-- reported comment when its post goes, so a kept comment never loses its
-- thread. The wall is unchanged.
--
-- GIFs. A comment, on a post or on a wall, may carry one GIF from KLIPY,
-- loaded from KLIPY by the reader's browser as KLIPY requires (nothing is
-- stored or proxied here but the addresses KLIPY returned):
--
--  1. `gif jsonb`, nullable, on public.content_comments and
--     public.profile_comments. One object, so "at most one" holds by
--     construction. Its shape is the API's: exactly provider ("klipy"),
--     slug, title, width, height, mp4, webp and poster.
--  2. private.comment_gif_valid(jsonb) holds exactly the rules of
--     isCommentGif (src/features/comments/comment-gif.ts), which the routes
--     apply first; a check on each table repeats them for every writer.
--  3. A removed comment keeps no GIF: a BEFORE UPDATE trigger clears `gif`
--     on any row whose `deleted_at` is set, so every path that blanks a
--     comment (the author's or owner's delete, staff removal, and the same
--     functions as the build before this one calls them) clears it without
--     naming it, and a check holds that no tombstone has one. An account's
--     deletion deletes its comments outright.
--  4. A comment may be a GIF alone. Its body is then '': the body check
--     allows an empty body on a live comment only when it has a GIF, and
--     the write functions skip normalize_comment_body when the body is
--     blank and a GIF is there. An empty body without a GIF is refused as
--     before (22023 `invalid comment`), and so is an edit that would take
--     the GIF off a comment with no words.
--  5. The four write functions take trailing defaulted parameters, as 0134
--     did: create_content_comment and create_profile_comment take `gif
--     jsonb DEFAULT NULL`; update_content_comment and update_profile_comment
--     take `gif jsonb DEFAULT NULL, keep_gif boolean DEFAULT true`. On an
--     edit a GIF replaces the one there, null with `keep_gif` keeps it, and
--     null without it removes it. A GIF that breaks the rules is refused
--     with 22023 `invalid gif`, a readable answer, before the check would
--     refuse it as 23514. A JSON null counts as no GIF.
--  6. Readers: get_content_comments returns `gif` last. The wall reads the
--     table (get_profile_comment_threads returns its rows, and the profile
--     route serialises them with to_jsonb), where the new column is
--     readable like the rest of the row through the table-level SELECT of
--     anon and authenticated; so does the account export. The moderation
--     console's target of a reported comment carries its `gif`, and a case
--     its parent's. A notification about a GIF alone has no title, so its
--     sentence stands alone: a reply's (private.comment_notification_title)
--     and a like's (public.notify_content_like_activity), rather than an
--     empty one every reader would have to tell from a real title.
--
-- No new privilege: neither table grants anon or authenticated a write, so
-- the definer functions remain the only way to write a comment, and none
-- lets anyone write `gif` on a comment that is not theirs. The GIF's
-- addresses are KLIPY's, not owned storage keys, so the media cleanup
-- (enqueue_old_media, media_is_referenced) does not concern them.
--
-- The build running before this one keeps working:
--
--  - It calls the four write functions with their existing named arguments
--    (and its tests positionally); the new parameters are last and have
--    defaults, and the old signatures are dropped in this transaction, so
--    nothing is ambiguous. Its posts carry no GIF. Its edits keep the GIF
--    (`keep_gif` defaults to true), and its routes require words, so it
--    never empties a comment. Their result is the table's row type, of
--    which it names the columns it reads.
--  - get_content_comments is dropped and created again because its result
--    gained a column, which CREATE OR REPLACE cannot do (as 0134 did); the
--    route names the columns it reads. The wall's routes name their
--    columns or pass the row through, which now carries `gif`.
--  - Its interface lets a reply go to the third level on a post and draws
--    deeper ones nested, so the deeper replies the new build writes show
--    there too. A comment that is a GIF alone shows as an empty comment on
--    a replica still running it, for the minutes of the roll.
--  - Its console ignores the target's new key, and its inbox and push
--    already show a notification with no title.
--
-- Locks. The file takes ACCESS EXCLUSIVE on public.content_comments and
-- public.profile_comments until the COMMIT, which follows within
-- milliseconds: the column has no default, so nothing is rewritten, and
-- the checks are added NOT VALID, so no row is read. That is safe because
-- every row written before this file has no GIF, which each new check
-- allows, and satisfies the body check it replaces, which the new one only
-- widens; every row written from now on is checked. Requests and an
-- account deletion take the two tables in either order, so both locks are
-- taken together, each waiting at most 100 ms, and when one cannot be had
-- both are released and tried again a moment later, as 0134 does. After 50
-- attempts the file fails (`lock_not_available`) without having changed
-- anything, and can be run again. Replacing the functions locks no table.
--
-- Apply it before the build that uses it (migration first, then the
-- replicas, one at a time). That build's replica health waits for
-- private.comment_gif_valid (PRODUCT_SCHEMA in
-- src/server/health/health-probes.ts).
--
-- Safe to run twice: the column is IF NOT EXISTS, a check is added only
-- when missing (the body check replaced only while it does not name the
-- GIF yet), the old signatures are dropped IF EXISTS, functions and
-- triggers are replaced, grants and revokes are restated.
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
-- 1. The column and its rules.
-- ---------------------------------------------------------------------------

ALTER TABLE public.content_comments ADD COLUMN IF NOT EXISTS gif jsonb;
ALTER TABLE public.profile_comments ADD COLUMN IF NOT EXISTS gif jsonb;

-- isCommentGif in src/features/comments/comment-gif.ts, rule for rule, so
-- the route and the database never disagree about a GIF:
--
--  - an object with exactly the eight keys;
--  - provider "klipy"; slug 1 to 100 of A-Z, a-z, 0-9, "_" and "-"; title a
--    string of at most 200 characters (code points, as Array.from counts);
--  - width and height JSON numbers that are whole, from 1 to 4096;
--  - mp4, webp and poster strings on https://static, static1 or
--    static2.klipy.com, then 1 to 500 characters that are none of
--    JavaScript's \s, a quote, an angle bracket or a backslash.
--
-- Three things are spelled out because PostgreSQL reads them differently
-- from JavaScript. \s is JavaScript's own set, written as code points: a
-- PostgreSQL \s follows the database's locale, and under C it is ASCII
-- only. The 500 is counted in UTF-16 units, as a JavaScript pattern without
-- the u flag counts (a character beyond U+FFFF is two), and outside the
-- pattern, since PostgreSQL allows no bound above 255. And a JSON value of
-- the wrong type is answered false rather than raising, so the CASE keeps
-- the number casts behind the type tests.
--
-- Checks run with the writer's privileges, so every role that may write a
-- comment can call it, as valid_media_reference.
CREATE OR REPLACE FUNCTION private.comment_gif_valid(gif jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  select coalesce(case when jsonb_typeof(gif) = 'object' then
    gif ?& array['provider', 'slug', 'title', 'width', 'height', 'mp4', 'webp', 'poster']
    and gif - array['provider', 'slug', 'title', 'width', 'height', 'mp4', 'webp', 'poster']
      = '{}'::jsonb
    and gif -> 'provider' = '"klipy"'::jsonb
    and jsonb_typeof(gif -> 'slug') = 'string'
    and (gif ->> 'slug') ~ '^[A-Za-z0-9_-]{1,100}$'
    and jsonb_typeof(gif -> 'title') = 'string'
    and char_length(gif ->> 'title') <= 200
    and (select bool_and(case when jsonb_typeof(side) = 'number'
                           then side::numeric between 1 and 4096
                                and side::numeric = trunc(side::numeric)
                           else false end)
           from (values (gif -> 'width'), (gif -> 'height')) as sides(side))
    and (select bool_and(jsonb_typeof(media.url) = 'string'
                         and (media.url #>> '{}') ~ '^https://static[12]?\.klipy\.com/[^\t\n\v\f\r \xa0\x1680\x2000-\x200a\x2028\x2029\x202f\x205f\x3000\xfeff"''<>\\]+$'
                         and char_length(media.path)
                           + char_length(regexp_replace(media.path, '[^\U00010000-\U0010FFFF]', '', 'g'))
                           <= 500)
           from (select url,
                        regexp_replace(url #>> '{}', '^https://static[12]?\.klipy\.com/', '') as path
                   from (values (gif -> 'mp4'), (gif -> 'webp'), (gif -> 'poster')) as urls(url)
                ) as media)
  else false end, false)
$$;
REVOKE ALL ON FUNCTION private.comment_gif_valid(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.comment_gif_valid(jsonb)
  TO uloggd_anon, uloggd_authenticated, uloggd_backend;

DO $gif_checks$
BEGIN
  -- A GIF is KLIPY's, in the one shape.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'content_comments_gif_check'
       AND conrelid = 'public.content_comments'::regclass
  ) THEN
    ALTER TABLE public.content_comments ADD CONSTRAINT content_comments_gif_check
      CHECK (gif IS NULL OR private.comment_gif_valid(gif)) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'profile_comments_gif_check'
       AND conrelid = 'public.profile_comments'::regclass
  ) THEN
    ALTER TABLE public.profile_comments ADD CONSTRAINT profile_comments_gif_check
      CHECK (gif IS NULL OR private.comment_gif_valid(gif)) NOT VALID;
  END IF;

  -- A removed comment keeps nothing of what it said, its GIF included
  -- (cleared by the trigger below).
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'content_comments_gif_removed_check'
       AND conrelid = 'public.content_comments'::regclass
  ) THEN
    ALTER TABLE public.content_comments ADD CONSTRAINT content_comments_gif_removed_check
      CHECK (deleted_at IS NULL OR gif IS NULL) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'profile_comments_gif_removed_check'
       AND conrelid = 'public.profile_comments'::regclass
  ) THEN
    ALTER TABLE public.profile_comments ADD CONSTRAINT profile_comments_gif_removed_check
      CHECK (deleted_at IS NULL OR gif IS NULL) NOT VALID;
  END IF;

  -- The words: a tombstone's are '', a live comment's are 1 to 500
  -- characters, or '' when a GIF is all it says. Replaced under the same
  -- name, once: the new definition is the one that names the GIF.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'content_comments_body_check'
       AND conrelid = 'public.content_comments'::regclass
       AND pg_get_constraintdef(oid) LIKE '%gif%'
  ) THEN
    ALTER TABLE public.content_comments DROP CONSTRAINT IF EXISTS content_comments_body_check;
    ALTER TABLE public.content_comments ADD CONSTRAINT content_comments_body_check
      CHECK (
        (deleted_at IS NOT NULL AND body::text = '')
        OR (deleted_at IS NULL
            AND (char_length(btrim(body::text)) BETWEEN 1 AND 500
                 OR (body::text = '' AND gif IS NOT NULL)))
      ) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'profile_comments_body_check'
       AND conrelid = 'public.profile_comments'::regclass
       AND pg_get_constraintdef(oid) LIKE '%gif%'
  ) THEN
    ALTER TABLE public.profile_comments DROP CONSTRAINT IF EXISTS profile_comments_body_check;
    ALTER TABLE public.profile_comments ADD CONSTRAINT profile_comments_body_check
      CHECK (
        (deleted_at IS NOT NULL AND body::text = '')
        OR (deleted_at IS NULL
            AND (char_length(btrim(body::text)) BETWEEN 1 AND 500
                 OR (body::text = '' AND gif IS NOT NULL)))
      ) NOT VALID;
  END IF;
END
$gif_checks$;

-- Every removal sets `deleted_at` and empties the body; this empties the
-- GIF in the same write, whoever wrote it. It also answers a write that
-- names a GIF on a row already removed, which the check would refuse.
CREATE OR REPLACE FUNCTION private.forget_removed_comment_gif()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
begin
  new.gif := null;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.forget_removed_comment_gif() FROM PUBLIC;

CREATE OR REPLACE TRIGGER forget_removed_gif
  BEFORE UPDATE ON public.content_comments
  FOR EACH ROW WHEN (new.deleted_at IS NOT NULL AND new.gif IS NOT NULL)
  EXECUTE FUNCTION private.forget_removed_comment_gif();
CREATE OR REPLACE TRIGGER forget_removed_gif
  BEFORE UPDATE ON public.profile_comments
  FOR EACH ROW WHEN (new.deleted_at IS NOT NULL AND new.gif IS NOT NULL)
  EXECUTE FUNCTION private.forget_removed_comment_gif();

-- The words a comment is written with: '' when they are blank and a GIF
-- says it all, otherwise normalize_comment_body's (which refuses blank
-- words with 22023 `invalid comment`). Blank is what that function trims.
CREATE OR REPLACE FUNCTION private.clean_comment_body(comment_body text, has_gif boolean)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
begin
  if has_gif and btrim(coalesce(comment_body, ''), E' \t\n\r') = '' then
    return '';
  end if;
  return public.normalize_comment_body(comment_body);
end;
$$;
REVOKE ALL ON FUNCTION private.clean_comment_body(text, boolean) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 2. The functions that write comments.
-- ---------------------------------------------------------------------------

-- An overload with a default beside the old signature would make the old
-- named calls ambiguous, so the old ones go first.
DROP FUNCTION IF EXISTS public.create_content_comment(text, uuid, text, uuid, boolean);
DROP FUNCTION IF EXISTS public.create_profile_comment(uuid, text, uuid, boolean);
DROP FUNCTION IF EXISTS public.update_content_comment(uuid, text, boolean);
DROP FUNCTION IF EXISTS public.update_profile_comment(uuid, text, boolean);

-- As 0134 left it, with the GIF, and six levels instead of three.
CREATE OR REPLACE FUNCTION public.create_content_comment(
  target_type text,
  target_id uuid,
  comment_body text,
  parent_comment uuid DEFAULT NULL::uuid,
  spoilers boolean DEFAULT false,
  gif jsonb DEFAULT NULL::jsonb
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
  gif := nullif(gif, 'null'::jsonb);
  if gif is not null and not private.comment_gif_valid(gif) then raise exception 'invalid gif' using errcode = '22023'; end if;
  clean_body := private.clean_comment_body(comment_body, gif is not null);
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
    -- Six levels, as the wall: the parent may be at most the fifth.
    if coalesce(thread_depth, 1) >= 6 then raise exception 'reply depth limit' using errcode = '22023'; end if;
  end if;
  insert into public.content_comments(content_type, content_id, author_id, parent_id, body, author_spoilers, gif)
  values(target_type, target_id, private.current_profile_id(), parent_comment, clean_body, coalesce(spoilers, false), gif)
  returning * into result;
  return result;
end;
$$;

CREATE OR REPLACE FUNCTION public.create_profile_comment(
  target_profile uuid,
  comment_body text,
  parent_comment uuid DEFAULT NULL::uuid,
  spoilers boolean DEFAULT false,
  gif jsonb DEFAULT NULL::jsonb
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
  gif := nullif(gif, 'null'::jsonb);
  if gif is not null and not private.comment_gif_valid(gif) then raise exception 'invalid gif' using errcode = '22023'; end if;
  clean_body := private.clean_comment_body(comment_body, gif is not null);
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

  insert into public.profile_comments(profile_id, author_id, body, parent_id, author_spoilers, gif)
  values(target_profile, private.current_profile_id(), clean_body, parent_comment, coalesce(spoilers, false), gif)
  returning * into result;
  return result;
end;
$$;

-- `spoilers` null keeps the author's mark and `keep_gif` (true unless said)
-- keeps the GIF, so an edit from a client that sends neither (the build
-- before this one) changes the words only. A GIF given replaces the one
-- there; none, with `keep_gif` false, takes it off, which the words must
-- then carry alone. The row is read first, under the lock the write takes
-- anyway, because whether blank words are allowed depends on the GIF the
-- comment keeps.
CREATE OR REPLACE FUNCTION public.update_content_comment(
  target_comment uuid,
  comment_body text,
  spoilers boolean DEFAULT NULL,
  gif jsonb DEFAULT NULL::jsonb,
  keep_gif boolean DEFAULT true
)
RETURNS public.content_comments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare result public.content_comments;
declare existing public.content_comments;
declare next_gif jsonb;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  gif := nullif(gif, 'null'::jsonb);
  if gif is not null and not private.comment_gif_valid(gif) then
    raise exception 'invalid gif' using errcode = '22023';
  end if;
  select * into existing from public.content_comments
  where id = target_comment
    and author_id = private.current_profile_id()
    and deleted_at is null
  for no key update;
  if existing.id is null then
    raise exception 'comment not found or not allowed' using errcode = '42501';
  end if;
  next_gif := case when gif is not null then gif
                   when coalesce(keep_gif, true) then existing.gif end;
  update public.content_comments
  set body = private.clean_comment_body(comment_body, next_gif is not null),
      gif = next_gif,
      author_spoilers = coalesce(spoilers, author_spoilers),
      updated_at = now()
  where id = existing.id
  returning * into result;
  return result;
end;
$$;

CREATE OR REPLACE FUNCTION public.update_profile_comment(
  target_comment uuid,
  comment_body text,
  spoilers boolean DEFAULT NULL,
  gif jsonb DEFAULT NULL::jsonb,
  keep_gif boolean DEFAULT true
)
RETURNS public.profile_comments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare result public.profile_comments;
declare existing public.profile_comments;
declare next_gif jsonb;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  gif := nullif(gif, 'null'::jsonb);
  if gif is not null and not private.comment_gif_valid(gif) then
    raise exception 'invalid gif' using errcode = '22023';
  end if;
  select * into existing from public.profile_comments
  where id = target_comment and author_id = private.current_profile_id() and deleted_at is null
  for no key update;
  if existing.id is null then raise exception 'comment not found' using errcode = 'P0002'; end if;
  next_gif := case when gif is not null then gif
                   when coalesce(keep_gif, true) then existing.gif end;
  update public.profile_comments
  set body = private.clean_comment_body(comment_body, next_gif is not null),
      gif = next_gif,
      author_spoilers = coalesce(spoilers, author_spoilers),
      updated_at = now()
  where id = existing.id
  returning * into result;
  return result;
end;
$$;

REVOKE ALL ON FUNCTION
  public.create_content_comment(text, uuid, text, uuid, boolean, jsonb),
  public.create_profile_comment(uuid, text, uuid, boolean, jsonb),
  public.update_content_comment(uuid, text, boolean, jsonb, boolean),
  public.update_profile_comment(uuid, text, boolean, jsonb, boolean)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  public.create_content_comment(text, uuid, text, uuid, boolean, jsonb),
  public.create_profile_comment(uuid, text, uuid, boolean, jsonb),
  public.update_content_comment(uuid, text, boolean, jsonb, boolean),
  public.update_profile_comment(uuid, text, boolean, jsonb, boolean)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 3. The thread reader.
-- ---------------------------------------------------------------------------

-- Gains `gif` at the end; callers name the columns they read. A tombstone's
-- is null (the check above).
DROP FUNCTION IF EXISTS public.get_content_comments(text, uuid);
CREATE OR REPLACE FUNCTION public.get_content_comments(target_type text, target_id uuid)
RETURNS TABLE(id uuid, public_id text, parent_id uuid, author_id uuid, body text, deleted_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone, username text, display_name text, avatar_url text, verified boolean, like_count bigint, liked_by_viewer boolean, contains_spoilers boolean, removed_by_staff boolean, author_spoilers boolean, staff_spoilers boolean, gif jsonb)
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
    comment.author_spoilers, comment.staff_spoilers, comment.gif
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
-- 4. What a notification about a comment quotes.
-- ---------------------------------------------------------------------------

-- As 0139 left it, and nothing for a comment with no words: a GIF alone has
-- nothing to quote, and an empty title would sit in bold before the
-- sentence. Null lets the sentence stand alone, as for a marked comment.
CREATE OR REPLACE FUNCTION private.comment_notification_title(body text, spoilers boolean)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  select case
    when spoilers then null
    when body = '' then null
    when strpos(body, '`') > 0 and strpos(body, '||') > 0 then null
    else left(regexp_replace(body, '\|\|.+?\|\|', '…', 'g'), 80) end
$$;
REVOKE ALL ON FUNCTION private.comment_notification_title(text, boolean) FROM PUBLIC;

-- As the baseline left it, and the same for a like: a like on a comment
-- notifies its author, who wrote the words, so it quotes them as they are
-- (no mark hides them from their own author), but a GIF alone has none,
-- and its notification gets no title rather than '', which each reader
-- would otherwise have to tell from a title. The inbox and the push of the
-- build before this one already show a notification with no title. Only
-- the two comment branches change.
CREATE OR REPLACE FUNCTION public.notify_content_like_activity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare event_kind text;
declare owner_id uuid;
declare event_title text;
declare event_content_type text;
declare event_content_id uuid;
declare event_actor_id uuid;
declare parent_type text;
begin
  if tg_op = 'INSERT' then
    event_content_type := new.content_type;
    event_content_id := new.content_id;
    event_actor_id := new.profile_id;
  else
    event_content_type := old.content_type;
    event_content_id := old.content_id;
    event_actor_id := old.profile_id;
  end if;

  if event_content_type = 'review' then
    event_kind := 'review_like';
    select profile_id, coalesce(nullif(title, ''), game_slug)
      into owner_id, event_title
      from public.reviews where id = event_content_id;
  elsif event_content_type = 'list' then
    event_kind := 'list_like';
    select profile_id, name into owner_id, event_title
      from public.game_lists where id = event_content_id;
  elsif event_content_type = 'award' then
    event_kind := 'award_like';
    select profile_id, name into owner_id, event_title
      from public.game_awards where id = event_content_id;
  elsif event_content_type = 'diary' then
    event_kind := 'journal_like';
    select profile_id, game_slug into owner_id, event_title
      from public.diary_entries where id = event_content_id;
  elsif event_content_type = 'screenshot' then
    event_kind := 'screenshot_like';
    select profile_id, game_slug into owner_id, event_title
      from public.screenshots where id = event_content_id;
  elsif event_content_type = 'profile_comment' then
    event_kind := 'profile_comment_like';
    select author_id, nullif(left(body, 80), '') into owner_id, event_title
      from public.profile_comments where id = event_content_id;
  elsif event_content_type = 'content_comment' then
    select author_id, nullif(left(body, 80), ''), content_type
      into owner_id, event_title, parent_type
      from public.content_comments where id = event_content_id;
    if parent_type = 'screenshot' then
      event_kind := 'screenshot_comment_like';
    elsif parent_type in ('review', 'list', 'diary', 'award') then
      event_kind := 'post_comment_like';
    end if;
  end if;

  if event_kind is null or owner_id is null or owner_id = event_actor_id then
    if tg_op = 'INSERT' then return new; else return old; end if;
  end if;

  if tg_op = 'INSERT' then
    if public.notification_preference_enabled(owner_id, event_kind) then
      insert into public.notifications(
        recipient_id, actor_id, kind, target_id, target_title
      ) values (
        owner_id, event_actor_id, event_kind, event_content_id, event_title
      )
      on conflict (recipient_id, actor_id, kind, target_id)
      do update set
        created_at = excluded.created_at,
        read_at = null,
        target_title = excluded.target_title;
    end if;
    return new;
  end if;

  delete from public.notifications
  where recipient_id = owner_id
    and actor_id = event_actor_id
    and kind = event_kind
    and target_id = event_content_id;
  return old;
end;
$function$;
REVOKE ALL ON FUNCTION public.notify_content_like_activity() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notify_content_like_activity() TO uloggd_backend;

-- ---------------------------------------------------------------------------
-- 5. A reported comment, as the moderation console sees it.
-- ---------------------------------------------------------------------------

-- As 0136 left it, with the comment's `gif` on the two comment kinds: a GIF
-- can be what was reported, and a comment that is a GIF alone otherwise
-- reads as empty. The queue, the case and the report reads all build their
-- target here.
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

-- As 0128 left it. The comment's own `gif` arrives with the target above;
-- the parent a reported reply answers gains its own, so a reply to a GIF is
-- read against the GIF and not against an empty excerpt.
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
      when 'ARCADE_APP' then (
        select jsonb_build_object(
            'body', l.description ->> (l.description ->> 'default_locale'),
            'play', (
              select private.arcade_report_play(x.id)
                from public.reports x
               where x.content_type = 'ARCADE_APP' and x.content_id = report_content
               order by x.created_at desc, x.id desc
               limit 1))
          from public.arcade_apps a
          left join public.arcade_listings l on l.id = a.approved_listing_id
         where a.id = report_content)
    end, '{}'::jsonb)
$$;
REVOKE ALL ON FUNCTION private.moderation_case_target(text, uuid, uuid) FROM PUBLIC;
