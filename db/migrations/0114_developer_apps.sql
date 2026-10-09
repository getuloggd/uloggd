-- Developer apps: what an API key belongs to.
--
-- A key used to belong to its account alone, made in Configurações →
-- Desenvolvedor. It now belongs to an app, made in the developer portal: a
-- name, an icon, a description and the permissions (scopes) its keys hold.
-- An account can have up to ten.
--
-- Authentication does not change. A key still carries its own scopes and
-- resolve_api_key still reads them; an app's permissions are copied onto its
-- keys when the app is given them, in the same transaction, so what a key
-- may do and what its app says it may do never disagree.
--
-- Keys made before apps existed are kept and moved into one app per account,
-- "Meu aplicativo", holding every scope those keys held. Nothing stops
-- working.
--
-- Forward only.

CREATE TABLE IF NOT EXISTS public.developer_apps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name varchar(60) NOT NULL,
  description varchar(400) NOT NULL DEFAULT '',
  -- An image the owner uploaded, processed and screened as an avatar is, and
  -- stored under their avatars/ prefix.
  icon_url text,
  scopes text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT developer_apps_name_present
    CHECK (char_length(trim(name)) BETWEEN 1 AND 60),
  CONSTRAINT developer_apps_icon_valid
    CHECK (icon_url IS NULL OR public.valid_media_reference(icon_url, profile_id, 'avatars')),
  -- The same ceiling as a key's: a scope that does not exist cannot be
  -- stored by any path.
  CONSTRAINT developer_apps_scopes_known CHECK (
    scopes <@ ARRAY[
      'profile.read', 'profile.write',
      'library.read', 'library.write',
      'reviews.read', 'reviews.write',
      'journal.read', 'journal.write',
      'lists.read', 'lists.write',
      'screenshots.read', 'screenshots.write',
      'social.read', 'social.write',
      'comments.read', 'comments.write',
      'likes.write',
      'catalog.read'
    ]::text[]
  )
);
CREATE INDEX IF NOT EXISTS developer_apps_profile_idx
  ON public.developer_apps (profile_id, created_at DESC);
ALTER TABLE public.developer_apps ENABLE ROW LEVEL SECURITY;

-- The owner reads, renames, describes and deletes their apps directly.
-- Creating one (the ten-app ceiling) and changing its permissions (which
-- rewrites its keys) go through the functions below.
DROP POLICY IF EXISTS developer_apps_read ON public.developer_apps;
CREATE POLICY developer_apps_read ON public.developer_apps
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = private.current_profile_id());
DROP POLICY IF EXISTS developer_apps_update ON public.developer_apps;
CREATE POLICY developer_apps_update ON public.developer_apps
  FOR UPDATE TO uloggd_authenticated
  USING (profile_id = private.current_profile_id())
  WITH CHECK (profile_id = private.current_profile_id());
DROP POLICY IF EXISTS developer_apps_delete ON public.developer_apps;
CREATE POLICY developer_apps_delete ON public.developer_apps
  FOR DELETE TO uloggd_authenticated
  USING (profile_id = private.current_profile_id());

REVOKE ALL ON public.developer_apps FROM uloggd_anon, uloggd_authenticated;
GRANT SELECT, DELETE ON public.developer_apps TO uloggd_authenticated;
GRANT UPDATE (name, description, icon_url, updated_at)
  ON public.developer_apps TO uloggd_authenticated;
GRANT ALL ON public.developer_apps TO uloggd_backend;

