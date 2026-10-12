-- Layout media: the images a person uploads to place in their Profile
-- Studio layout.
--
-- An image goes through the same pipeline as an avatar (processed, screened,
-- written to Blob by the server) and the database keeps only its storage key,
-- under a new prefix, `layout/<owner>/<uuid>.avif|webp`, plus the dimensions
-- the editor needs. A layout document never holds a key or a URL: it names
-- an image by the row's public id, and the reads below resolve ids to keys.
--
-- Who sees what: the owner reads their own rows (RLS), which is how the
-- editor lists the gallery and resolves the draft. A visitor gets only the
-- ids the PUBLISHED document names, through `profile_layout_media_for`, under
-- exactly the rule `profile_layout` applies (blocks, visibility, suspension),
-- so an image placed in a draft and never published is never resolvable by
-- anyone else. Nobody writes the table directly: the functions below hold
-- the quota (40 images and 100 MB per profile), the rate limit (30 uploads
-- per ten minutes) and the in-use check that protects a layout from losing an
-- image it shows.
--
-- "In use" is a text search of the two documents for the quoted id. Ids are
-- random (8 to 24 characters of [0-9A-Za-z], 10 by default), so a chance
-- match on anything else is a false positive only, and a false positive
-- merely delays cleanup or refuses a delete that `force` overrides; a miss is
-- not possible because an id in a document is always a JSON string.
--
-- Cleanup: deleting a row (the owner's removal, the stale sweep, the account
-- cascade) queues its key through the same trigger every media table has,
-- and the cleanup worker asks `media_is_referenced`, which now knows this
-- table, before removing an object. `release_stale_layout_media` removes
-- rows older than seven days that neither document names.
--
-- Everything that lists the media prefixes (the cleanup trigger and the
-- checks on the queue and the migration ledger) gains `layout`. The previous
-- build neither reads nor writes any of this and keeps working unchanged.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. The prefix.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.enqueue_old_media() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare owner uuid; candidate text;
begin
 owner := (to_jsonb(old)->>(case when tg_table_name='profiles' then 'id' else 'profile_id' end))::uuid;
 for candidate in select jsonb_extract_path_text(to_jsonb(old), v) from unnest(tg_argv) v loop
   if candidate is not null and public.valid_media_reference(candidate, owner, '(avatars|banners|screenshots|journal|layout)') and candidate !~ '^https://' then
     insert into public.media_delete_queue(storage_key,profile_id) values(candidate,owner) on conflict do nothing;
   end if;
 end loop;
 return null;
end $$;

ALTER TABLE public.media_delete_queue DROP CONSTRAINT IF EXISTS media_delete_queue_check;
ALTER TABLE public.media_delete_queue ADD CONSTRAINT media_delete_queue_check CHECK (
  public.valid_media_reference(storage_key, profile_id, '(avatars|banners|screenshots|journal|layout)')
  AND storage_key !~ '^https://'
);
ALTER TABLE public.media_migrations DROP CONSTRAINT IF EXISTS media_migrations_check;
ALTER TABLE public.media_migrations ADD CONSTRAINT media_migrations_check CHECK (
  public.valid_media_reference(storage_key, profile_id, '(avatars|banners|screenshots|journal|layout)')
  AND storage_key !~ '^https://'
);

-- ---------------------------------------------------------------------------
-- 2. The table.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.profile_layout_media (
  -- The public reference a layout document names, made as a screenshot's
  -- public id is.
  id text PRIMARY KEY DEFAULT public.new_public_id(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_key text NOT NULL UNIQUE,
  width integer NOT NULL,
  height integer NOT NULL,
  bytes integer NOT NULL,
  animated boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profile_layout_media_id_format
    CHECK (id ~ '^[0-9A-Za-z]{8,24}$'),
  CONSTRAINT profile_layout_media_key_owned
    CHECK (public.valid_media_reference(storage_key, profile_id, 'layout')
           AND storage_key !~ '^https://'),
  CONSTRAINT profile_layout_media_dimensions
    CHECK (width > 0 AND height > 0),
  CONSTRAINT profile_layout_media_bytes
    CHECK (bytes > 0)
);
-- The gallery, newest first; and the stale sweep's scan.
CREATE INDEX IF NOT EXISTS profile_layout_media_profile_idx
  ON public.profile_layout_media (profile_id, created_at DESC);
CREATE INDEX IF NOT EXISTS profile_layout_media_created_idx
  ON public.profile_layout_media (created_at);
ALTER TABLE public.profile_layout_media ENABLE ROW LEVEL SECURITY;

-- The owner reads their own rows, to list the gallery and to resolve the
-- draft. Nobody else reads the table: visitors go through the resolver.
DROP POLICY IF EXISTS profile_layout_media_owner_read ON public.profile_layout_media;
CREATE POLICY profile_layout_media_owner_read ON public.profile_layout_media
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = private.current_profile_id());

