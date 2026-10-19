-- Galeria: clips (short videos) as rows of public.screenshots, beside the
-- shots (images) the table holds today.
--
-- A clip is a screenshot row of `media_kind = 'video'`, so it inherits
-- everything a capture already has: comments, likes, notifications, reports
-- and moderation, XP, the feed, the account export and erasure. Nothing is
-- renamed: the table, `content_type 'screenshot'`, the notification kinds,
-- the `SCREENSHOT` report kind and the `screenshots.*` scopes all stay.
--
--  1. Eight columns. `media_kind` ('image' or 'video', default 'image') and,
--     for a clip only, `video_url` (the key of the video file),
--     `video_container` (webm or mp4), `video_codec` (vp9 or h264),
--     `audio_codec` (opus or aac, null without audio), `duration_ms`
--     (1 to 60000), `video_bytes` (1 to 7340032, 7 MiB) and `frame_rate`
--     (above 0, at most 60). An image row keeps today's rules exactly and
--     has every video column null. A video row has all of them but the audio
--     codec, VP9 only in WebM and H.264 only in MP4, Opus only in WebM and
--     AAC only in MP4, and a video key whose extension is its container.
--     Its `image_url` is the poster (AVIF) and its thumbnail (required) the
--     640 px WebP of the poster, both under the owner's `clips/` prefix;
--     `width` and `height` are the video's display size.
--  2. Keys. A shot's picture and thumbnail stay
--     `valid_media_reference(..., 'screenshots')`; a clip's poster and
--     thumbnail are `valid_media_reference(..., 'clips')`, never a remote
--     address, the poster `.avif` and the thumbnail `.webp`, as the
--     pipeline names them. The video key has a check of its own,
--     `public.valid_clip_video_key`: `clips/<owner>/<uuid>.webm|mp4` and
--     nothing else, so no other prefix ever accepts a video extension.
--  3. Cleanup. `clips` joins the prefix lists (`enqueue_old_media`, the
--     queue's and the migration ledger's checks), the queue also accepts a
--     video key, deleting a clip queues its video with its poster and
--     thumbnail, and `media_is_referenced` keeps a video a row still names.
--  4. A clip's kind and video are fixed once it is published (22023
--     `clip_video_fixed`): a different video is a new clip. That keeps the
--     quotas below exact without recounting on every update, and a shot can
--     never turn into a clip around them. The poster may change, with its
--     thumbnail in the same statement.
--  5. Quotas, counted here so that no route can forget them, for every
--     writer: at most 10 clips published in 24 hours (53400
--     `clip_quota_daily`, the seconds until the next one may go in HINT),
--     and at most 300 clips and 1 GiB of video held (22023
--     `clip_quota_total`, DETAIL `clips` or `bytes`). The daily count is a
--     ledger of publications (`private.rate_events`, action
--     `clip_publish`), so deleting a clip does not give its day back; the
--     totals count the live clips an account holds, so a clip staff removed
--     no longer counts against its author, who cannot delete it.
--     `public.clip_quota()` reads the caller's numbers, for the route's check
--     before it spends work on an upload. The 20 captures an hour the routes
--     already count stay as they are.
--  6. The thumbnail backfill of 0133 claims, completes and counts images
--     only: a clip's thumbnail is made at upload, from its poster.
--  7. The moderation target of a reported screenshot (and with it the queue,
--     the case and the report reads) carries `media_kind`, `video_url` (the
--     key) and `duration_ms`, so a moderator can play the clip.
--     `moderate_screenshot` already removes either kind. The account export
--     carries every column of the row (`to_jsonb`), and erasing captures
--     deletes the rows, whose triggers queue every file, so neither changes.
--
-- The build running before this one keeps working: it inserts captures
-- without the new columns (an image, by default), reads only the columns it
-- names, and every function it calls keeps its signature and its answers
-- for images. Clips appear only once the build that writes them is live.
-- A build before clips that meets one (the replica not yet replaced during
-- the roll, or every replica after a rollback past the clips build) does
-- not know the `clips/` prefix. Its MEDIA_KEY resolves neither the poster
-- nor the thumbnail to a URL, so the page gets the bare key as a relative
-- address: a broken picture. Its cleanup drain takes the oldest queued keys
-- whoever queued them, hands an unnamed `clips/` key to removeImage, which
-- returns without deleting a prefix it does not own, and then deletes the
-- queue row as if the file were gone. So the video, poster and thumbnail of
-- a clip deleted in that window stay in Blob, named by no row. The window
-- is the roll (minutes; clips are only created through the new build) plus
-- any rollback past it. The recovery is a sweep of the `clips/` objects
-- that media_is_referenced does not name (docs/operations/square-blob-media.md,
-- "Builds before clips").
--
-- Locks. The file takes ACCESS EXCLUSIVE on public.screenshots,
-- public.media_delete_queue and public.media_migrations until the COMMIT,
-- which follows within milliseconds: the new columns have no default or a
-- constant one, so nothing is rewritten; the checks on screenshots are added
-- NOT VALID, because every row written before this file is an image row,
-- with nulls in the new columns, for which the replaced checks say exactly
-- what the validated ones they replace said; the two queue checks are
-- validated, reading two small tables. Requests reach these tables in more
-- than one order (deleting a capture writes the queue after the capture; an
-- account deletion's cascades can queue the files of its image history or
-- its journal before they reach its captures), so the three are taken
-- together, each waiting at most 100 ms, and released to be tried
-- again a moment later when one cannot be had, as 0135 does. Replacing the
-- SQL functions takes ACCESS SHARE on the tables they read and ROW EXCLUSIVE
-- on private.screenshot_thumbnail_jobs, which the claim writes; neither
-- waits for anything but DDL.
--
-- Apply it before the build that uses it (migration first, then the
-- replicas, one at a time).
--
-- Safe to run twice: the columns are IF NOT EXISTS, a check is added only
-- when missing (a replaced one only when it is not the new one yet),
-- functions and triggers are replaced, grants are restated.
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
      LOCK TABLE public.screenshots, public.media_delete_queue, public.media_migrations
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
-- 1. The video key.
-- ---------------------------------------------------------------------------

