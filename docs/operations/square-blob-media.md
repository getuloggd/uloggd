# User images on Square Cloud Blob

New avatar, banner, screenshot, journal and layout uploads, and clips (the videos of the Galeria, next to its shots), use the S3-compatible Square Cloud endpoint. ImgChest has no upload/delete client or credentials in the application. Existing ImgChest URLs remain readable until the backfill is complete. Identity-provider avatars and external catalogue artwork are unaffected.

## Pipeline

The authenticated route checks ownership, request size and rate limits before expensive work. `src/server/media/user-image.ts` validates actual decoded bytes and any claimed MIME, applies EXIF rotation to still images, resizes without enlargement, converts to sRGB, strips private metadata and produces only static AVIF or animated WebP. `src/server/media/server-image-screening.ts` checks the exact published bytes; avatar, banner and layout content is refused when sensitive (a profile page shows them whole and cannot veil them), while screenshots/journal images retain their existing sensitive-content flags. No originals are stored. A screenshot also gets a thumbnail (next section); no other kind does.

Only one encoding/inference slot runs per worker by default (`IMAGE_PROCESSING_CONCURRENCY=1`, `SHARP_CONCURRENCY=2`, bounded queue). The resized raw pixels are reused across at most four static quality attempts or three animated attempts. Already-small output is encoded once.

| Kind               | Maximum dimensions      | Static target | Static hard limit | Animation hard limit/duration |
| ------------------ | ----------------------- | ------------- | ----------------- | ----------------------------- |
| Avatar             | 512 × 512               | 100 KiB       | 500 KiB           | 4 MiB / 15 seconds            |
| Banner             | 1600 × 600              | 320 KiB       | 1 MiB             | 6 MiB / 20 seconds            |
| Screenshot/journal | 1920 × 1080, fit inside | 650 KiB       | 2 MiB             | Not accepted                  |
| Layout             | 1600 × 1600, fit inside | 300 KiB       | 1 MiB             | 3 MiB / 10 seconds            |

Layout images are the ones a person uploads to place in their Profile Studio layout (`profile_layout_media`, the layout document names them by id, never by URL). Any shape is kept, so the bound is a square fitted inside; the upload route sends the original bytes, as the profile image route does, so an animated GIF survives. An account keeps at most 15 layout images and 10 MiB of them together (`profile-layout-media.ts`; the database counts the same, migration 0123), so an account adds at most 10 MiB of Blob storage (one that held more before 0123 keeps it and cannot add another). The static hard limit is a ceiling for pathological input, not a target: measured on generated inputs, a detailed 4000 × 3000 photo lands near 300 KiB at the first quality step, and opaque uniform noise filling the whole 1600 × 1600 bound still fits at the last step (about 0.9 MiB); only noise in the alpha channel as well (about 2 MiB) is refused. One still image therefore never takes more than a tenth of the account's bytes. An animation has no target and stops at the first WebP step under 3 MiB; one still over 3 MiB at quality 75 is refused.

Every source is limited to 15 MiB, 40 million aggregate decoded pixels and 300 frames. Output targets guide encoding; the separate hard limit is mandatory. Pixel art is never enlarged. Static AVIF uses quality 58 → 54 → 50 → 46, effort 3, 4:4:4 chroma. Animated WebP uses quality 82 → 78 → 75, effort 4, alpha quality 100 and smart chroma sampling. Alpha is retained. Animation comes from real `pages`, `pageHeight`, `delay` and `loop` metadata; the output frame count/timing/loop are checked before upload. Unsupported APNG/AVIF sequences are refused rather than silently frozen. Animated WebP and GIF bypass the browser crop canvas; static crop behavior remains available.

Sharp's [output API](https://sharp.pixelplumbing.com/api-output/) documents that AVIF sequences are unsupported and exposes the WebP timing/loop options. [Input metadata](https://sharp.pixelplumbing.com/api-input/) provides the decoded frame metadata used by validation.