REVOKE ALL ON public.profile_layout_media FROM PUBLIC, uloggd_anon, uloggd_authenticated;
GRANT SELECT ON public.profile_layout_media TO uloggd_authenticated;
GRANT ALL ON public.profile_layout_media TO uloggd_backend;

-- A deleted or replaced key is queued for cleanup, as on every media table.
DROP TRIGGER IF EXISTS layout_media_cleanup ON public.profile_layout_media;
CREATE TRIGGER layout_media_cleanup
  AFTER DELETE OR UPDATE OF storage_key ON public.profile_layout_media
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_old_media('storage_key');

-- Suspended accounts and sessions missing a required second factor change
-- nothing, here as on every other table of user content.
DROP TRIGGER IF EXISTS require_mfa_for_mutation ON public.profile_layout_media;
CREATE TRIGGER require_mfa_for_mutation
  BEFORE INSERT OR DELETE OR UPDATE ON public.profile_layout_media
  FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();

CREATE OR REPLACE FUNCTION public.media_is_referenced(key text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select exists(select 1 from public.profiles where avatar_url=key or banner_url=key)
 or exists(select 1 from public.profile_image_history where image_url=key)
 or exists(select 1 from public.screenshots where image_url=key)
 or exists(select 1 from public.diary_entry_images where image_url=key)
 or exists(select 1 from public.drafts where image_url=key)
 or exists(select 1 from public.developer_apps where icon_url=key)
 or exists(select 1 from public.profile_layout_media where storage_key=key)
$$;

-- ---------------------------------------------------------------------------
-- 3. In use.
-- ---------------------------------------------------------------------------

/**
 * Whether `media_id` appears in `owner`'s draft or published document. See
 * the note at the top on why a text search of the JSON is enough.
 */
CREATE OR REPLACE FUNCTION private.layout_media_referenced(owner uuid, media_id text)
RETURNS boolean
LANGUAGE sql STABLE SET search_path TO '' AS $$
  select exists (
    select 1 from public.profile_layouts l
     where l.profile_id = owner
       and (position('"' || media_id || '"' in l.draft::text) > 0
         or position('"' || media_id || '"' in coalesce(l.published, '{}'::jsonb)::text) > 0)
  )
$$;
REVOKE ALL ON FUNCTION private.layout_media_referenced(uuid, text) FROM PUBLIC;

/**
 * The in-use flag of each of the caller's images among `ids`. Ids that are
 * not the caller's are left out, so the answer says nothing about anyone
 * else's gallery.
 */
CREATE OR REPLACE FUNCTION public.layout_media_in_use(ids text[])
RETURNS TABLE (id text, in_use boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select m.id, private.layout_media_referenced(m.profile_id, m.id)
    from public.profile_layout_media m
   where m.profile_id = private.current_profile_id()
     and m.id = any(ids)
$$;

-- ---------------------------------------------------------------------------
-- 4. Uploading.
-- ---------------------------------------------------------------------------

/**
 * Claims the right to process one upload, before the server spends CPU on
 * it. A full gallery is refused first (22023, HINT quota_exceeded) so that a
 * person who cannot add an image does not also spend their attempts; then
 * the attempt counts (30 per ten minutes, 53400 with the retry in HINT).
 * A suspended account is refused here, before the upload, with the message
 * the mutation trigger would give after it.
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
  if held >= 40 then
    raise exception 'too many layout images' using errcode = '22023',
      hint = 'quota_exceeded';
  end if;
  perform private.claim_rate_limit('layout_media', 30, interval '10 minutes');
end;
$$;

/**
 * Records an uploaded image for the caller and returns its row. The key
 * must be the caller's own under the layout prefix. Both quotas are checked
 * under the profile row lock: at most 40 images, and at most 100 MB
 * (104857600 bytes) counting this one, each refused with 22023 and HINT
 * quota_exceeded. The server checks the size too before it stores the
 * object, but two uploads racing each other would both pass that check;
 * here the second waits for the first to commit and then counts it, so they
 * cannot both take the fortieth place or the last megabytes.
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
  if held >= 40 then
    raise exception 'too many layout images' using errcode = '22023',
      hint = 'quota_exceeded';
  end if;
  if used + bytes > 104857600 then
    raise exception 'layout images over 100 MB' using errcode = '22023',
      hint = 'quota_exceeded';
  end if;
  insert into public.profile_layout_media (profile_id, storage_key, width, height, bytes, animated)
  values (caller, key, width, height, bytes, coalesce(animated, false))
  returning * into result;
  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Removing.
-- ---------------------------------------------------------------------------

/**
 * Removes one of the caller's images. An image the draft or the published
 * layout still shows is refused (55006, HINT in_use) unless `force`, in
 * which case the layout keeps naming an id that no longer resolves and the
 * page draws nothing there. True when a row went; false when the caller has
 * no image with that id, which is also the answer for somebody else's.
 */
CREATE OR REPLACE FUNCTION public.remove_layout_media(id text, force boolean DEFAULT false)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
#variable_conflict use_variable
declare
  caller uuid := private.current_profile_id();
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profile_layout_media m
     where m.id = id and m.profile_id = caller
  ) then
    return false;
  end if;
  if not coalesce(force, false) and private.layout_media_referenced(caller, id) then
    raise exception 'This image is in use in your layout.'
      using errcode = '55006', hint = 'in_use';
  end if;
  delete from public.profile_layout_media m
   where m.id = id and m.profile_id = caller;
  return found;
end;
$$;

/**
 * Removes the images nobody placed: rows older than seven days that neither
 * the draft nor the published layout names. The cleanup trigger queues
 * their keys. Run by the backend on a schedule; returns how many went.
 *
 * Each profile's row is taken shared (FOR KEY SHARE) before any of its
 * images, the order an account deletion takes them in (the profile row,
 * then its cascades). Without it the sweep and a deletion could take two
 * images of one profile in opposite orders and deadlock; with it the sweep
 * waits at the profile row, finds the account gone and moves on. A profile
 * whose rate limit is being claimed at that moment (FOR UPDATE) waits for
 * the few deletes of its images; the sweep runs once a day.
 */
CREATE OR REPLACE FUNCTION public.release_stale_layout_media()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  removed integer := 0;
  victim record;
begin
  for victim in
    select m.profile_id, m.id
      from public.profile_layout_media m
     where m.created_at <= now() - interval '7 days'
     order by m.profile_id, m.created_at
  loop
    perform 1 from public.profiles p where p.id = victim.profile_id for key share;
    if not found then
      continue;
    end if;
    if private.layout_media_referenced(victim.profile_id, victim.id) then
      continue;
    end if;
    delete from public.profile_layout_media m where m.id = victim.id;
    if found then
      removed := removed + 1;
    end if;
  end loop;
  return removed;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. The public read.
-- ---------------------------------------------------------------------------

/**
 * The images `target`'s published layout names, resolved to keys for the
 * page that draws it. The document comes from profile_layout(), so who gets
 * an answer is decided there and only there: the owner always, anyone else
 * under the profile's blocks, visibility and suspension. An image that only
 * the draft names is not in the answer for anyone, the owner included: the
 * owner resolves the draft from the table. It takes the profile id only: the
 * page and the API have already resolved the name (aliases included) when
 * they read the layout, so a lookup by name here would be a second path to
 * the same answer.
 */
CREATE OR REPLACE FUNCTION public.profile_layout_media_for(target uuid)
RETURNS TABLE (id text, storage_key text, width integer, height integer, animated boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select m.id, m.storage_key, m.width, m.height, m.animated
    from public.profile_layout(target) as doc
    join public.profile_layout_media m on m.profile_id = target
   where doc is not null
     and position('"' || m.id || '"' in doc::text) > 0
$$;

-- ---------------------------------------------------------------------------
-- 7. Who may call what.
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.layout_media_in_use(text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_layout_media_slot() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_layout_media(text, integer, integer, integer, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.remove_layout_media(text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_stale_layout_media() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.profile_layout_media_for(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.layout_media_in_use(text[]),
  public.claim_layout_media_slot(),
  public.record_layout_media(text, integer, integer, integer, boolean),
  public.remove_layout_media(text, boolean)
  TO uloggd_authenticated, uloggd_backend;
GRANT EXECUTE ON FUNCTION public.release_stale_layout_media() TO uloggd_backend;
GRANT EXECUTE ON FUNCTION public.profile_layout_media_for(uuid)
  TO uloggd_anon, uloggd_authenticated, uloggd_backend;
