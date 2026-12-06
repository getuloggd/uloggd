-- The Xbox "jogando agora" chip on the profile (docs/operations/xbox-live.md,
-- "Playing now"). Like Steam's, it is on by default and its owner can turn it
-- off without unlinking Xbox. The column is public, like
-- steam_playing_visible, because the profile page reads it to decide whether
-- to ask Xbox at all.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS xbox_playing_visible boolean NOT NULL DEFAULT true;

GRANT SELECT (xbox_playing_visible) ON public.profiles TO uloggd_anon, uloggd_authenticated;

CREATE OR REPLACE FUNCTION public.set_xbox_playing_visible(visible boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.profiles set xbox_playing_visible = coalesce(visible, true)
   where id = private.current_profile_id();
end;
$function$;

REVOKE ALL ON FUNCTION public.set_xbox_playing_visible(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_xbox_playing_visible(boolean) TO uloggd_authenticated, uloggd_backend;
