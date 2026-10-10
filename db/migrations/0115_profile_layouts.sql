-- Profile Studio: a profile's own layout.
--
-- A person composes their public profile from typed blocks arranged in
-- sections and columns. The arrangement is a versioned JSON document that the
-- application validates in full (block types, settings, limits) before it
-- reaches here; this table keeps it and decides who may see which copy.
--
-- Each profile has at most one row. No row means the default layout, for the
-- owner and for everyone else, so every profile that exists today keeps the
-- page it has and nothing needs to be backfilled.
--
-- The row holds two documents. `draft` is the owner's working copy, saved
-- every few seconds while they edit, and nobody else ever reads it.
-- `published` is what visitors see, and changes only when the owner publishes.
-- `version` counts changes to the draft; every write states the version it
-- was based on, so two open editors cannot silently overwrite each other.
-- Versions never repeat for a profile, a reset included: the version of a
-- deleted row is remembered and the next row starts above it, so an editor
-- left open from before a reset can never match a version saved after it.
--
-- Nobody writes the table directly: saving, publishing and resetting go
-- through the functions below, which hold the version check and the rate
-- limits, a reset's included. Visitors read the published document through
-- `profile_layout`, which applies the profile's visibility, blocks and
-- suspension.
--
-- The checks here are structural only (an object, a schema number, at most
-- twelve sections, at most 64 KB): a backstop for a write that skipped the
-- application's validation, not a second copy of it.
--
-- Forward only.

CREATE TABLE IF NOT EXISTS public.profile_layouts (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  draft jsonb NOT NULL,
  published jsonb,
  version integer NOT NULL DEFAULT 1,
  published_version integer,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profile_layouts_draft_object
    CHECK (jsonb_typeof(draft) = 'object'),
  CONSTRAINT profile_layouts_draft_size
    CHECK (pg_column_size(draft) <= 65536),
  -- CASE rather than AND: PostgreSQL does not promise to evaluate AND from
  -- left to right, and the cast and the length fail on the wrong type.
  CONSTRAINT profile_layouts_draft_schema CHECK (
    CASE WHEN jsonb_typeof(draft -> 'schema') = 'number'
      THEN (draft ->> 'schema')::numeric BETWEEN 1 AND 100
       AND (draft ->> 'schema')::numeric % 1 = 0
      ELSE false END
  ),
  CONSTRAINT profile_layouts_draft_sections CHECK (
    CASE WHEN jsonb_typeof(draft -> 'sections') = 'array'
      THEN jsonb_array_length(draft -> 'sections') <= 12
      ELSE false END
  ),
  CONSTRAINT profile_layouts_published_object
    CHECK (published IS NULL OR jsonb_typeof(published) = 'object'),
  CONSTRAINT profile_layouts_published_size
    CHECK (published IS NULL OR pg_column_size(published) <= 65536),
  CONSTRAINT profile_layouts_published_schema CHECK (
    published IS NULL OR CASE WHEN jsonb_typeof(published -> 'schema') = 'number'
      THEN (published ->> 'schema')::numeric BETWEEN 1 AND 100
       AND (published ->> 'schema')::numeric % 1 = 0
      ELSE false END
  ),
  CONSTRAINT profile_layouts_published_sections CHECK (
    published IS NULL OR CASE WHEN jsonb_typeof(published -> 'sections') = 'array'
      THEN jsonb_array_length(published -> 'sections') <= 12
      ELSE false END
  ),
  CONSTRAINT profile_layouts_version_positive CHECK (version >= 1),
  -- Published, the version it came from and when are one fact.
  CONSTRAINT profile_layouts_publication_whole CHECK (
    (published IS NULL AND published_version IS NULL AND published_at IS NULL)
    OR (published IS NOT NULL AND published_version BETWEEN 1 AND version
        AND published_at IS NOT NULL)
  )
);
ALTER TABLE public.profile_layouts ENABLE ROW LEVEL SECURITY;