-- A key belongs to an app, and goes with it.
ALTER TABLE public.api_keys
  ADD COLUMN IF NOT EXISTS app_id uuid
  REFERENCES public.developer_apps(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS api_keys_app_idx ON public.api_keys (app_id);
GRANT SELECT (app_id) ON public.api_keys TO uloggd_authenticated;

-- The icon is a stored image like an avatar: replaced or deleted, the old
-- one is queued for cleanup, and the cleanup asks media_is_referenced first.
DROP TRIGGER IF EXISTS developer_app_icon_cleanup ON public.developer_apps;
CREATE TRIGGER developer_app_icon_cleanup
  AFTER DELETE OR UPDATE OF icon_url ON public.developer_apps
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_old_media('icon_url');

CREATE OR REPLACE FUNCTION public.media_is_referenced(key text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select exists(select 1 from public.profiles where avatar_url=key or banner_url=key)
 or exists(select 1 from public.profile_image_history where image_url=key)
 or exists(select 1 from public.screenshots where image_url=key)
 or exists(select 1 from public.diary_entry_images where image_url=key)
 or exists(select 1 from public.drafts where image_url=key)
 or exists(select 1 from public.developer_apps where icon_url=key)
$$;

/**
 * Makes an app for the caller. Ten per account; the profile row is locked
 * so two requests at once cannot both take the tenth place.
 */
CREATE OR REPLACE FUNCTION public.create_developer_app(
  app_name text,
  app_description text DEFAULT ''
)
RETURNS TABLE (id uuid, name text, description text, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  caller uuid := private.current_profile_id();
  clean_name text := nullif(trim(app_name), '');
  clean_description text := coalesce(trim(app_description), '');
  held integer;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if clean_name is null or char_length(clean_name) > 60 then
    raise exception 'an app needs a name of 1 to 60 characters' using errcode = '22023';
  end if;
  if char_length(clean_description) > 400 then
    raise exception 'a description is at most 400 characters' using errcode = '22023';
  end if;
  perform 1 from public.profiles p where p.id = caller for update;
  select count(*) into held from public.developer_apps a where a.profile_id = caller;
  if held >= 10 then
    raise exception 'too many apps' using errcode = '22023';
  end if;
  return query
  insert into public.developer_apps (profile_id, name, description)
  values (caller, clean_name, clean_description)
  returning
    public.developer_apps.id,
    public.developer_apps.name::text,
    public.developer_apps.description::text,
    public.developer_apps.created_at;
end;
$$;

/**
 * Gives an app its permissions, and every live key of the app the same ones.
 */
CREATE OR REPLACE FUNCTION public.set_developer_app_scopes(
  target_app uuid,
  app_scopes text[]
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  caller uuid := private.current_profile_id();
  clean text[] := coalesce(
    (select array_agg(distinct s order by s) from unnest(app_scopes) s), '{}'
  );
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  update public.developer_apps a
     set scopes = clean, updated_at = now()
   where a.id = target_app and a.profile_id = caller;
  if not found then
    return false;
  end if;
  update public.api_keys k
     set scopes = clean
   where k.app_id = target_app and k.profile_id = caller and k.revoked_at is null;
  return true;
end;
$$;

/**
 * Makes a key for one of the caller's apps, holding the app's permissions.
 * The token is returned once; only its hash is kept, as for every key.
 */
CREATE OR REPLACE FUNCTION public.create_app_key(
  target_app uuid,
  key_name text,
  key_expires timestamptz DEFAULT NULL
)
RETURNS TABLE (id uuid, token text, prefix text, created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  caller uuid := private.current_profile_id();
  clean_name text := nullif(trim(key_name), '');
  app_scopes text[];
  secret text;
  raw_token text;
  held integer;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select a.scopes into app_scopes
    from public.developer_apps a
   where a.id = target_app and a.profile_id = caller;
  if not found then
    raise exception 'no app of yours with that id' using errcode = 'P0002';
  end if;
  if clean_name is null or char_length(clean_name) > 60 then
    raise exception 'a key needs a name of 1 to 60 characters' using errcode = '22023';
  end if;
  if key_expires is not null and key_expires <= now() then
    raise exception 'expiry must be in the future' using errcode = '22023';
  end if;
  select count(*) into held
    from public.api_keys k
   where k.profile_id = caller and k.revoked_at is null;
  if held >= 20 then
    raise exception 'too many active keys' using errcode = '22023';
  end if;

  -- 128 bits from the server's own generator, as create_api_key makes them.
  secret := replace(pg_catalog.gen_random_uuid()::text, '-', '');
  raw_token := 'ulg_live_' || secret;

  return query
  insert into public.api_keys (profile_id, app_id, name, prefix, token_hash, scopes, expires_at)
  values (
    caller,
    target_app,
    clean_name,
    substring(secret from 1 for 8),
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(raw_token, 'utf8')), 'hex'),
    app_scopes,
    key_expires
  )
  returning
    public.api_keys.id,
    raw_token,
    public.api_keys.prefix::text,
    public.api_keys.created_at;
end;
$$;

REVOKE ALL ON FUNCTION public.create_developer_app(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_developer_app_scopes(uuid, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_app_key(uuid, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_developer_app(text, text),
  public.set_developer_app_scopes(uuid, text[]),
  public.create_app_key(uuid, text, timestamptz)
  TO uloggd_authenticated, uloggd_backend;

-- Every account with keys gets one app holding them, with every scope its
-- keys held. Revoked keys come along so the history stays in one place.
WITH owners AS (
  SELECT k.profile_id,
         min(k.created_at) AS first_key,
         coalesce(
           (SELECT array_agg(DISTINCT s ORDER BY s)
              FROM public.api_keys k2, unnest(k2.scopes) s
             WHERE k2.profile_id = k.profile_id AND k2.revoked_at IS NULL),
           '{}'
         ) AS scopes
    FROM public.api_keys k
   WHERE k.app_id IS NULL
   GROUP BY k.profile_id
)
INSERT INTO public.developer_apps (profile_id, name, scopes, created_at, updated_at)
SELECT o.profile_id, 'Meu aplicativo', o.scopes, o.first_key, now()
  FROM owners o
 WHERE NOT EXISTS (
   SELECT 1 FROM public.developer_apps a WHERE a.profile_id = o.profile_id
 );

UPDATE public.api_keys k
   SET app_id = (
     SELECT a.id FROM public.developer_apps a
      WHERE a.profile_id = k.profile_id
      ORDER BY a.created_at
      LIMIT 1
   )
 WHERE k.app_id IS NULL;