-- A clip's video, as the pipeline names it (newMediaKey): the owner's
-- clips/ prefix, a random UUID, and the container's extension. Kept apart
-- from valid_media_reference, whose picture extensions every prefix shares:
-- widening that one would let an avatar or a journal image be a video.
CREATE OR REPLACE FUNCTION public.valid_clip_video_key(value text, owner uuid)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  select value ~ ('^clips/' || owner::text
    || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webm|mp4)$')
$$;
-- Checks run with the writer's privileges, so every role that writes a
-- screenshot or the queue calls it, as valid_media_reference.
REVOKE ALL ON FUNCTION public.valid_clip_video_key(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.valid_clip_video_key(text, uuid)
  TO uloggd_anon, uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 2. The columns and the row rules.
-- ---------------------------------------------------------------------------

ALTER TABLE public.screenshots
  ADD COLUMN IF NOT EXISTS media_kind text NOT NULL DEFAULT 'image',
  ADD COLUMN IF NOT EXISTS video_url text,
  ADD COLUMN IF NOT EXISTS video_container text,
  ADD COLUMN IF NOT EXISTS video_codec text,
  ADD COLUMN IF NOT EXISTS audio_codec text,
  ADD COLUMN IF NOT EXISTS duration_ms integer,
  ADD COLUMN IF NOT EXISTS video_bytes integer,
  ADD COLUMN IF NOT EXISTS frame_rate numeric(5,2);

COMMENT ON COLUMN public.screenshots.media_kind IS 'image (a shot) or video (a clip). Fixed once the row exists. A clip''s image_url is its poster and its thumbnail the poster''s 640 px WebP.';
COMMENT ON COLUMN public.screenshots.video_url IS 'A clip''s video: an owned key clips/<owner>/<uuid>.webm|mp4 (valid_clip_video_key), the extension its container. Null for a shot.';

DO $clip_checks$
BEGIN
  -- One check per column, so a refusal names the value that was wrong. The
  -- sizes and the frame rate are null on a shot, which a CHECK lets
  -- through; the row rules below say when they must be there.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_media_kind_check'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_media_kind_check
      CHECK (media_kind IN ('image', 'video')) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_video_container_check'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_video_container_check
      CHECK (video_container IN ('webm', 'mp4')) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_video_codec_check'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_video_codec_check
      CHECK (video_codec IN ('vp9', 'h264')) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_audio_codec_check'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_audio_codec_check
      CHECK (audio_codec IN ('opus', 'aac')) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_duration_ms_check'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_duration_ms_check
      CHECK (duration_ms BETWEEN 1 AND 60000) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_video_bytes_check'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_video_bytes_check
      CHECK (video_bytes BETWEEN 1 AND 7340032) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_frame_rate_check'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_frame_rate_check
      CHECK (frame_rate > 0 AND frame_rate <= 60) NOT VALID;
  END IF;
  -- The video key: the owner's clips/ prefix and a video extension, never a
  -- remote address (the pattern is anchored at clips/).
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_video_url_check'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_video_url_check
      CHECK (video_url IS NULL OR public.valid_clip_video_key(video_url, profile_id)) NOT VALID;
  END IF;
  -- A shot has no video columns at all; a clip has every one but the audio
  -- codec (a clip may be silent), and its poster's thumbnail (the 0133
  -- size check then requires its width and height). The columns are named
  -- NOT NULL one by one, so a missing one is a false and not a null.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_media_kind_columns_check'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_media_kind_columns_check
      CHECK (
        (media_kind = 'image'
          AND video_url IS NULL AND video_container IS NULL AND video_codec IS NULL
          AND audio_codec IS NULL AND duration_ms IS NULL AND video_bytes IS NULL
          AND frame_rate IS NULL)
        OR (media_kind = 'video'
          AND video_url IS NOT NULL AND video_container IS NOT NULL
          AND video_codec IS NOT NULL AND duration_ms IS NOT NULL
          AND video_bytes IS NOT NULL AND frame_rate IS NOT NULL
          AND thumbnail_url IS NOT NULL)
      ) NOT VALID;
  END IF;
  -- The two formats a clip can be, whole: VP9 with Opus in WebM, H.264 with
  -- AAC in MP4, and a key whose extension is the container, since Blob
  -- serves the file with the type its extension names.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_video_format_check'
       AND conrelid = 'public.screenshots'::regclass
  ) THEN
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_video_format_check
      CHECK (
        video_container IS NULL
        OR (video_container = 'webm' AND video_codec = 'vp9'
            AND (audio_codec IS NULL OR audio_codec = 'opus')
            AND video_url ~ '\.webm$')
        OR (video_container = 'mp4' AND video_codec = 'h264'
            AND (audio_codec IS NULL OR audio_codec = 'aac')
            AND video_url ~ '\.mp4$')
      ) NOT VALID;
  END IF;

  -- The picture and its thumbnail, by kind. A shot's are what they were
  -- (the legacy ImgChest addresses included, for the picture, and either
  -- picture extension for both); a clip's poster and thumbnail are owned
  -- keys under its clips/ prefix, the poster an AVIF and the thumbnail a
  -- WebP, as the pipeline makes them. Replaced under the same names, once:
  -- the extension each one pins marks the definition this file writes (no
  -- earlier definition of either check names one).
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_image_url_check'
       AND conrelid = 'public.screenshots'::regclass
       AND pg_get_constraintdef(oid) LIKE '%avif%'
  ) THEN
    ALTER TABLE public.screenshots DROP CONSTRAINT IF EXISTS screenshots_image_url_check;
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_image_url_check
      CHECK (
        image_url IS NULL
        OR CASE WHEN media_kind = 'video'
             THEN image_url !~ '^https://'
                  AND image_url ~ '\.avif$'
                  AND public.valid_media_reference(image_url, profile_id, 'clips')
             ELSE public.valid_media_reference(image_url, profile_id, 'screenshots')
           END
      ) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'screenshots_thumbnail_url_check'
       AND conrelid = 'public.screenshots'::regclass
       AND pg_get_constraintdef(oid) LIKE '%webp%'
  ) THEN
    ALTER TABLE public.screenshots DROP CONSTRAINT IF EXISTS screenshots_thumbnail_url_check;
    ALTER TABLE public.screenshots ADD CONSTRAINT screenshots_thumbnail_url_check
      CHECK (
        thumbnail_url IS NULL
        OR (thumbnail_url !~ '^https://'
            AND CASE WHEN media_kind = 'video'
                  THEN thumbnail_url ~ '\.webp$'
                       AND public.valid_media_reference(thumbnail_url, profile_id, 'clips')
                  ELSE public.valid_media_reference(thumbnail_url, profile_id, 'screenshots')
                END)
      ) NOT VALID;
  END IF;