## Capture thumbnails

The gallery grid, the profile's screenshot block and the feed show a capture in a tile a few hundred pixels wide, so each screenshot also stores a thumbnail: a WebP at most 640 wide and 1280 tall, never enlarged, oriented as the picture is shown, quality 72, effort 4, the first frame of an animated legacy file (`src/server/media/screenshot-thumbnail.ts`). The capture's page and the lightbox keep the full picture. Measured on generated 1920 × 1080 inputs, a thumbnail is about a tenth of the full picture's bytes even for noise (about 70 KiB against 550 KiB) and takes about 150 ms. The key is the screenshot's own kind and owner, `screenshots/<owner UUID>/<random UUID>.webp`, stored in `screenshots.thumbnail_url` with `thumbnail_width` and `thumbnail_height` (migration 0133, all three or none; only the pipeline writes them).

- **At upload** (`/api/screenshots` and `POST /api/v1/screenshots`) the thumbnail is made after processing and screening, from the processed picture, or for a published draft from its stored picture read back from the media origin. It waits for the image slot like every other encode. A thumbnail is a convenience, so a failure (slot busy, the stored picture unreachable, storage refusing the file) logs `media.thumbnail.skipped` and the capture is published without one; the grids then show the full picture and the backfill makes the thumbnail later. A failed insert removes the thumbnail it uploaded, as it removes the picture.
- **Cleanup** needs nothing of its own: deleting a capture, or replacing its picture, queues both files through the table's triggers, a thumbnail replaced on its own queues the old one, and `media_is_referenced` keeps any thumbnail a row still names, so `drainMediaCleanup` and `npm run media:cleanup` remove both files like any other key.
- **The backfill** (`npm run media:screenshot-thumbnails`, `scripts/media/backfill-screenshot-thumbnails.ts`, job in `src/server/media/screenshot-thumbnail-backfill.ts`) makes the thumbnails of captures published before this. It leases captures in PostgreSQL (`private.claim_screenshot_thumbnails`, lease state in `private.screenshot_thumbnail_jobs`), newest first, 16 at a time for 5 minutes, and works on one capture at a time: download the picture (an owned key or a legacy ImgChest address, through the bounded downloader), make the thumbnail, upload it, then store it only while the capture still has no thumbnail and the same picture. Otherwise the upload is removed, so no run leaves a file nothing points at and no capture is uploaded twice. Two runs at once never get the same capture.

Run it once, from the workstation, after `npm run db:apply` has applied 0133 and the build that makes thumbnails at upload is on every replica (an older build still publishes captures without one, which the backfill would then miss until it runs again). Run it again after any `npm run media:migrate` that replaced screenshot pictures, since a new picture drops the old thumbnail. It reads `.env.local` (database and Square Blob credentials) and writes production:

```
npm run media:screenshot-thumbnails -- --dry-run
npm run media:screenshot-thumbnails -- --limit 20
npm run media:screenshot-thumbnails
```

`--dry-run` prints what is left (`missing`, `held` by a lease or a recent failure, `givenUp`) and writes nothing. `--limit N` claims at most N captures; `--batch N` (1 to 100) sets the claim size. Each capture logs `media.thumbnail.backfill.item`, and the run ends with `media.thumbnail.backfill.summary` (claimed, stored, skipped, failed, and the backlog left) and exits 1 when any capture failed.

Ctrl+C finishes the capture in hand, gives the rest of the batch back and stops (a second Ctrl+C ends at once; those leases run out in 5 minutes). Running it again resumes. Each claim counts as an attempt, so a stop costs its batch one attempt each. A failed capture (`download_failed`, `upload_failed`, `store_failed`, `invalid_key`) waits 5 minutes and is retried by a later run, up to 5 attempts; a picture that does not decode (`undecodable`) is given up at once. To try the given-up captures again, the owner deletes their job rows (`delete from private.screenshot_thumbnail_jobs where attempts >= 5`) and runs it again.

