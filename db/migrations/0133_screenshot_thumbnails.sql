-- Capture thumbnails: a small WebP next to each screenshot, for the grids.
--
-- A gallery page, the profile block and the feed load up to 48 captures of
-- up to 1920x1080 each, the stored picture itself, on phones too. The media
-- pipeline now also stores a roughly 640px wide WebP of every new capture
-- (no upscaling), and a backfill job the owner runs once makes one for the
-- captures that existed before. The capture page and the lightbox keep the
-- full picture.
--
--  1. Three nullable columns on public.screenshots: `thumbnail_url` (an
--     owned storage key under the owner's screenshots/ prefix, as
--     `image_url` holds; never a remote address), `thumbnail_width` and
--     `thumbnail_height`, set together or not at all. Readable wherever the
--     row is (the table-level SELECT of anon and authenticated, under the
--     same read policy). Written only by the media pipeline: uloggd_backend
--     under its owner-bound policy at upload, and the backfill through the
--     definer functions below. The author's column grants do not include
--     them, and anon loses the table-level INSERT, UPDATE and DELETE it
--     still held from the old data API, which no policy ever let it use.
--  2. Media cleanup knows the new key: deleting a capture queues both files,
--     replacing a thumbnail queues the old one, and media_is_referenced
--     keeps a thumbnail that a row still points at. A capture whose picture
--     is replaced (the legacy media migration does that) loses its
--     thumbnail in the same statement unless the writer sets a new one, so
--     a grid never shows the old picture; the backfill then makes a new one.
--  3. The backfill: private.claim_screenshot_thumbnails leases a batch of
--     live captures without a thumbnail, newest first, so two runs never
--     work on one capture; private.complete_screenshot_thumbnail stores the
--     result under the lease, only while the capture still has no thumbnail
--     and the same picture; private.fail_screenshot_thumbnail gives a lease
--     back after a failure; private.screenshot_thumbnail_backlog counts what
--     is left. A claim counts as an attempt (a run stopped halfway costs its
--     batch one each, and a picture that crashes the job cannot loop
--     forever); after five, or one failure marked permanent, a capture is
--     left alone until somebody deletes its job row. All four are
--     uloggd_backend's only.
--
-- The build running before this one keeps working: it inserts captures
-- without the new columns (null, so the backfill makes their thumbnails),
-- reads the columns it names, and its cleanup worker calls the same
-- media_is_referenced. Nothing it calls changes signature.
--
-- Locks. The file takes ACCESS EXCLUSIVE on public.screenshots until the
-- COMMIT, which follows within milliseconds (two nullable columns without a
-- default rewrite nothing, the checks are added NOT VALID because every row
-- written before this file has nulls there, and building the partial index
-- reads the table once). It locks no other existing table, so it cannot wait in
-- a circle with a request or an account deletion. It still asks for the
-- lock 100 ms at a time, so a long read of the gallery never queues every
-- other read of it behind this file for the runner's 8 seconds.
--
-- Apply it before the build that uses it (migration first, then the
-- replicas, one at a time).
--
-- Safe to run twice: the columns, the table and the index are IF NOT
-- EXISTS, the checks are added only when missing, functions and triggers
-- are replaced, grants are restated.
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

-- ---------------------------------------------------------------------------
-- 1. The columns, and who writes them.
-- ---------------------------------------------------------------------------

ALTER TABLE public.screenshots
  ADD COLUMN IF NOT EXISTS thumbnail_url text,
  ADD COLUMN IF NOT EXISTS thumbnail_width integer,
  ADD COLUMN IF NOT EXISTS thumbnail_height integer;

DO $thumbnail_checks$
BEGIN
  -- An owned key under the capture owner's screenshots/ prefix, as the
  -- pipeline names every upload (newMediaKey). valid_media_reference also
  -- accepts the legacy ImgChest addresses for `image_url`; a thumbnail was
  -- never one, so it is refused here, which also keeps control characters
  -- out of anything that reaches a CSS url().
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_thumbnail_url_check'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_thumbnail_url_check
      CHECK (
        thumbnail_url IS NULL
        OR (thumbnail_url !~ '^https://'
            AND public.valid_media_reference(thumbnail_url, profile_id, 'screenshots'))
      ) NOT VALID;
  END IF;
  -- The three together or not at all, within the limits of the picture.
  -- The sizes are named NOT NULL on their own: a null in BETWEEN makes the
  -- whole check null, which a CHECK lets through.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_thumbnail_size_check'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_thumbnail_size_check
      CHECK (
        (thumbnail_url IS NULL AND thumbnail_width IS NULL AND thumbnail_height IS NULL)
        OR (thumbnail_url IS NOT NULL
            AND thumbnail_width IS NOT NULL AND thumbnail_height IS NOT NULL
            AND thumbnail_width BETWEEN 1 AND 2560
            AND thumbnail_height BETWEEN 1 AND 2560)
      ) NOT VALID;
  END IF;
