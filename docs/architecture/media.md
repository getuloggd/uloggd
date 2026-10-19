# Media

Pictures and clips are prepared in the browser and processed again on the
server, which never trusts what the browser sends. Browser-safe preparation
lives in `src/features/media`, server processing in `src/server/media`, the S3
provider in `src/integrations/square` (`project-structure.md`). This document
starts with the clip encoder; the server's clip pipeline and the Blob layout are
described by their owners (`docs/operations/square-blob-media.md`).

## The browser clip encoder

A Clip is compressed in the browser before it is uploaded, by
`src/features/media/clip-encoder/`:

| File                       | Holds                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------- |
| `clip-encoder.ts`          | `canEncodeClips()` and `encodeClip(file, options)`, the page's side                     |
| `clip-encoder.worker.ts`   | the module Worker: Mediabunny 1.61.2 over WebCodecs                                     |
| `clip-plan.ts`             | `planClip`, `chooseClipCodec`, `shrinkVideoBitrate`, `clipPosterMs`: pure, unit-tested  |
| `clip-rules.ts`            | the encoder's limits, `clipRuleBroken` and `clipResultBroken`, in the probe's codes     |
| `clip-bitstream.ts`        | the VP9 keyframe header and the H.264 `avcC`, SPS and NAL units, read as the probe does |
| `clip-mp4.ts`              | the MP4 layout the probe takes: brands, no fragments, edit lists, declared duration     |
| `clip-encoder-protocol.ts` | the options, the result and the worker's messages                                       |
| `clip-encoder-text.ts`     | states and refusals in pt-BR, English and Spanish, for the upload form                  |

The page starts one worker per clip with
`new Worker(new URL("./clip-encoder.worker.ts", import.meta.url), { type: "module" })`,
which Turbopack bundles as its own entry. Nothing is decoded on the page's
thread. The worker is about 470 KB minified (120 KB gzipped) and loads only when
a clip is encoded.

### Codecs

- **VP9 and Opus in WebM** first.
- **H.264 High and AAC in MP4** (fast start) when VP9 or Opus cannot be
  encoded: `isConfigSupported` says no, or a VP9 pass fails mid-way, in which
  case the encoder switches once.
- A source track already in the target audio codec, mono or stereo and at most
  128 kbps, is copied rather than encoded again; phone recordings are AAC, so
  the MP4 fallback usually keeps the original sound.
- Safari before 26 has video encoders and no audio encoder. There a clip keeps
  its sound only by copying it, at whatever bitrate; otherwise the form offers
  "remove audio".
- No HEVC and no AV1 out. An HEVC source is read with whatever decoder the
  browser has; where it has none, the refusal says how to record in H.264.
- **Where nothing can encode** (Firefox on Android, Safari before 16.4), the
  original goes up only if it already meets every rule below, untrimmed and with
  its audio.

### Limits and the size table

The server's limits and refusal codes have one copy,
`src/features/media/clip-limits.ts`, which the upload route, the server's
pipeline and the encoder read; `clip-limits.test.mts` holds it equal to the
native module's constants (`media-native/core/src/clip.rs`) and the encoder's
rules to it. `clip-rules.ts` takes those from there and adds only what is the
encoder's own (the sanitize margin, the target size, the trim's defaults and
slack):

- at most 60 s; the trim opens on the first 30 s, and stops 100 ms short of
  60 s because encoders end on whole frames and packets (a 20 s cut measured
  20.02 s);
- at most 7 MiB (7,340,032 bytes), aiming at about 6.3 MB. The browser lets
  nothing out within 16 KiB of the cap (`CLIP_UPLOAD_MAX_BYTES`), because the
  server's sanitize copy adds bytes (WebM cues, an MP4 movie box moved to the
  front; up to 908 bytes in the harness) and must still fit;
- 16 to 1920 px on every side, 30 fps by default and 60 at most. A source
  under 16 px is refused, never upscaled, and one too thin to keep 16 px
  within 1920 (3840x24) is refused as `clip_dimensions`;
- a keyframe every 2 s (the server accepts gaps up to 2.5 s);
- a trim of at least 1 s.

| Trimmed duration | Video                       | Opus / AAC    |
| ---------------- | --------------------------- | ------------- |
| up to 15 s       | 3.2 Mbps, 1080p30 or 720p60 | 96 / 128 kbps |
| up to 30 s       | 1.6 Mbps, 720p30            | 64 / 96 kbps  |
| up to 60 s       | 0.75 Mbps, 540p30           | 48 / 96 kbps  |

The video is variable bitrate. The source is fitted in the tier's box
(1920x1080, 1280x720 or 960x540, either way round) and never upscaled; a
smaller source gets a proportionally smaller bitrate, down to a quarter of the
tier's. 720p60 is offered only up to 15 s and only for a source above 30 fps.
The video bitrate also gives way to copied audio, so the pair stays near 6.3 MB.