END
$clip_checks$;

-- Who writes the new columns: the media pipeline alone, as uloggd_backend
-- under its owner-bound policy. The author's UPDATE stays the column list it
-- was (comments_scope, contains_spoilers, deleted_at, description,
-- sensitive, updated_at, visibility), the author has no INSERT, and anon no
-- write privilege on the table (0133); nothing here grants either one more.

-- A clip's kind and video do not change: a different video is a new clip,
-- and a shot never becomes one around the quotas. The poster may be
-- replaced (with its thumbnail, or the update fails the row rules).
CREATE OR REPLACE FUNCTION private.keep_screenshot_media()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
begin
  raise exception 'clip_video_fixed' using errcode = '22023',
    detail = 'A capture keeps its kind, and a clip its video; publish a new one instead.';
end;
$$;
REVOKE ALL ON FUNCTION private.keep_screenshot_media() FROM PUBLIC;

CREATE OR REPLACE TRIGGER screenshot_media_fixed
  BEFORE UPDATE OF media_kind, video_url, video_container, video_codec, audio_codec,
    duration_ms, video_bytes, frame_rate ON public.screenshots
  FOR EACH ROW
  WHEN (old.media_kind IS DISTINCT FROM new.media_kind
    OR old.video_url IS DISTINCT FROM new.video_url
    OR old.video_container IS DISTINCT FROM new.video_container
    OR old.video_codec IS DISTINCT FROM new.video_codec
    OR old.audio_codec IS DISTINCT FROM new.audio_codec
    OR old.duration_ms IS DISTINCT FROM new.duration_ms
    OR old.video_bytes IS DISTINCT FROM new.video_bytes
    OR old.frame_rate IS DISTINCT FROM new.frame_rate)
  EXECUTE FUNCTION private.keep_screenshot_media();