END
$thumbnail_checks$;

-- What the backfill reads: live captures still without a thumbnail, newest
-- first (the ones most looked at). The index empties as the job runs.
CREATE INDEX IF NOT EXISTS screenshots_thumbnail_missing_idx
  ON public.screenshots (created_at DESC, id DESC)
  WHERE thumbnail_url IS NULL AND deleted_at IS NULL;

-- anon reads captures and never wrote one: no policy lets it, and now no
-- privilege either. The author's UPDATE stays the column list it was
-- (comments_scope, contains_spoilers, deleted_at, description, sensitive,
-- updated_at, visibility), which does not name the thumbnail.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.screenshots FROM uloggd_anon;

-- ---------------------------------------------------------------------------
-- 2. Media cleanup.
-- ---------------------------------------------------------------------------

-- A thumbnail is of the picture it was made from. When a writer replaces
-- the picture and leaves the thumbnail as it was, the thumbnail goes; the
-- cleanup trigger below queues its file with the old picture's.
CREATE OR REPLACE FUNCTION private.drop_stale_screenshot_thumbnail()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
begin
  if new.thumbnail_url is not distinct from old.thumbnail_url then
    new.thumbnail_url := null;
    new.thumbnail_width := null;
    new.thumbnail_height := null;
  end if;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.drop_stale_screenshot_thumbnail() FROM PUBLIC;

CREATE OR REPLACE TRIGGER screenshot_thumbnail_follows_image
  BEFORE UPDATE OF image_url ON public.screenshots
  FOR EACH ROW
  WHEN (old.image_url IS DISTINCT FROM new.image_url)
  EXECUTE FUNCTION private.drop_stale_screenshot_thumbnail();

-- Deleting a capture (its owner, a cascade from the account) or replacing
-- its picture queues both files. A column-specific trigger does not see a
-- change a BEFORE trigger makes, so the thumbnail dropped above is queued
-- here, by the trigger the picture's change fires.
CREATE OR REPLACE TRIGGER screenshot_media_cleanup
  AFTER DELETE OR UPDATE OF image_url ON public.screenshots
  FOR EACH ROW
  EXECUTE FUNCTION public.enqueue_old_media('image_url', 'thumbnail_url');

-- A thumbnail replaced on its own (made again by a later job) queues the
-- old file.
CREATE OR REPLACE TRIGGER screenshot_thumbnail_cleanup
  AFTER UPDATE OF thumbnail_url ON public.screenshots
  FOR EACH ROW
  WHEN (old.thumbnail_url IS DISTINCT FROM new.thumbnail_url)
  EXECUTE FUNCTION public.enqueue_old_media('thumbnail_url');