If a result is over the cap, it is encoded once more at
`video bitrate x cap / size x 0.95`; still over, the encoder refuses with
`clip_too_large`. Only the video shrinks, so with audio the factor is taken
on the video's share: `video bitrate x (cap x 0.95 - audio bytes) / (size -
audio bytes)`, which matters when heavy audio is copied. When VP9 fails
mid-way after its smaller pass, H.264 starts from that smaller bitrate and
gets a smaller pass of its own, so a clip takes up to four passes. Noise-heavy
720p60 overshot its target by about 2x in the harness and fit on the second
pass.

### What the encoder guarantees

- Rotation is baked into the frames, so the clip has no display matrix.
- HDR sources (10-bit HLG or PQ) are drawn through an sRGB 2D canvas and
  encoded in 8 bits (VP9 profile 0, H.264 High). Mediabunny's resize already
  goes through a canvas; same-size HDR goes through one the worker draws.
- The source's metadata tags (device, GPS) are dropped. The server strips again.
- The clip's timeline starts at zero. The trim is on the video's timeline (its
  first timestamp, never before zero), not the file's: AAC priming puts the
  audio about 21 ms before zero, and a cut from there started the video 21 ms
  late, which Mediabunny writes in an MP4 as an empty edit before the video
  and the server's probe refused. Copied audio is cut on its first whole
  packet at or after the start, and the cut moves there (by a packet at most),
  so the audio starts at zero too and no MP4 track opens with an empty edit.
- Before returning, the worker reads its own output back and checks it against
  the rules the server's probe applies (`clipResultBroken`): container, MP4
  layout and codecs, VP9 profile 0 keyframes, H.264 Baseline, Main or High in
  8-bit 4:2:0, progressive, with one parameter set and IDR keyframes, AAC-LC,
  one video and at most one audio track, 16 to 1920 px coded and shown, a
  first packet that is a keyframe, the declared duration within 250 ms of the
  timestamps, keyframe gaps measured from zero, and the size. On top of the
  server's rules, its own clips must start at zero: the video within half a
  frame and no empty edit, so they never lean on the server's tolerance for
  one (up to 250 ms).
- Where nothing can encode, the original is read the same way before it is
  kept: it goes up only if `clipRuleBroken` passes, which allows what the
  server allows, a leading empty edit of up to 250 ms included. Fragmented
  MP4, QuickTime, HE-AAC, 10-bit or interlaced H.264 and VP9 profile 2 are
  refused in the browser, before 7 MiB is sent.
- Progress (0 to 1 per pass, with its state) is throttled to about one message
  a percent. An `AbortSignal` rejects at once; the worker cancels the conversion
  and is terminated within a second.
- Back-pressure and frame lifetimes are Mediabunny's: it waits while the
  encoder holds four frames or the decoder's queue is full, and closes every
  `VideoFrame` it makes.
- `posterMs` is given on the source's timeline (default: the middle of the
  trim) and returned on the clip's, for the server to take its poster there.

Nothing is stored: the only state is the page's remembered `canEncodeClips()`
answer, in memory.

### Why not ffmpeg.wasm, and no cross-origin isolation

`@ffmpeg/core` is a 32 MB GPL build that converts at about 0.04x real time on
one thread. Its threads need `SharedArrayBuffer`, which needs COOP and COEP on
the page. COEP would blank the YouTube, Spawnd, Turnstile and Arcade frames and
every cross-origin image without CORP (IGDB, `media.uloggd.com`), and a header
set on one upload page does not survive App Router's soft navigation. WebCodecs
needs no isolation and uses the platform's encoders, so the site's CSP and
headers stay as they are.

### Measured

Chrome for Testing 149, headless, on the owner's workstation, encoding fixtures
made with ffmpeg (test pattern with added grain, which is hard to compress), in
an esbuild harness without Next. Times are from opening the file to the checked
result. Every clip the harness produced, the MP4 fallbacks, the copied-audio
cuts and the passes after a shrink included, passed the server's `probeClip`
and `sanitizeClip` (`uloggd-media`, 2026-10-19).

| Source                                 | Clip                           | Size    | Time  |
| -------------------------------------- | ------------------------------ | ------- | ----- |
| 20 s 1080p60 H.264 + AAC MP4           | VP9 720p30 + Opus, 20.0 s      | 4.24 MB | 3.5 s |
| 45 s 720p MOV, rotated                 | VP9 540x960 + Opus, 45.0 s     | 4.60 MB | 4.0 s |
| 10 s 4K H.264 + AAC                    | VP9 1080p30 + Opus, 10.0 s     | 4.20 MB | 7.7 s |
| 75 s VP9 + Opus, cut at 75 s           | VP9 540p30 + Opus, 59.9 s      | 6.14 MB | 5.2 s |
| 75 s VP9 + Opus, default trim          | VP9 720p30 + Opus, 30.0 s      | 6.37 MB | 4.5 s |
| 20 s 1080p60, VP9 reported unsupported | H.264 720p30 + copied AAC, MP4 | 4.32 MB | 3.5 s |
| 10 s 4K, VP9 reported unsupported      | H.264 1080p30 + AAC, MP4       | 4.27 MB | 7.6 s |
| 10 s of 1080p60 at 720p60              | VP9 720p60 + Opus, two passes  | 7.01 MB | 5.6 s |

Phones were not measured; software VP9 on a low-end Android phone is the open
risk.