-- The owner reads their own row, draft included, to open the editor. Nobody
-- else reads the table at all: visitors get the published document from
-- profile_layout(), never the row.
DROP POLICY IF EXISTS profile_layouts_owner_read ON public.profile_layouts;
CREATE POLICY profile_layouts_owner_read ON public.profile_layouts
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = private.current_profile_id());

REVOKE ALL ON public.profile_layouts FROM PUBLIC, uloggd_anon, uloggd_authenticated;
GRANT SELECT ON public.profile_layouts TO uloggd_authenticated;
GRANT ALL ON public.profile_layouts TO uloggd_backend;

-- The last version a profile's deleted layout reached. Without it a reset
-- followed by N saves would hand out versions 1..N again, and an editor still
-- open from before the reset at version N would overwrite the new layout with
-- a matching expected_version. Counting per profile rather than with one
-- global sequence keeps a fresh profile at version 1 and keeps the numbers
-- small: saves are limited to 240 per ten minutes, so one profile would need
-- well over a century to leave the integer range, and nobody can spend
-- another profile's range. Only the bookkeeping trigger reads or writes it.
CREATE TABLE IF NOT EXISTS private.profile_layout_retired_versions (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  version integer NOT NULL CHECK (version >= 1)
);
ALTER TABLE private.profile_layout_retired_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.profile_layout_retired_versions
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- The trigger owns the bookkeeping so that no path, the backend role's
-- included, can set a version or keep a stale updated_at: an insert starts
-- one above the last version the profile ever had (1 for a first layout), an
-- update moves the version only when the draft actually changed, so an
-- autosave of an unchanged draft does not invalidate another editor, and a
-- delete remembers the version it removes. It is a definer so that the
-- remembered versions stay out of every role's reach.
--
-- Insert and delete take the profile row lock that claim_rate_limit takes,
-- so a reset and a first save racing each other run one after the other and
-- the save reads the version the reset remembered. When the profile itself is
-- being deleted the row is already gone, there is nothing to remember, and
-- the cascade removes any earlier memory with it.
CREATE OR REPLACE FUNCTION private.profile_layout_bookkeeping() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  if tg_op = 'DELETE' then
    perform 1 from public.profiles p where p.id = old.profile_id for update;
    insert into private.profile_layout_retired_versions as r (profile_id, version)
    select old.profile_id, old.version
     where exists (select 1 from public.profiles p where p.id = old.profile_id)
    on conflict (profile_id)
      do update set version = greatest(r.version, excluded.version);
    return old;
  end if;
  if tg_op = 'INSERT' then
    perform 1 from public.profiles p where p.id = new.profile_id for update;
    new.version := 1 + coalesce((
      select r.version from private.profile_layout_retired_versions r
       where r.profile_id = new.profile_id), 0);
    new.created_at := now();
  else
    if new.profile_id <> old.profile_id then
      raise exception 'a layout belongs to its profile' using errcode = '22023';
    end if;
    new.created_at := old.created_at;
    new.version := case when new.draft is distinct from old.draft
      then old.version + 1 else old.version end;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.profile_layout_bookkeeping() FROM PUBLIC;

DROP TRIGGER IF EXISTS profile_layouts_bookkeeping ON public.profile_layouts;
CREATE TRIGGER profile_layouts_bookkeeping
  BEFORE INSERT OR DELETE OR UPDATE ON public.profile_layouts
  FOR EACH ROW EXECUTE FUNCTION private.profile_layout_bookkeeping();

-- Suspended accounts and sessions missing a required second factor change
-- nothing, here as on every other table of user content.
DROP TRIGGER IF EXISTS require_mfa_for_mutation ON public.profile_layouts;
CREATE TRIGGER require_mfa_for_mutation
  BEFORE INSERT OR DELETE OR UPDATE ON public.profile_layouts
  FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();

/**
 * Saves the caller's draft. `expected_version` is the version the editor
 * loaded: 0 when it believes there is no layout yet. A mismatch is a conflict
 * whose HINT carries the current version (0 when there is no row), so the
 * editor can reload rather than overwrite. Autosave runs every couple of
 * seconds while editing, hence the generous limit.
 */