-- ---------------------------------------------------------------------------
-- 3. Quotas.
-- ---------------------------------------------------------------------------

-- An account's clip numbers and their limits, in one place: clips
-- published in the last 24 hours (the ledger, which a deletion does not
-- shorten) and, when that is full, the seconds until the oldest of them
-- leaves the window; the live clips it holds and their bytes. A clip staff
-- removed is not counted: its author can no longer see or delete it.
CREATE OR REPLACE FUNCTION private.clip_quota_of(owner uuid)
RETURNS TABLE(today integer, today_limit integer, retry_after integer,
              clips integer, clips_limit integer, bytes bigint, bytes_limit bigint)
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
  with published as (
    select count(*)::integer as n, min(e.created_at) as oldest
      from private.rate_events e
     where e.profile_id = owner
       and e.action = 'clip_publish'
       and e.created_at > clock_timestamp() - interval '24 hours'
  ),
  held as (
    select count(*)::integer as n, coalesce(sum(s.video_bytes), 0)::bigint as total
      from public.screenshots s
     where s.profile_id = owner
       and s.media_kind = 'video'
       and s.deleted_at is null
  )
  select published.n, 10,
         case when published.n >= 10 then greatest(1, ceil(extract(epoch from
           (published.oldest + interval '24 hours' - clock_timestamp())))::integer) end,
         held.n, 300, held.total, 1073741824::bigint
    from published, held
