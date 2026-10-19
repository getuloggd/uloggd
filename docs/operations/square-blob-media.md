# User images on Square Cloud Blob

New avatar, banner, screenshot, journal and layout uploads use the S3-compatible Square Cloud endpoint. ImgChest has no upload/delete client or credentials in the application. Existing ImgChest URLs remain readable until the backfill is complete. Identity-provider avatars and external catalogue artwork are unaffected.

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

A clip of the Galeria is a short video (at most 60 seconds, 7 MiB, 60 fps) stored as three files under the owner's `clips/` prefix of the public bucket, each with its own random UUID:

- `clips/<owner UUID>/<UUID>.webm` (VP9, with Opus or silent) or `.mp4` (H.264, with AAC or silent): the video, in `screenshots.video_url`;
- `clips/<owner UUID>/<UUID>.avif`: the poster, in `screenshots.image_url`;
- `clips/<owner UUID>/<UUID>.webp`: the poster's 640 px thumbnail, in `screenshots.thumbnail_url`, required for a clip.

Files never change: a new poster is a new key, and a different video is a new clip. Shots stay under `screenshots/`, and no existing object moves.

Square's prefix rules do not apply to S3 writes, so the layout is held by code and by the database (migration 0136):

- A video extension is accepted only under `clips/`: the video key's own check (`valid_clip_video_key`: the owner's prefix, a UUID, `webm` or `mp4`, the extension the row's container) is the only one that takes one. A clip's poster is an AVIF and its thumbnail a WebP, each `valid_media_reference(..., 'clips')` with its extension pinned by the row's check, never a remote address. A shot's keys stay under `screenshots/`, either picture extension, as before.
- Every account holds at most 300 clips and 1 GiB of video, and publishes at most 10 clips in 24 hours, counted by the database for every writer (`clip_quota_total`, `clip_quota_daily`; [database](../architecture/database.md)). With the poster and thumbnail limits of a screenshot, an account's clips take at most about 1 GiB plus 300 posters and thumbnails.
- Cleanup needs nothing of its own: deleting a clip (by its owner, by erasure or with the account) queues all three keys, the queue accepts a video key, and `media_is_referenced` keeps any file a row still names, so `drainMediaCleanup` and `npm run media:cleanup`, on a build that knows `clips/`, remove them like any other key.
- The thumbnail backfill takes shots only: a clip's thumbnail is made at upload, from its poster.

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

Structured `media.upload.*`, `media.process.complete`, `media.delete.*`, `media.thumbnail.*` and `media.migration.*` events contain dimensions/frame counts/bytes/timing/keys, never credentials or authorization headers.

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
