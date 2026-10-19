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

| File                       | Holds                                                                  |
| -------------------------- | ---------------------------------------------------------------------- |
| `clip-encoder.ts`          | `canEncodeClips()` and `encodeClip(file, options)`, the page's side    |
| `clip-encoder.worker.ts`   | the module Worker: Mediabunny 1.61.2 over WebCodecs                    |
| `clip-plan.ts`             | `planClip`, `chooseClipCodec`, `shrinkVideoBitrate`: pure, unit-tested |
| `clip-rules.ts`            | the limits and `clipRuleBroken`, named with the server probe's codes   |
| `clip-encoder-protocol.ts` | the options, the result and the worker's messages                      |
| `clip-encoder-text.ts`     | states and refusals in pt-BR, English and Spanish, for the upload form |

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

The limits are constants in `clip-rules.ts`, for the route and the probe to
share:

- at most 60 s; the trim opens on the first 30 s, and stops 100 ms short of
  60 s because encoders end on whole frames and packets (a 20 s cut measured
  20.04 s);
- at most 7 MiB (7,340,032 bytes), aiming at about 6.3 MB;
- at most 1920 px on the long side, 30 fps by default and 60 at most;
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
`clip_too_large`. Noise-heavy 720p60 overshot its target by about 2x in the
harness and fit on the second pass.

### What the encoder guarantees

- Rotation is baked into the frames, so the clip has no display matrix.
- HDR sources (10-bit HLG or PQ) are drawn through an sRGB 2D canvas and
  encoded in 8 bits (VP9 profile 0, H.264 High). Mediabunny's resize already
  goes through a canvas; same-size HDR goes through one the worker draws.
- The source's metadata tags (device, GPS) are dropped. The server strips again.
- Before returning, the worker reads its own output back and checks it against
  the same rules the server's probe applies: container and codecs, one video and
  at most one audio track, duration, size, keyframe gaps.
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
result.

| Source                                 | Clip                           | Size    | Time  |
| -------------------------------------- | ------------------------------ | ------- | ----- |
| 20 s 1080p60 H.264 + AAC MP4           | VP9 720p30 + Opus, 20.0 s      | 4.28 MB | 3.5 s |
| 45 s 720p MOV, rotated                 | VP9 540x960 + Opus, 45.0 s     | 4.60 MB | 3.9 s |
| 10 s 4K H.264 + AAC                    | VP9 1080p30 + Opus, 10.0 s     | 4.20 MB | 7.5 s |
| 75 s VP9 + Opus, cut at 75 s           | VP9 540p30 + Opus, 59.9 s      | 6.14 MB | 5.3 s |
| 75 s VP9 + Opus, default trim          | VP9 720p30 + Opus, 30.0 s      | 6.37 MB | 4.7 s |
| 20 s 1080p60, VP9 reported unsupported | H.264 720p30 + copied AAC, MP4 | 4.34 MB | 3.5 s |
| 10 s of 1080p60 at 720p60              | VP9 720p60 + Opus, two passes  | 7.03 MB | 5.5 s |

Phones were not measured; software VP9 on a low-end Android phone is the open
risk.
