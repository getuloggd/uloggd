-- Layout media quota: 15 images and 10 MB per profile, down from 40 images
-- and 100 MB (the owner's decision).
--
-- Only the two numbers change. `claim_layout_media_slot` refuses a slot once
-- the account holds 15 images and `record_layout_media` refuses an image that
-- would make the 16th or take the account's images past 10 MB (10485760
-- bytes), each with the same 22023 and HINT `quota_exceeded` as before, and
-- the record still checks under the profile row lock so that two uploads
-- finishing together cannot both take the last place or the last bytes.
--
-- Accounts already above the new limits keep every image they have: nothing
-- is deleted, and a layout that shows them keeps showing them. Both checks
-- compare what the account holds against the limit, so such an account is
-- refused new images until removals bring it under, and then it can add again
-- up to the limit.
--
-- The build running before this one calls the same two functions with the
-- same signatures and maps the same refusal; its own client-side numbers are
-- the old ones, so it can only offer an upload the database then refuses with
-- `quota_exceeded`, which it already shows as a full gallery.
--
-- Safe to run twice: both functions are replaced. Forward only.

/**
 * Claims the right to process one upload, before the server spends CPU on
 * it. A full gallery (15 images) is refused first (22023, HINT
 * quota_exceeded) so that a person who cannot add an image does not also
 * spend their attempts; then the attempt counts (30 per ten minutes, 53400
 * with the retry in HINT). A suspended account is refused here, before the
 * upload, with the message the mutation trigger would give after it. An
 * account holding more than 15 from before the limit came down is full too.
 */
CREATE OR REPLACE FUNCTION public.claim_layout_media_slot()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  caller uuid := private.current_profile_id();
  held integer;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.profile_moderation_state state
     where state.profile_id = caller
       and (state.banned_until is null or state.banned_until > now())
  ) then
    raise exception 'account suspended' using errcode = '42501',
      hint = 'This account cannot perform mutations.';
  end if;
  select count(*) into held
    from public.profile_layout_media m where m.profile_id = caller;
  if held >= 15 then
    raise exception 'too many layout images' using errcode = '22023',
      hint = 'quota_exceeded';
  end if;
  perform private.claim_rate_limit('layout_media', 30, interval '10 minutes');
end;
$$;

/**
 * Records an uploaded image for the caller and returns its row. The key
 * must be the caller's own under the layout prefix. Both quotas are checked
 * under the profile row lock: at most 15 images, and at most 10 MB
 * (10485760 bytes) counting this one, each refused with 22023 and HINT
 * quota_exceeded. The server checks the size too before it stores the
 * object, but two uploads racing each other would both pass that check;
 * here the second waits for the first to commit and then counts it, so they
 * cannot both take the fifteenth place or the last megabytes. An account
 * already past either limit from before it came down keeps its images and is
 * refused here until it is under again.
 */
CREATE OR REPLACE FUNCTION public.record_layout_media(
  key text,
  width integer,
  height integer,
  bytes integer,
  animated boolean DEFAULT false
)
RETURNS public.profile_layout_media
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
#variable_conflict use_variable
declare
  caller uuid := private.current_profile_id();
  held integer;
  used bigint;
  result public.profile_layout_media;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if key is null
     or not public.valid_media_reference(key, caller, 'layout')
     or key ~ '^https://' then
    raise exception 'not a layout image of yours' using errcode = '22023';
  end if;
  if width is null or height is null or width < 1 or height < 1 then
    raise exception 'an image needs its width and height' using errcode = '22023';
  end if;
  if bytes is null or bytes < 1 then
    raise exception 'an image needs its size in bytes' using errcode = '22023';
  end if;
  perform 1 from public.profiles p where p.id = caller for update;
  select count(*), coalesce(sum(m.bytes), 0) into held, used
    from public.profile_layout_media m where m.profile_id = caller;
  if held >= 15 then
    raise exception 'too many layout images' using errcode = '22023',
      hint = 'quota_exceeded';
  end if;
  if used + bytes > 10485760 then
    raise exception 'layout images over 10 MB' using errcode = '22023',
      hint = 'quota_exceeded';
  end if;
  insert into public.profile_layout_media (profile_id, storage_key, width, height, bytes, animated)
  values (caller, key, width, height, bytes, coalesce(animated, false))
  returning * into result;
  return result;
end;
$$;

-- CREATE OR REPLACE keeps the grants 0119 gave; restated so this file says
-- who may call what on its own.
REVOKE ALL ON FUNCTION public.claim_layout_media_slot() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_layout_media(text, integer, integer, integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_layout_media_slot(),
  public.record_layout_media(text, integer, integer, integer, boolean)
  TO uloggd_authenticated, uloggd_backend;