-- The cleanup worker removes a queued file only when no row points at it.
CREATE OR REPLACE FUNCTION public.media_is_referenced(key text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select exists(select 1 from public.profiles where avatar_url=key or banner_url=key)
 or exists(select 1 from public.profile_image_history where image_url=key)
 or exists(select 1 from public.screenshots where image_url=key or thumbnail_url=key)
 or exists(select 1 from public.diary_entry_images where image_url=key)
 or exists(select 1 from public.drafts where image_url=key)
 or exists(select 1 from public.developer_apps where icon_url=key)
 or exists(select 1 from public.profile_layout_media where storage_key=key)
 or exists(select 1 from public.arcade_app_media where image_url=key)
$$;
REVOKE ALL ON FUNCTION public.media_is_referenced(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.media_is_referenced(text) TO uloggd_backend;

-- ---------------------------------------------------------------------------
-- 3. The backfill.
-- ---------------------------------------------------------------------------

-- One row per capture a run has claimed and not finished. Kept apart from
-- the capture, which every reader can see, and reachable only through the
-- functions below.
CREATE TABLE IF NOT EXISTS private.screenshot_thumbnail_jobs (
  screenshot_id uuid PRIMARY KEY REFERENCES public.screenshots(id) ON DELETE CASCADE,
  lease_token uuid,
  locked_until timestamptz,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  last_error varchar(64),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.screenshot_thumbnail_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.screenshot_thumbnail_jobs
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- Leases up to `batch_size` (1 to 100) live captures without a thumbnail,
-- newest first, for `lease_seconds` (30 to 3600). The capture rows are
-- locked while the claim runs and skipped when another claim holds them,
-- and a lease still running is never taken over, so two runs at once never
-- get the same capture. A capture claimed five times is left alone.
CREATE OR REPLACE FUNCTION private.claim_screenshot_thumbnails(
  batch_size integer DEFAULT 16,
  lease_seconds integer DEFAULT 300
)
RETURNS TABLE(screenshot_id uuid, profile_id uuid, image_url text, width integer, height integer, lease_token uuid, attempts smallint)
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  with candidates as (
    select s.id, s.profile_id, s.image_url, s.width, s.height, s.created_at
      from public.screenshots s
     where s.thumbnail_url is null
       and s.deleted_at is null
       and not exists (
         select 1 from private.screenshot_thumbnail_jobs j
          where j.screenshot_id = s.id
            and (j.attempts >= 5 or j.locked_until > now())
       )
     order by s.created_at desc, s.id desc
     limit greatest(1, least(coalesce(batch_size, 16), 100))
     for no key update of s skip locked
  ),
  leased as (
    insert into private.screenshot_thumbnail_jobs as j
      (screenshot_id, lease_token, locked_until, attempts, last_error, updated_at)
    select c.id, pg_catalog.gen_random_uuid(),
           now() + make_interval(secs => greatest(30, least(coalesce(lease_seconds, 300), 3600))),
           1, null, now()
      from candidates c
    on conflict (screenshot_id) do update
      set lease_token = excluded.lease_token,
          locked_until = excluded.locked_until,
          attempts = j.attempts + 1,
          updated_at = now()
      -- Read on the newest version of the row: a claim that started before
      -- another one committed does not take its lease over.
      where j.attempts < 5
        and (j.locked_until is null or j.locked_until <= now())
    returning j.screenshot_id, j.lease_token, j.attempts
  )
  select c.id, c.profile_id, c.image_url, c.width, c.height, l.lease_token, l.attempts
    from leased l
    join candidates c on c.id = l.screenshot_id
   order by c.created_at desc, c.id desc
$$;

-- Stores a thumbnail made under a lease and ends the lease. False when the
-- lease is not this one any more (it ran out and was claimed again), when
-- the capture got a thumbnail meanwhile, or when its picture is no longer
-- `source_image`: the caller then removes the file it uploaded. A key that
-- is not under the capture owner's screenshots/ prefix is refused by the
-- column's check (23514) and the lease stays.
CREATE OR REPLACE FUNCTION private.complete_screenshot_thumbnail(
  target uuid,
  token uuid,
  source_image text,
  thumb_url text,
  thumb_width integer,
  thumb_height integer
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  delete from private.screenshot_thumbnail_jobs j
   where j.screenshot_id = target and j.lease_token = token;
  if not found then
    return false;
  end if;
  -- Not a change by the author: updated_at stays.
  update public.screenshots s
     set thumbnail_url = thumb_url,
         thumbnail_width = thumb_width,
         thumbnail_height = thumb_height
   where s.id = target
     and s.thumbnail_url is null
     and s.image_url = source_image;
  return found;
end;
$$;

-- Gives a lease back after a failure, with a short code for the owner to
-- read later (lowercase letters, digits and underscores; anything else is
-- stored as `failed`, so no message, address or key is ever kept). The
-- capture waits five minutes before it can be claimed again; `permanent`
-- (a picture that cannot be read at all) leaves it alone for good.
CREATE OR REPLACE FUNCTION private.fail_screenshot_thumbnail(
  target uuid,
  token uuid,
  code text,
  permanent boolean DEFAULT false
)
RETURNS boolean
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  with failed as (
    update private.screenshot_thumbnail_jobs j
       set lease_token = null,
           locked_until = now() + interval '5 minutes',
           attempts = case when coalesce(permanent, false) then 5 else j.attempts end,
           last_error = case when code ~ '^[a-z0-9_]{1,64}$' then code else 'failed' end,
           updated_at = now()
     where j.screenshot_id = target and j.lease_token = token
    returning 1
  )
  select exists (select 1 from failed)
$$;

-- What is left: live captures without a thumbnail, how many of them are
-- leased or waiting after a failure, and how many were given up.
CREATE OR REPLACE FUNCTION private.screenshot_thumbnail_backlog()
RETURNS TABLE(missing bigint, held bigint, given_up bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select count(*),
         count(*) filter (where j.attempts < 5 and j.locked_until > now()),
         count(*) filter (where j.attempts >= 5)
    from public.screenshots s
    left join private.screenshot_thumbnail_jobs j on j.screenshot_id = s.id
   where s.thumbnail_url is null and s.deleted_at is null
$$;

REVOKE ALL ON FUNCTION
  private.claim_screenshot_thumbnails(integer, integer),
  private.complete_screenshot_thumbnail(uuid, uuid, text, text, integer, integer),
  private.fail_screenshot_thumbnail(uuid, uuid, text, boolean),
  private.screenshot_thumbnail_backlog()
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  private.claim_screenshot_thumbnails(integer, integer),
  private.complete_screenshot_thumbnail(uuid, uuid, text, text, integer, integer),
  private.fail_screenshot_thumbnail(uuid, uuid, text, boolean),
  private.screenshot_thumbnail_backlog()
  TO uloggd_backend;
