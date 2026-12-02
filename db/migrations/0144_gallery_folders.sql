-- Galeria: folders the owner files their shots and clips under, the way
-- their lists already have shelves (list_folders).
--
--  1. public.gallery_folders: an owner, a name (1 to 60 characters once
--     trimmed, one of each name per owner), a position in the owner's own
--     order (0 to 999, as the list folders' route takes it), the time it was
--     made, and a short public id for addresses (?folder=<public_id>), as a
--     list folder has. At most 100 per owner (22023 `gallery_folder_limit`),
--     counted by a trigger under a lock per owner, so two requests at once
--     cannot both take the hundredth.
--  2. public.screenshots.folder_id: the one folder a shot or a clip is in,
--     or null for the gallery's root. One folder rather than a join table:
--     a picture is a file, and a file manager puts a file in one place (a
--     list can sit on several shelves; that model is the lists' own). The
--     foreign key is (folder_id, profile_id) against the folder's (id,
--     profile_id), so an item can only be filed in a folder of its own
--     author, whoever writes the row, with no trigger to forget. Deleting a
--     folder sets the column back to null (ON DELETE SET NULL (folder_id)):
--     the items go back to the root and nothing is lost.
--  3. Who may do what. A folder is read by its owner, and by anybody else
--     only while it holds a live item they can see: the check reads
--     public.screenshots as the reader, under that table's own policy, so
--     visibility, followers and blocks are its rules, not a copy of them.
--     An empty folder, or one holding only private items, is nobody else's
--     business (the names people give their folders are not nothing), as
--     with the list folders. The owner makes, renames, reorders and deletes
--     their own; the author moves an item with a new column privilege,
--     UPDATE (folder_id), under the existing owner-only update policy.
--
-- A folder carries no visibility of its own: filing a private shot does not
-- publish it and filing a public one does not hide it.
--
-- The build running before this one keeps working: it names the columns it
-- reads, never folder_id, and every item it publishes lands at the root
-- (the column is null by default). Nothing it calls changes.
--
-- Locks. Adding the nullable column without a default and the foreign key
-- takes ACCESS EXCLUSIVE on public.screenshots until the COMMIT; nothing is
-- rewritten and the key is validated against a column that is null in every
-- row. The index on folder_id is partial (filed items only), so it is built
-- from nothing. The lock is taken first, waiting at most 100 ms at a time
-- and tried again a moment later, as 0136 does, so a long read in progress
-- does not queue every request behind this file.
--
-- Safe to run twice: IF NOT EXISTS on the table, the column and the
-- indexes, constraints added only when missing, functions and triggers
-- replaced, policies dropped and created again, grants restated.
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
      LOCK TABLE public.screenshots IN ACCESS EXCLUSIVE MODE;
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

-- The column first: the folders' read policy below names it. Its key comes
-- once the folders exist (2.).
ALTER TABLE public.screenshots ADD COLUMN IF NOT EXISTS folder_id uuid;

-- ---------------------------------------------------------------------------
-- 1. The folders.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.gallery_folders (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  profile_id uuid NOT NULL,
  name text NOT NULL,
  "position" integer DEFAULT 0 NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  public_id text DEFAULT public.new_public_id() NOT NULL,
  CONSTRAINT gallery_folders_pkey PRIMARY KEY (id),
  -- The target of the items' key: a folder and its owner, together.
  CONSTRAINT gallery_folders_owner_key UNIQUE (id, profile_id),
  CONSTRAINT gallery_folders_name_unique UNIQUE (profile_id, name),
  CONSTRAINT gallery_folders_public_id_key UNIQUE (public_id),
  CONSTRAINT gallery_folders_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- As list_folders counts a name: 1 to 60 once trimmed. The route stores
  -- it trimmed, so two names that differ only by spaces are one folder.
  CONSTRAINT gallery_folders_name_length CHECK (
    char_length(btrim(name)) BETWEEN 1 AND 60 AND name = btrim(name)
  ),
  CONSTRAINT gallery_folders_position_range CHECK ("position" BETWEEN 0 AND 999),
  CONSTRAINT gallery_folders_public_id_format CHECK (public_id ~ '^[0-9A-Za-z]{8,24}$')
);

COMMENT ON TABLE public.gallery_folders IS 'Folders an author files their gallery items (public.screenshots, shots and clips) under. No visibility of their own: read by others only while they hold a live item the reader can see. At most 100 per author.';

CREATE INDEX IF NOT EXISTS gallery_folders_profile_idx
  ON public.gallery_folders USING btree (profile_id, "position", created_at);

-- The limit, under a lock per owner so that two inserts at once count each
-- other. Definer, so the count is every folder of the owner's whatever the
-- writer may read (it is the owner, but the count must not depend on it).
CREATE OR REPLACE FUNCTION private.hold_gallery_folder_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(
    hashtextextended('gallery_folders:' || new.profile_id::text, 0)
  );
  IF (SELECT count(*) FROM public.gallery_folders f
       WHERE f.profile_id = new.profile_id) >= 100 THEN
    RAISE EXCEPTION 'gallery_folder_limit: A gallery holds at most 100 folders.'
      USING ERRCODE = '22023';
  END IF;
  RETURN new;
END
$$;
REVOKE ALL ON FUNCTION private.hold_gallery_folder_limit() FROM PUBLIC;

DROP TRIGGER IF EXISTS gallery_folder_limit ON public.gallery_folders;
CREATE TRIGGER gallery_folder_limit
  BEFORE INSERT ON public.gallery_folders
  FOR EACH ROW EXECUTE FUNCTION private.hold_gallery_folder_limit();

ALTER TABLE public.gallery_folders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS gallery_folders_visible_read ON public.gallery_folders;
CREATE POLICY gallery_folders_visible_read ON public.gallery_folders
  FOR SELECT TO uloggd_anon, uloggd_authenticated
  USING (
    profile_id = (SELECT private.current_profile_id())
    -- Read as the reader, under screenshots_visible_read: what they may
    -- see of the items decides whether they may see the heading over them.
    -- Live items only, since a moderator also reads removed ones.
    OR EXISTS (
      SELECT 1 FROM public.screenshots s
       WHERE s.folder_id = gallery_folders.id
         AND s.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS gallery_folders_owner_insert ON public.gallery_folders;
CREATE POLICY gallery_folders_owner_insert ON public.gallery_folders
  FOR INSERT TO uloggd_authenticated
  WITH CHECK (profile_id = (SELECT private.current_profile_id()));

DROP POLICY IF EXISTS gallery_folders_owner_update ON public.gallery_folders;
CREATE POLICY gallery_folders_owner_update ON public.gallery_folders
  FOR UPDATE TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()))
  WITH CHECK (profile_id = (SELECT private.current_profile_id()));

DROP POLICY IF EXISTS gallery_folders_owner_delete ON public.gallery_folders;
CREATE POLICY gallery_folders_owner_delete ON public.gallery_folders
  FOR DELETE TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));