$$;
REVOKE ALL ON FUNCTION private.clip_quota_of(uuid)
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- Every clip inserted, by any writer. The account's profile row is taken
-- (FOR NO KEY UPDATE, which the foreign keys of likes and follows pass)
-- before counting, so two uploads finishing together count each other
-- instead of both taking the last place; an account deletion holding that
-- row first makes the upload wait and then fail on its foreign key. A full
-- account is refused before a full day, since waiting would not help it.
-- The publication joins the ledger only with the row: a refused insert,
-- here or by a check after this trigger, rolls it back with everything else.
CREATE OR REPLACE FUNCTION private.hold_clip_quota()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  quota record;
begin
  perform 1 from public.profiles p where p.id = new.profile_id for no key update;
  select * into quota from private.clip_quota_of(new.profile_id);
  if quota.clips >= quota.clips_limit then
    raise exception 'clip_quota_total' using errcode = '22023',
      detail = 'clips', hint = 'clip_quota_total';
  end if;
  if quota.bytes + new.video_bytes > quota.bytes_limit then
    raise exception 'clip_quota_total' using errcode = '22023',
      detail = 'bytes', hint = 'clip_quota_total';
  end if;
  if quota.today >= quota.today_limit then
    raise exception 'clip_quota_daily' using errcode = '53400',
      detail = 'At most 10 clips in 24 hours.', hint = quota.retry_after::text;
  end if;
  -- Entries outside the window are of no use; dropping them here keeps the
  -- ledger bounded without a job, as claim_rate_limit does.
  delete from private.rate_events e
   where e.profile_id = new.profile_id
     and e.action = 'clip_publish'
     and e.created_at <= clock_timestamp() - interval '24 hours';
  insert into private.rate_events (profile_id, action)
  values (new.profile_id, 'clip_publish');
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.hold_clip_quota() FROM PUBLIC;

CREATE OR REPLACE TRIGGER screenshot_clip_quota
  BEFORE INSERT ON public.screenshots
  FOR EACH ROW
  WHEN (new.media_kind = 'video')
  EXECUTE FUNCTION private.hold_clip_quota();

-- The caller's numbers, one row: what the upload route checks before it
-- decodes a clip, and what the form can say ("3 of 10 today"). The insert
-- checks again, under the lock, whatever the route read.
CREATE OR REPLACE FUNCTION public.clip_quota()
RETURNS TABLE(today integer, today_limit integer, retry_after integer,
              clips integer, clips_limit integer, bytes bigint, bytes_limit bigint)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  caller uuid := private.current_profile_id();
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  return query select * from private.clip_quota_of(caller);
end;
$$;
REVOKE ALL ON FUNCTION public.clip_quota() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clip_quota() TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 4. Media cleanup.
-- ---------------------------------------------------------------------------

-- The prefix lists gain clips, and a video key is accepted wherever a key
-- is queued. Everything else is as 0119 left it.
CREATE OR REPLACE FUNCTION public.enqueue_old_media() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare owner uuid; candidate text;
begin
 owner := (to_jsonb(old)->>(case when tg_table_name='profiles' then 'id' else 'profile_id' end))::uuid;
 for candidate in select jsonb_extract_path_text(to_jsonb(old), v) from unnest(tg_argv) v loop
   if candidate is not null
      and candidate !~ '^https://'
      and (public.valid_media_reference(candidate, owner, '(avatars|banners|screenshots|journal|layout|clips)')
           or public.valid_clip_video_key(candidate, owner)) then
     insert into public.media_delete_queue(storage_key,profile_id) values(candidate,owner) on conflict do nothing;
   end if;
 end loop;
 return null;
end $$;