CREATE OR REPLACE FUNCTION public.save_profile_layout(
  document jsonb,
  expected_version integer
)
RETURNS TABLE (version integer, updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  caller uuid := private.current_profile_id();
  current_version integer;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if document is null then
    raise exception 'a layout document is required' using errcode = '22023';
  end if;
  if expected_version is null or expected_version < 0 then
    raise exception 'expected_version must be 0 or a saved version' using errcode = '22023';
  end if;
  perform private.claim_rate_limit('profile_layout.save', 240, interval '10 minutes');

  if expected_version = 0 then
    return query
    insert into public.profile_layouts as l (profile_id, draft)
    values (caller, document)
    on conflict (profile_id) do nothing
    returning l.version, l.updated_at;
  else
    return query
    update public.profile_layouts as l
       set draft = document
     where l.profile_id = caller and l.version = expected_version
    returning l.version, l.updated_at;
  end if;
  if found then
    return;
  end if;

  select l.version into current_version
    from public.profile_layouts l where l.profile_id = caller;
  raise exception 'The layout changed elsewhere. Reload it before saving.'
    using errcode = '55006', hint = coalesce(current_version, 0)::text;
end;
$$;

/**
 * Publishes the caller's draft as it stands at `expected_version`, so what
 * goes live is exactly what the editor showed when the owner pressed publish.
 */
CREATE OR REPLACE FUNCTION public.publish_profile_layout(expected_version integer)
RETURNS TABLE (version integer, published_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  caller uuid := private.current_profile_id();
  current_version integer;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if expected_version is null or expected_version < 1 then
    raise exception 'expected_version must be a saved version' using errcode = '22023';
  end if;
  perform private.claim_rate_limit('profile_layout.publish', 60, interval '10 minutes');

  return query
  update public.profile_layouts as l
     set published = l.draft,
         published_version = l.version,
         published_at = now()
   where l.profile_id = caller and l.version = expected_version
  returning l.version, l.published_at;
  if found then
    return;
  end if;

  select l.version into current_version
    from public.profile_layouts l where l.profile_id = caller;
  if current_version is null then
    raise exception 'There is no saved layout to publish.' using errcode = 'P0002';
  end if;
  raise exception 'The layout changed elsewhere. Reload it before publishing.'
    using errcode = '55006', hint = current_version::text;
end;
$$;

/**
 * Drops the caller's layout, draft and published alike: the profile goes
 * back to the default layout for everyone. Doing it twice is not an error,
 * though both count against the limit. The next save starts above the
 * version dropped here (see the bookkeeping trigger).
 */
CREATE OR REPLACE FUNCTION public.reset_profile_layout()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  caller uuid := private.current_profile_id();
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  perform private.claim_rate_limit('profile_layout.reset', 30, interval '10 minutes');
  delete from public.profile_layouts l where l.profile_id = caller;
end;
$$;

/**
 * The published layout of `target`, or null for "draw the default". Only the
 * published document ever leaves here, the owner's included; the owner reads
 * the draft from the table. A visitor gets it under the same rule as the
 * profile itself: no block either way, the profile visible to them, and the
 * owner not suspended. Null is also the answer for a profile with no layout,
 * so a refusal looks like the default and says nothing about the draft.
 */
CREATE OR REPLACE FUNCTION public.profile_layout(target uuid) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  select l.published
    from public.profile_layouts l
   where l.profile_id = target
     and (
       l.profile_id = private.current_profile_id()
       or (
         not public.viewer_blocked_with(target)
         and public.profile_visible(target)
         and not exists (select 1 from public.profile_suspension(target))
       )
     )
$$;

REVOKE ALL ON FUNCTION public.save_profile_layout(jsonb, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.publish_profile_layout(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reset_profile_layout() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.profile_layout(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_profile_layout(jsonb, integer),
  public.publish_profile_layout(integer),
  public.reset_profile_layout()
  TO uloggd_authenticated, uloggd_backend;
GRANT EXECUTE ON FUNCTION public.profile_layout(uuid)
  TO uloggd_anon, uloggd_authenticated, uloggd_backend;