-- The backend role works on the account it is acting for, as on
-- public.screenshots (backend_owned_screenshots).
DROP POLICY IF EXISTS backend_owned_gallery_folders ON public.gallery_folders;
CREATE POLICY backend_owned_gallery_folders ON public.gallery_folders
  TO uloggd_backend
  USING (profile_id = private.current_profile_id())
  WITH CHECK (profile_id = private.current_profile_id());

-- Only the columns a person chooses: the id, the short id and the time are
-- the database's.
REVOKE ALL ON TABLE public.gallery_folders FROM PUBLIC, uloggd_anon, uloggd_authenticated;
GRANT SELECT ON TABLE public.gallery_folders TO uloggd_anon;
GRANT SELECT, DELETE ON TABLE public.gallery_folders TO uloggd_authenticated;
GRANT INSERT (profile_id, name, "position") ON TABLE public.gallery_folders TO uloggd_authenticated;
GRANT UPDATE (name, "position") ON TABLE public.gallery_folders TO uloggd_authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE, REFERENCES, TRIGGER, TRUNCATE
  ON TABLE public.gallery_folders TO uloggd_backend;

-- ---------------------------------------------------------------------------
-- 2. The item's folder.
-- ---------------------------------------------------------------------------

COMMENT ON COLUMN public.screenshots.folder_id IS 'The author''s gallery folder this item is filed in (public.gallery_folders), or null for the gallery''s root. Set back to null when the folder is deleted.';

DO $folder_key$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_folder_fkey'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_folder_fkey
      FOREIGN KEY (folder_id, profile_id)
      REFERENCES public.gallery_folders (id, profile_id)
      ON DELETE SET NULL (folder_id);
  END IF;
END
$folder_key$;

-- A folder's items, newest first, and the key's own lookup when a folder
-- is deleted. Filed items only: the root is read by the author's index.
CREATE INDEX IF NOT EXISTS screenshots_folder_created_idx
  ON public.screenshots USING btree (folder_id, created_at DESC)
  WHERE folder_id IS NOT NULL;

-- Moving an item is its author's, under screenshots_owner_update; the key
-- above decides which folders it can go into.
GRANT UPDATE (folder_id) ON TABLE public.screenshots TO uloggd_authenticated;