DO $queue_checks$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'media_delete_queue_check'
       AND conrelid = 'public.media_delete_queue'::regclass
       AND pg_get_constraintdef(oid) LIKE '%clips%'
  ) THEN
    ALTER TABLE public.media_delete_queue DROP CONSTRAINT IF EXISTS media_delete_queue_check;
    ALTER TABLE public.media_delete_queue ADD CONSTRAINT media_delete_queue_check CHECK (
      (public.valid_media_reference(storage_key, profile_id, '(avatars|banners|screenshots|journal|layout|clips)')
       OR public.valid_clip_video_key(storage_key, profile_id))
      AND storage_key !~ '^https://'
    );
  END IF;
  -- The legacy migration ledger never holds a video (nothing in ImgChest is
  -- one), but it lists the prefixes the queue does.
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'media_migrations_check'
       AND conrelid = 'public.media_migrations'::regclass
       AND pg_get_constraintdef(oid) LIKE '%clips%'
  ) THEN
    ALTER TABLE public.media_migrations DROP CONSTRAINT IF EXISTS media_migrations_check;
    ALTER TABLE public.media_migrations ADD CONSTRAINT media_migrations_check CHECK (
      public.valid_media_reference(storage_key, profile_id, '(avatars|banners|screenshots|journal|layout|clips)')
      AND storage_key !~ '^https://'
    );
  END IF;
END
$queue_checks$;

-- Deleting a clip (its owner, erasure, a cascade from the account) queues
-- its video; screenshot_media_cleanup (0133) queues the poster and the
-- thumbnail as it does a shot's picture. Replacing the poster leaves the
-- video alone. The video itself never changes (screenshot_media_fixed), so
-- only a deletion releases it; a later file that lets it change must queue
-- the old one on that update too.
CREATE OR REPLACE TRIGGER screenshot_video_cleanup
  AFTER DELETE ON public.screenshots
  FOR EACH ROW
  EXECUTE FUNCTION public.enqueue_old_media('video_url');

-- The cleanup worker removes a queued file only when no row points at it.
CREATE OR REPLACE FUNCTION public.media_is_referenced(key text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
 select exists(select 1 from public.profiles where avatar_url=key or banner_url=key)
 or exists(select 1 from public.profile_image_history where image_url=key)
 or exists(select 1 from public.screenshots where image_url=key or thumbnail_url=key or video_url=key)
 or exists(select 1 from public.diary_entry_images where image_url=key)
 or exists(select 1 from public.drafts where image_url=key)
 or exists(select 1 from public.developer_apps where icon_url=key)
 or exists(select 1 from public.profile_layout_media where storage_key=key)
 or exists(select 1 from public.arcade_app_media where image_url=key)
$$;
REVOKE ALL ON FUNCTION public.media_is_referenced(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.media_is_referenced(text) TO uloggd_backend;

-- ---------------------------------------------------------------------------
-- 5. The thumbnail backfill takes images only.
-- ---------------------------------------------------------------------------

-- As 0133, for images. A clip's thumbnail is made at upload from its
-- poster, and the row rules require it, so a clip never lacks one; the
-- condition says so here too, so that the backfill never hands a clip to a
-- job that decodes pictures.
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
       and s.media_kind = 'image'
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
     and s.media_kind = 'image'
     and s.thumbnail_url is null
     and s.image_url = source_image;
  return found;
end;
$$;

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
   where s.thumbnail_url is null and s.deleted_at is null and s.media_kind = 'image'
$$;

REVOKE ALL ON FUNCTION
  private.claim_screenshot_thumbnails(integer, integer),
  private.complete_screenshot_thumbnail(uuid, uuid, text, text, integer, integer),
  private.screenshot_thumbnail_backlog()
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  private.claim_screenshot_thumbnails(integer, integer),
  private.complete_screenshot_thumbnail(uuid, uuid, text, text, integer, integer),
  private.screenshot_thumbnail_backlog()
  TO uloggd_backend;

-- ---------------------------------------------------------------------------
-- 6. What a moderator sees of a reported screenshot.
-- ---------------------------------------------------------------------------

-- As 0134 left it, with the screenshot's kind, its video key and duration,
-- so the console can play a clip; for a shot those are 'image' and nulls.
-- The queue, the case and the report reads all build their target here.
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
          'title', null, 'excerpt', c.body, 'contains_spoilers', c.contains_spoilers,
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
          'title', null, 'excerpt', c.body, 'contains_spoilers', c.contains_spoilers,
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
