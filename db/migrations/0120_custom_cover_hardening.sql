-- Custom covers without control characters, first step.
--
-- A custom cover is drawn for other people too (a profile layout's
-- background, and the cards a visitor sees when their own
-- `custom_cover_scope` is EVERYONE), and some of those places put the
-- address inside a CSS `url("...")`. The only check
-- was that it started with https://images.igdb.com/, so an API client could
-- store a form feed or a line break after that prefix, and a character like
-- that ends a quoted CSS string early in a browser. The page escapes what it
-- draws as well; this keeps such a value out of the database in the first
-- place.
--
-- 1. `set_game_custom_cover` accepts only an IGDB image address in the shape
--    the app builds (`src/integrations/igdb`, `imageUrl`):
--    https://images.igdb.com/igdb/image/upload/t_<size>/<image id>.<jpg|png>,
--    with the sizes the app asks for. Every cover the app itself offers is
--    one of these (`t_cover_big/<id>.jpg`, or `t_cover_big/nocover.png` for a
--    game without one), so the previous build keeps working unchanged.
--    Anything else is refused with 22023 and a readable message, which the
--    API answers as invalid_request.
-- 2. A check on `user_games` refuses a control character in any custom
--    cover, whoever writes it (the owner role can write the row under RLS).
--    It is added NOT VALID: from the commit of this file every insert and
--    update is checked, but the rows already stored are not read here.
--    0122 clears the covers that already hold one and validates the check.
--
-- The media addresses of the other tables get the same rule in 0121.
--
-- Why three files. Each one commits on its own and locks one side only.
-- Done in one transaction, the cleanup and the validation (two scans of
-- `user_games`) would run under this file's ACCESS EXCLUSIVE lock, and so
-- would the waits for the triggers' locks on `profiles` and the media
-- tables, with every library read queued behind all of it; and an account
-- deletion, which holds `profiles` and then cascades into `user_games`,
-- could deadlock with it. Here:
--   0120 takes ACCESS EXCLUSIVE on `user_games` for a catalogue change only,
--        with no scan. While it waits for the statements already running on
--        the table, new readers queue behind it, for at most the runner's
--        lock_timeout; it holds no other table meanwhile, so it cannot close
--        a cycle with anyone.
--   0121 takes SHARE ROW EXCLUSIVE on `profiles`, then on the media tables,
--        and nothing on `user_games`. Readers go on.
--   0122 takes ROW EXCLUSIVE and SHARE UPDATE EXCLUSIVE on `user_games` and
--        nothing else. Readers and writers go on.
--
-- Control characters here are U+0001 to U+001F and U+007F to U+009F, spelled
-- as code points so that the rule does not depend on the database locale.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. The writer of custom covers.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_game_custom_cover(game_id integer, game_slug text, cover_url text)
 RETURNS public.user_games
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.user_games;
  cover text := trim(cover_url);
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if game_id <= 0 or game_slug is null or char_length(trim(game_slug)) not between 1 and 255 then
    raise exception 'invalid game' using errcode = '22023';
  end if;
  -- Anchored at both ends and made of a closed alphabet, so no quote,
  -- backslash, space or control character can be part of it.
  if cover is null
     or cover !~ '^https://images\.igdb\.com/igdb/image/upload/t_(cover_big|1080p|logo_med|thumb|original)/[A-Za-z0-9_-]{1,64}\.(jpg|png)$' then
    raise exception 'cover_url must be an IGDB image address, such as https://images.igdb.com/igdb/image/upload/t_cover_big/<image id>.jpg'
      using errcode = '22023';
  end if;

  insert into public.user_games (profile_id, igdb_id, game_slug, custom_cover_url)
  values (private.current_profile_id(), game_id, trim(game_slug), cover)
  on conflict (profile_id, igdb_id) do update set
    custom_cover_url = excluded.custom_cover_url,
    updated_at = now()
  returning * into result;
  return result;
end;
$function$;

REVOKE ALL ON FUNCTION public.set_game_custom_cover(integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_game_custom_cover(integer, text, text)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 2. No control character in a new or changed custom cover.
-- ---------------------------------------------------------------------------

-- One statement, so the table lock is taken once. NOT VALID changes the
-- catalogue only; the lock is held to the commit of this file, which does
-- nothing else to the table. A row stored before this file that holds a
-- control character cannot be updated until 0122 clears its cover (23514,
-- answered as invalid_request); it can be deleted. Only a client ever
-- stored one, and 0122 runs right after.
ALTER TABLE public.user_games
  DROP CONSTRAINT IF EXISTS user_games_custom_cover_printable,
  ADD CONSTRAINT user_games_custom_cover_printable
    CHECK (custom_cover_url IS NULL OR custom_cover_url !~ '[\u0001-\u001f\u007f-\u009f]')
    NOT VALID;
