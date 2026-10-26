-- The moderation console's account view shows a comment's GIF.
--
-- Since 0140 a comment may carry one GIF, and may be a GIF alone with an
-- empty body. public.moderation_account_content, which lists an account's
-- own content in the console's account panel, still returned the words
-- alone, so a comment that is only a GIF read as "Sem texto" there and a
-- moderator deciding on the account saw no evidence. It now returns `gif`
-- last: the comment's GIF for PROFILE_COMMENT and CONTENT_COMMENT rows,
-- null for every other kind. A removed comment's is null, because no
-- tombstone keeps a GIF (0140's forget_removed_gif trigger and
-- `*_gif_removed_check`), as its body is ''.
--
-- Everything else is 0128's definition, unchanged: the same signature
-- (target_profile uuid, max_rows integer DEFAULT 24), the same rows in the
-- same order and limit, SECURITY DEFINER with an empty search_path, the
-- empty answer to anybody who is not staff (private.is_moderator()), and
-- the same grants (EXECUTE to uloggd_authenticated and uloggd_backend,
-- nothing to PUBLIC or uloggd_anon). It is dropped and created again
-- because its result gained a column, which CREATE OR REPLACE cannot do
-- (as 0134 and 0140 did with get_content_comments); a new function grants
-- EXECUTE to PUBLIC by default, so the revoke and the grants are restated.
-- No view or other object depends on it.
--
-- The build running before this one keeps working: its console calls the
-- function by the parameter name it already used (target_profile) and
-- reads each row through to_jsonb, taking the keys it knows, so the new
-- `gif` key is ignored there and a GIF alone still reads "Sem texto" on a
-- replica running it, for the minutes of the roll. Its tests name the
-- columns they read. The new build draws the GIF from the same row, and on
-- a database without this file finds no `gif` key and shows the words
-- alone, so the order between the file and the roll does not matter for
-- this panel; apply it with 0140 before the deploy all the same.
--
-- Locks: none on any table. The drop and the creation commit together, so
-- another session finds the old function or the new one; a console read
-- already running at that instant can fail once, and the next one answers.
--
-- Safe to run twice: the drop is IF EXISTS, the creation follows it, and
-- the revoke and the grants are restated.
--
-- Forward only.

DROP FUNCTION IF EXISTS public.moderation_account_content(uuid, integer);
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
    union all
    select
      'ARCADE_APP'::text,
      game.id,
      coalesce((select l.name from private.arcade_display_listing(game.id) l), game.slug)::text,
      game.slug::text,
      game.created_at,
      game.status = 'removed',
      null::jsonb
    from public.arcade_apps game
    where game.profile_id = target_profile
  ) written
  where (select private.is_moderator())
  order by written.created_at desc
  limit least(greatest(coalesce(max_rows, 24), 1), 50)
$function$;
REVOKE ALL ON FUNCTION public.moderation_account_content(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.moderation_account_content(uuid, integer)
  TO uloggd_authenticated, uloggd_backend;