## Clips

A clip is a short video of the Galeria: VP9 + Opus in WebM, or H.264 + AAC-LC in MP4 (fast start) where the browser cannot make VP9, at most 60 s, 7 MiB (7,340,032 bytes), 1920 pixels on the long side and 60 frames a second, with a keyframe at least every 2.5 s. The browser compresses it; the server never transcodes, it checks, copies and screens.

### Keys and uploads

Three objects in the `public` bucket, each under its own random UUID and never rewritten (a new poster is a new key):

| File      | Key                                        | Type                      | Made by                                                         |
| --------- | ------------------------------------------ | ------------------------- | --------------------------------------------------------------- |
| Video     | `clips/<owner UUID>/<UUID>.webm` or `.mp4` | `video/webm`, `video/mp4` | the remuxed copy of the upload, without any metadata            |
| Poster    | `clips/<owner UUID>/<UUID>.avif`           | `image/avif`              | a keyframe the server decoded, at the screenshot preset         |
| Thumbnail | `clips/<owner UUID>/<UUID>.webp`           | `image/webp`              | the same frame, at most 640 wide (the capture thumbnail preset) |

`MEDIA_KEY` (`src/features/media/media-url.ts`) accepts `clips/` with `avif`, `webp`, `webm` and `mp4`, and a video extension under `clips/` only (a `screenshots/...webm` is not a key); `newMediaKey` refuses to make one. Uploads send the type of their extension (`MEDIA_CONTENT_TYPES` in `src/integrations/square/blob-storage-core.ts`, and a mismatched pair is refused before anything is sent), with the same `Cache-Control: public, max-age=31536000, immutable` and `If-None-Match: *` as pictures. `uploadClip` (`square-blob.ts`) writes the three side by side, all or none: when one fails, the ones stored are deleted and the error thrown. A delete that fails too, there or after any failed upload (a picture's own compensating delete as well, since a timeout may follow an accepted upload), leaves its key in `media_delete_queue`, as `rollbackMedia` does, so `drainMediaCleanup` and `npm run media:cleanup` retry it; only when the queue cannot be written either is the key logged as `media.upload.orphan`. A stored upload sends no delete and waits for no queue. The route rolls the three back with `rollbackMedia` when the row is not written. `drainMediaCleanup` deletes `clips/` keys like any other (`OWN_MEDIA_PREFIX`).

A different video is a new clip. Shots stay under `screenshots/`, and no existing object moves.

Square's prefix rules do not apply to S3 writes, so the layout is held by code and by the database (migration 0136):

- A video extension is accepted only under `clips/`: the video key's own check (`valid_clip_video_key`: the owner's prefix, a UUID, `webm` or `mp4`, the extension the row's container) is the only one that takes one. A clip's poster is an AVIF and its thumbnail a WebP, each `valid_media_reference(..., 'clips')` with its extension pinned by the row's check, never a remote address. A shot's keys stay under `screenshots/`, either picture extension, as before.
- Every account holds at most 300 clips and 1 GiB of video, and publishes at most 10 clips in 24 hours, counted by the database for every writer (`clip_quota_total`, `clip_quota_daily`; [database](../architecture/database.md)). With the poster and thumbnail limits of a screenshot, an account's clips take at most about 1 GiB plus 300 posters and thumbnails.
- Cleanup needs nothing of its own: deleting a clip (by its owner, by erasure or with the account) queues all three keys, the queue accepts a video key, and `media_is_referenced` keeps any file a row still names, so `drainMediaCleanup` and `npm run media:cleanup`, on a build that knows `clips/`, remove them like any other key.
- The thumbnail backfill takes shots only: a clip's thumbnail is made at upload, from its poster.

### Serving

Nothing to set up. `media.uloggd.com/<key>` redirects (302) to `blob.squarecloud.dev/pub/<account>/<key>`, which answers `Accept-Ranges: bytes` and a Range request with 206 Partial Content, with CORS echoing the site's origin (checked on 2026-10-19 with a still; Safari needs ranges to play video at all). Square serves each file with the type its extension names. The service worker handles navigations and build assets only, so video range requests pass it untouched; the CSP has no `media-src`, so `<video>` from the media origin needs no change there.

### The pipeline

`processUserClip(bytes, { posterMs })` (`src/server/media/user-clip.ts`), on the native module `media-native/` (`docs/architecture/project-structure.md`; loaded server-only by `src/integrations/media-native/native.ts`):

1. `probeClip` parses the upload strictly: the container and its brand or DocType, exactly one video track and at most one audio track, nothing else (subtitles, attachments, chapters are refused), the codec and its profile (VP9 profile 0 at 8 bits; H.264 Baseline, Main or High, 8-bit 4:2:0, progressive, neither scalable nor multiview, coded at most 63 pixels larger than shown; Opus mono or stereo; AAC-LC mono or stereo), timestamps in order and agreeing with the declared duration (within 250 ms), no bytes after the last element or box, no fragmented MP4, no laced or encrypted blocks, a first frame that is a keyframe whose bitstream says so. An MP4 edit list is one plain edit, after at most one empty edit of up to 250 ms (a track that starts that long after the other, as Mediabunny writes when audio starts late); the wait counts in the duration and in the gap before the first keyframe. Every count the file declares (MP4 samples and chunks, element sizes, WebM blocks) is held to what its bytes can carry and to what a clip can have (3,636 video frames, 24,440 audio packets) before anything is kept for each: a few bytes of table claiming four billion samples are `clip_corrupt`, not an allocation. A refusal carries one code: `clip_container`, `clip_codec`, `clip_tracks`, `clip_duration`, `clip_size`, `clip_dimensions` (also more than 60 frames a second), `clip_keyframes` or `clip_corrupt`.
2. `sanitizeClip` copies the coded frames and audio packets, untouched, into a new file of the same container: WebM with a SeekHead and cues before the clusters, a cluster at each keyframe, MuxingApp and WritingApp `uloggd`; MP4 with `ftyp`, `moov`, then one `mdat` (fast start), chunks of about half a second of the clip, each track's edit list kept (its empty edit, then one plain edit) in the input's movie timescale, multiplied up to at least 1000 a second, so a wait is copied exactly; the tkhd rotation kept, `pasp` and an `nclx` `colr` kept beside `avcC`. Every tag, title, date, encoder name, `udta`, `meta`, `uuid` box, ICC profile and the phone's place (`loci`, `©xyz`) is dropped. The copy is probed again and must describe the same clip; a copy over 7 MiB (an input a few kilobytes under the limit, once cues are added) is refused as `clip_size`. Only the copy is ever published or decoded.
3. `clipFrames` decodes, off the JavaScript thread, the keyframe shown at or before six moments spread from the first frame to the last, and at the poster's moment (`posterMs`, the first frame when absent): libvpx for VP9 (built to refuse a picture over 1920 on a side before allocating it), openh264 for H.264, a fresh decoder per H.264 keyframe. A decoded picture is read only when it is the track's size and its planes hold it. Frames come back as RGBA, upright and at the display aspect ratio. A keyframe at least every 2.5 s means no full decode is ever needed.
4. The frames go through the server's nsfwjs (`classifyFrames`, the views a picture gets, distinct frames once). A sensitive verdict flags the clip as it flags a shot; a poster from the browser is never trusted or used.
5. sharp makes the poster from the poster frame (fit inside 1920 × 1080, AVIF quality 58 → 54 → 50 → 46 until under 650 KiB, at most 2 MiB, effort 3, 4:2:0 like the video it comes from) and the thumbnail (WebP, 640 × 1280 inside, quality 72, effort 4).

One clip at a time per worker (`acquireClipSlot`, `CLIP_PROCESSING_CONCURRENCY`, default 1, no queue unless the caller asks), beside the image slot; a clip that finds it taken is refused with `ClipProcessingBusyError` (a kind of `ImageProcessingBusyError`, so the route answers 503 `busy`). A clip in progress counts in `uloggdImageProcessingActive`, so the launcher does not recycle the worker under it. `probeClip` and `sanitizeClip` run on the request's thread, so what they cost is bounded by the bytes, never by what the file claims: `media-native/core/tests/hostile.rs` holds crafted files (huge counts, sizes past the end, timestamps billions of seconds apart, 800,000 empty `mdat` boxes, nesting 100,000 deep), run under an allocator that ends the test run on any request over 64 MiB. Measured on the workstation (Windows, release build): a 30 s 1080p clip of about 6 MiB probes in under 1 ms, is remuxed in 2 to 7 ms, and its seven moments decode at 768 pixels in 200 to 250 ms (about 25 ms per 1080p keyframe); the poster at 1920 takes 25 to 30 ms; screening, a second or so, is most of the time. Peak memory is the upload, its copy and the decoded frames: about 35 MiB for a 7 MiB clip.

### Body size

Uploads go through Next, as pictures do. Next buffers each `/api` request's body for the proxy up to `experimental.proxyClientMaxBodySize` and silently cuts the rest; it is 16 MiB (`next.config.ts`), so a 15 MiB picture and its form now arrive whole (with the 10 MiB default, pictures between 10 and 15 MiB were cut and failed as invalid forms). Every upload route refuses a declared body over its limit before `formData()` (`declaresBodyOver`, `src/server/api/upload-size.ts`): 15 MiB plus 256 KiB of form for pictures. The two screenshot routes take a picture or a clip and only know which once the form is read, so they check a picture's limit before the form and a clip's file against 7 MiB after it; `CLIP_UPLOAD_BODY_BYTES` (7 MiB plus 256 KiB) is the clip's own bound, kept no larger than a picture's (the upload routes, below).

### The upload routes

The website's `POST /api/screenshots` and the API's `POST /api/v1/screenshots` take a clip in `video` (with the poster's moment in `posterMs`, `poster_ms` in the API) where a shot sends `image`, never both. After their own form checks they share `publishClip` (`src/features/media/server/clip-publish.ts`), so the order that spends least on a clip that cannot be published is the same for both:

1. the declared body against a picture's limit (15 MiB plus 256 KiB), the larger either route takes, then the file against 7 MiB (`clip_size`) once the form is read. A clip is not refused by its own declared body (7 MiB plus 256 KiB, `CLIP_UPLOAD_BODY_BYTES`) before `formData()`, as the clips plan first asked: the kind is a part of the form, and a kind declared ahead of the body (a query parameter or a header) would bind only the clients that send it. A refused clip therefore costs at most what a refused picture costs, which both routes already accept. `CLIP_UPLOAD_BODY_BYTES` stays as the size of a clip's body, and a unit test holds it under a picture's, so a larger clip limit has to change these routes first;
2. the fields a shot has, a draft refused (drafts hold pictures only), and the 20 shots and clips an hour, counted together;
3. `public.clip_quota()`, before anything is decoded: a full account costs one read;
4. `processUserClip`, in the clip slot;
5. `uploadClip`;
6. the row, `media_kind = 'video'` with every video column (`frame_rate` to two decimals, at most 60; `width` and `height` as shown, the poster in `image_url`). The insert counts the quotas again under the account's lock; a refused or failed insert takes the three files down with `rollbackMedia`.

A clip is `sensitive` when its author marks it or the server's screening flags it. The website's `sensitiveAuto` is the browser's verdict on a picture, and a clip ignores it.

The website answers 201 `{ id, kind }`, `kind` `"shot"` for a picture too, and refuses with `{ error }`: 413 `transport_too_large` for a declared body over a picture's limit, whatever it carries (a picture got 400 `invalid_input` before clips); 400 with the probe's code, or `clip_poster` when the poster frame stayed over 2 MiB (another moment helps), or `clip_size` for a file over 7 MiB, or `invalid_input`; 429 `rate_limited` (the hour) or `clip_quota_daily` with `retry_after` in seconds and a `Retry-After` header; 409 `clip_quota_total` with `limit` `clips` or `bytes`; 503 `busy`, `screening_unavailable` or `service_unavailable` (the quota could not be read); 502 `upload_failed`; 500 `publish_failed`. The API answers the same refusals in its envelope, with these codes as `reason` (its reference, `src/features/docs/api-reference.ts`, the Gallery resource), with one difference: a busy clip slot is 429 `rate_limited` with reason `busy` and `retry_after` 5, not 503, because the API has no 503 code for a route to raise and a full worker is a wait like its other limits (the layout media's busy is answered the same way).

Every read of a screenshot (the API's owner list and detail, a profile's Gallery, a journey's moments, the year and the site index) answers `kind` and, on a clip only, its video: `video_url` absolute, `frame_rate` as a number. A shot carries none of the video fields, so its answer is the one it had before clips, plus `kind`. The feed says `mediaKind`, `videoUrl` and `durationMs`, and a session's SHOT events `screenshot_kind`, `video_url` and `duration_ms`. A notification about a clip points at `clip/<id>`, about a shot at `shot/<id>`, in the inbox and in a push; each page sends an id of the other kind on, so a link naming the wrong one still opens.

### Health

`/api/health/replica` reports `checks.clips`: whether the module loaded and its self test decoded two clips built into it, with both decoders. `false` makes the replica `degraded` (everything but clip uploads works), and `deploy:local` stops at the first replica on it.

### Builds before clips: the roll and a rollback

A build before clips does not know the `clips/` prefix: neither its `MEDIA_KEY` (`src/features/media/media-url.ts`) nor its `OWN_MEDIA_PREFIX` (`src/integrations/square/blob-storage-core.ts`) names it. Wherever such a build serves (the replica not yet replaced while the clips release rolls, or every replica after a rollback past it):

- It cannot resolve a clip's poster or thumbnail to a URL, so it renders the bare key as a relative address: a broken picture where the clip should be, and the bare key in its `/api/v1` answers.
- Its cleanup drain (`drainMediaCleanup`, after any mutation it serves, and `npm run media:cleanup` from a checkout before clips) takes the oldest queued keys whoever queued them, asks `media_is_referenced`, hands an unnamed `clips/` key to `removeImage`, which returns without deleting a prefix it does not own, and then deletes the queue row as if the file were gone. The video, poster and thumbnail of a clip deleted while such a build drains stay in Blob, named by no row. Nothing waits in the queue for the new build: the rows are gone.

The window is the roll that ships clips (minutes, and clips exist only once a replica on the new build has published one) plus any rollback past that build, during which every clip deleted (by its owner, by erasure or with an account) can leave its three files behind. Nothing that should be kept is lost; the cost is unnamed objects, at most 7 MiB of video plus a poster and a thumbnail per clip.

The recovery, once every replica is back on a build that knows `clips/`, is a sweep: list the bucket under `clips/` and remove each object older than an hour that `public.media_is_referenced` does not name, through the same `removeImage` the queue uses. The age guard leaves alone the files of an upload in flight, which are stored before their row commits. No script for it exists yet; write it under `scripts/media` when a rollback past clips has happened, and run it from the workstation like the other `media:*` scripts (it writes production).

## Storage and references

The server-only `src/integrations/square/square-blob.ts` owns the S3 client (`forcePathStyle: true`, two attempts, bounded request timeout). Only server credentials are passed to it. Keys are `avatars|banners|screenshots|journal|layout|clips/<owner UUID>/<random UUID>.avif|webp`, and under `clips/` also `.webm|mp4` (above); `PutObject` uses `If-None-Match: *` and `Cache-Control: public, max-age=31536000, immutable`. The database stores only the key. `src/features/media/media-url.ts` resolves it to the configured public origin at rendering/API boundaries, and validates ownership and traversal restrictions for deletions.

The existing global Next image bypass is retained because this project already uses direct image delivery to avoid optimizer quotas; animated WebP therefore stays animated. The media origin is allowlisted. OG images decode AVIF/WebP to a bounded PNG for Satori.

Profile replacement and its five-slot recent-image history are committed atomically by a backend-only database function. A database failure attempts deletion of the newly uploaded object. Previous optimized images still referenced by the existing history are retained for reuse. Deleting or evicting the last reference queues cleanup after the commit, including cascaded account/content deletes. Failed deletes stay in `media_delete_queue`, so later mutations or `npm run media:cleanup` retry them. Cleanup never deletes legacy ImgChest objects or another owner's key.

Layout media is released, not replaced: deleting a row (`remove_layout_media`, account deletion) queues its key through the same trigger. A row nobody placed for seven days (its id named neither by the draft nor by the published layout) is deleted by `public.release_stale_layout_media()` (backend only), called once a day by the catalogue worker's periodic turn (`scripts/catalog/sync-catalog.mts`, checkpoint `job:layout-media`, under the worker's Redis lease so one replica runs it; `--layout-media` runs it by hand) and at the start of `npm run media:cleanup`, which then drains the queue. `src/server/media/layout-media-release.ts` logs and skips a turn when the function is not installed yet (a replica built ahead of the migration), so the worker keeps its other jobs. Public media URLs are unguessable UUID URLs, not per-viewer authenticated storage; content/profile visibility is enforced when returning the reference.

Structured `media.upload.*`, `media.process.complete`, `media.clip.complete`, `media.delete.*`, `media.thumbnail.*` and `media.migration.*` events contain dimensions/frame counts/bytes/timing/keys, never credentials or authorization headers.

## Configuration

Set these in `.env.local` and in the Square Cloud application environment, then restart/deploy:

```
SQUARE_BLOB_ENDPOINT=https://s3-blob.squarecloud.app
SQUARE_BLOB_REGION=auto
SQUARE_BLOB_BUCKET=public
SQUARE_BLOB_ACCESS_KEY_ID=<server credential>
SQUARE_BLOB_SECRET_ACCESS_KEY=<server credential>
NEXT_PUBLIC_MEDIA_BASE_URL=https://media.uloggd.com
```

Only `NEXT_PUBLIC_MEDIA_BASE_URL` is public. It defaults to the production media origin; another origin must also be configured in the build environment and `next.config.ts`.

## Migration and maintenance

```
npm run media:migrate -- --dry-run
npm run media:migrate -- --dry-run --limit 20 --user username --type avatar
npm run media:migrate -- --limit 20 --user username
npm run media:cleanup
npm run media:screenshot-thumbnails -- --dry-run
npm run media:smoke
npm run media:benchmark -- /absolute/path/to/local.gif
```

Dry-run enumerates references and writes no objects or database changes. Actual migration downloads only trusted legacy locations with a byte/time limit, uses the same optimizer, verifies the uploaded object, records it in a private resumable ledger, then conditionally replaces the original reference. Duplicate profile/history references share the same object. Interrupted groups reuse their verified object. Already-migrated keys are skipped. Individual failures are logged and the next group proceeds; originals remain readable. ImgChest is never deleted by the migration. Removing the read fallback is a separate task after all failed/remaining references have been resolved.

The optional smoke uploads a synthetic still and animation, verifies public delivery and then deletes both. CI uses injected S3 commands and generated image fixtures, requiring no real storage credentials. Database tests roll back every mutation. The benchmark measures compression/encoding locally; it does not upload the supplied image.
