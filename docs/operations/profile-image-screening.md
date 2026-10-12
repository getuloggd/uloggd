# Server screening for user images

The server is authoritative for avatars and banners. Signing predictions supplied
by a browser does not prove that a classifier ran: a caller can invent both the
predictions and the image hash. The application analyzes the exact optimized
bytes that it publishes. It does not trust a client safety verdict.

## Crop and publication

The picker opens immediately with an object URL for the original file, including
GIF and animated WebP. It sends the original file and normalized crop geometry;
there is no intermediate lossy canvas export. Avatar crops are square and
banner crops are 8:3, matching desktop/mobile presentation. Sharp applies
orientation before the crop and the same rectangle to every animation frame.
Object URLs are released on cancellation, replacement and unmount.

Static images become AVIF; animations become WebP. Input is limited to 15 MB,
300 frames and 40 million aggregate decoded pixels. Avatars have a 4 MB output
and 15-second animation limit; banners have a 6 MB output and 20-second limit;
Profile Studio layout images, screened the same way, have a 3 MB output and
10-second limit.
The processor preserves frame count, delays, loop and alpha. When the native
WebP encoder combines identical consecutive frames, bounded RIFF assembly
retains their original logical timing rather than rejecting a valid GIF.

XHR reports actual transferred bytes. After upload, NDJSON reports validating,
cropping, optimizing, screening and publishing phases, followed by the result.
Frame progress counts the sampled frames as they are analysed. Cancellation
aborts the request; uncertain network failures tell the user to check the
current image. Storage or profile-update failures preserve the previous image
and compensate newly uploaded objects. JSON remains supported for existing
callers.

## Safety and resource limits

NSFWJS uses packaged MobileNetV2 weights and TensorFlow.js WASM/SIMD. An
animation is screened on a sample of its published frames, not on every frame:
the first, the last and evenly spaced ones between them, at most six
(`ANIMATION_SAMPLE_FRAMES` in `server-image-screening.ts`); a still image is its
one frame. Each sampled frame is decoded on its own and checked with the
existing seven-view policy; a sampled frame that repeats an earlier one pixel
for pixel skips inference. Classifying every frame of a long GIF took minutes,
so a sensitive frame between the samples is left to reports and moderation.
View generation consumes raw pixels directly, avoiding intermediate PNG
encoding and repeated decodes.
A sensitive avatar/banner returns 422; unavailable screening fails closed.

The versioned verdict cache retains at most 512 hashes for 15 minutes and
coalesces identical requests. It holds no image bytes and does not use Redis,
which is reserved for IGDB. At most two WASM threads are requested; actual Node
backend support determines threading. Default heavy image concurrency is one
per worker, with Sharp concurrency two and bounded admission. Recycling waits
for an active image job instead of killing it after a short drain timeout.

Ten CPU attempts per ten minutes guard processing. Separately, five successful
changes per ten minutes are committed atomically with the owned image/history
record. Failed processing does not consume the successful-change quota. The
same immutable key is idempotent. Owned history with the current server policy
proof is reused without downloading or running the model. Legacy history is
downloaded under byte/type limits and screened before reuse.

Migration `0109_profile_image_processing.sql` adds immutable owned proofs and
atomic publication. Historical image-write privilege migrations remain intact.
Direct client writes cannot establish a trusted verdict or change ownership.
Screenshots and journal uploads retain server analysis and their sensitive
content policy. Model false positives/negatives remain possible; reports and
human moderation are still necessary.

## Evidence and deployment

See [infrastructure measurements](../development/infrastructure-media-pass.md)
for fixtures, timing, memory, tests and production status. Local Windows
measurements are not Square Linux capacity measurements. The startup probe
checks verified database TLS, media migration, native auth, Argon2 and real GIF
screening before workers begin during coordinated maintenance.

The model selection log is informational. `tf.enableProdMode()` is enabled;
WASM binaries and model dependencies must exist inside the standalone artifact.
Do not deploy an E2E build or rely on the developer's root packages resolving
missing production dependencies.
