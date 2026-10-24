# Media

Pictures and clips are prepared in the browser and processed again on the
server, which never trusts what the browser sends. Browser-safe preparation
lives in `src/features/media`, server processing in `src/server/media`, the S3
provider in `src/integrations/square` (`project-structure.md`). This document
covers the clip encoder and the gallery's upload form that drives it; the
server's clip pipeline and the Blob layout are described by their owners
(`docs/operations/square-blob-media.md`).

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

## The gallery upload form

"Publicar na galeria" (`src/features/screenshots/components/`) is the one way a
member's shots and clips go up from the site. It opens from a game page (the
game's "Publicar na galeria" action, `?screenshot=1`, which the search picker's
`create=screenshot` mode links to), so the game is fixed by where it opens.

| File                          | Holds                                                                                  |
| ----------------------------- | -------------------------------------------------------------------------------------- |
| `screenshot-studio-form.tsx`  | the dialog's body: picking, the batch settings, handing items to the queue, the footer |
| `gallery-upload-item.tsx`     | one item's card: preview, description, marks, its own audience, its state              |
| `gallery-upload-progress.tsx` | the bars and lines the cards and the tray share: one item's, the batch's               |
| `gallery-upload-tray.tsx`     | the tray, the tab's leave guard and the question before an account change              |
| `clip-trim-editor.tsx`        | a clip's preview, timeline, cut, poster and "Remover áudio"                            |
| `clip-frames.ts`              | stills for the filmstrip and the poster, from a hidden `<video>`                       |
| `gallery-upload-model.ts`     | the items' state machine (a reducer), what a file becomes, the route's answers: pure   |
| `clip-trim.ts`                | the trim's arithmetic and the times' format: pure                                      |
| `gallery-upload-text.ts`      | refusals by code and kind, counts, in pt-BR, English and Spanish                       |

The queue that sends them lives beside, in `src/features/screenshots/upload/`:

| File                    | Holds                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------- |
| `upload-queue-model.ts` | the queue's state machine (a reducer over the batches and their items): pure            |
| `upload-progress.ts`    | one bar per item across its phases, the batch's sums, the rate and time-left estimator  |
| `upload-queue.ts`       | the tab's store, its hooks, calling an item back, the account question                  |
| `upload-runner.ts`      | the work: compressing, preparing and sending each item in turn; loaded by the dialog    |
| `upload-text.ts`        | sizes, rates, times, stages and the tray's lines in pt-BR, English and Spanish          |
| `use-upload-clock.ts`   | a 1 s clock that runs only while bytes go, so a stall is noticed                        |
| `gallery-published.ts`  | `GALLERY_PUBLISHED_EVENT` and `useGalleryPublished`, for a page that shows what went up |

How it works:

- **A batch.** Up to 10 files at once (said under the picker), picked, dropped
  anywhere on the form, or pasted (a paste into a text field stays text).
  Pictures (JPG, PNG, WebP, AVIF, up to 15 MB, never animated) become shots;
  any video the browser reads (MP4, MOV, WebM, MKV) becomes a clip. A file that
  is refused, or past the tenth, is named in a line over the list; an item
  once added is only ever removed by its own button.
- **Each item is a card** with its preview, its own description (the
  compact rich text field in the caption dialect, `SHOT_DESCRIPTION_MAX` code
  points; what goes is the editor's checked save, collected for every card
  before anything is queued: `docs/architecture/rich-text.md`, phase 3) and
  its own spoiler and sensitive marks.
  Visibility and comments are set once for the batch ("Para todos os itens");
  a card can open its own pair, which then stays its own until "Igualar aos
  outros". A batch rarely differs item by item, and ten pairs of selects
  would bury the descriptions.
- **Shots** keep the picture path as it was: the browser check
  (`useImageScreening`, several pictures under one dialog through `screenAll`,
  each flag on its own card), `prepareImageUpload` when sent, and a draft for
  a single picture (`/api/drafts/{id}/image`; a reopened draft's picture is an
  item that sends the draft's id).
- **Clips** are cut on a timeline: a handle at each end (opening on the first
  30 s, 1 to 59.9 s, an edge dragged past either limit carrying the other
  along), the selection dragged as a whole, a filmstrip behind it, and the
  poster's own handle under it, shown as a still beside "Usar este quadro".
  Every handle is a slider for the keyboard (arrows by 0.1 s, Shift by 1 s,
  Page keys by 5 s, Home and End) and a 40px target for a thumb. Where
  `canEncodeClips()` says nothing encodes, the cut and "Remover áudio" are off,
  `clipNoEncoderText` says why, and the original goes up only if the encoder
  accepts it as it is.
- **Compression happens when publishing**, one clip at a time, never before:
  any change to the cut would throw an earlier pass away. A compressed clip is
  kept on its item, so a failed send is retried without compressing again;
  moving only the poster afterwards moves the uploaded `posterMs` by the same
  amount (`posterForUpload`). Removing an item or closing the dialog aborts its
  pass through the encoder's `AbortSignal`.
- **Publishing** hands the items to the tab's upload queue (below), which
  sends them one after another to `POST /api/screenshots` (`image` for a
  shot; `video`, named `.webm` or `.mp4`, and `posterMs` for a clip; the game,
  description, visibility, comments scope and marks as the route has always
  read them), each card showing where it is: waiting, compressing, sending,
  the server's processing, published with a link, or failed with the reason
  and a retry. A failure stays on its card and the rest carry on, except
  where the reason stands for them too: after `rate_limited`, `unauthorized`
  or `account_changed` nothing else is sent, after a clip quota no other clip
  is compressed. The probe's and the quotas' codes read in the encoder's
  words (`clipEncodeErrorText`, with the wait and the limit when the route
  gives `retry_after` or `limit`). A batch of one, still open, goes to the
  item's page (`/shot/<id>` or `/clip/<id>`); a larger one stays with its
  links and "Ver na galeria" (`/gallery?kind=shots|clips`).
- **Closing** while an item was never handed over asks first (the composer's
  `DiscardChangesDialog`), and `UnsavedChangesGuard` covers leaving the page.
  What was handed over is not lost by closing: it goes on, in the tray. When
  both are in the dialog the question says so (`galleryQueuedDiscardText`,
  through `onDiscardTextChange`).
- **What the dialog shows is what is sent.** "Remover áudio" always reaches the
  encoder, even while the video's length is unknown (only the cut waits for
  it); where nothing encodes, a source with sound is then refused rather than
  sent with it. A card keeps its own audience on screen as long as it has one,
  even once it is the only card. The batch's visibility and comments are held
  while items are sent, so a batch never mixes what the dialog shows as one.
- **Files wait for the browser check.** While a batch is being taken in or the
  check's dialog is open, a paste or a drop is refused, since a second check
  would replace the first one's verdict.
- **A draft follows its picture.** Removing the reopened draft's picture
  passes the draft to the next shot listed (or the next one added), which goes
  up with the draft's id, so publishing clears it.
- `clip-frames.ts` ends every wait on its hidden video when the item is
  removed, so one removed clip never holds the other clips' filmstrips.
- The answer's `kind` is optional (a replica on the build before clips answers
  `{ id }` alone), read as the kind sent.

### The upload queue

Uploads outlive the dialog (the owner's decision of 2026-10-20: "Sim, com
bandeja"). The queue is one store per tab, in `upload-queue.ts`, a module
outside any component, so nothing that unmounts takes it along: the dialog
closing, a client-side navigation, a move between the site's shell, Profile
Studio and the developer pages. It belongs to the screenshots domain, beside
the dialog's own model, rather than to a domain of its own: it publishes to
the gallery's route with the gallery's words and refusals, and a second
folder would only import back and forth.

- **Batches.** Each dialog is a batch in the queue, from the moment it
  opens: its items and their edits are the queue's state, so the dialog and
  the tray read one thing. While the dialog is open the batch is attached
  and its cards are its view. Closing detaches it: what was only being
  written goes (its files' blob addresses revoked), what was handed over
  stays for the tray, and a batch the dialog already showed finished leaves
  nothing behind. A batch the tray has finished with makes room when the
  next one arrives.
- **One at a time, in order.** Items go across batches in the order they
  were queued (`pending`), one on its way (`current`). What each goes out
  with (its audience or the batch's, and a reopened draft) is fixed when it
  is queued (`QueuedSend`), since its dialog may be closed when its turn
  comes. Clips are compressed only on their turn, as before.
- **The work** is `upload-runner.ts`: the pipeline that used to live in the
  dialog, moved rather than copied. The dialog loads it (`publishGalleryItems`)
  and it registers itself with the store, so the locale layout's tray never
  carries the encoder and the upload code into pages that never upload.
  Byte counts come from `postWithProgress`, which now hands over `loaded`
  and `total` with the share. After a run that published anything,
  `requestMineralCheck()`, in case it paid a mineral.
- **Calling an item back.** One waiting, being compressed, or (a shot) still
  being prepared is removed: nothing of it left the browser. One whose
  request has left (the runner reports it, `requested` in the outcome) is
  aborted and stays as cancelled: the server may already have all of it and
  publish it, which its line says, with "Enviar de novo".
- **Published, live.** Each item published fires `GALLERY_PUBLISHED_EVENT`
  on `window` (`gallery-published.ts`), with its id, kind, game and account;
  `useGalleryPublished(listening, onPublished)` is how a page that lists the
  member's items (their own gallery) shows it without a reload.

### Progress

One bar per item, across all its phases, never starting over
(`upload-progress.ts`): a clip fills its first half while this browser
compresses it (the encoder's own progress, a second pass filling only what
the first left, with the peak kept so the bar never goes back) and its second
half while it is sent; a shot is sent across the whole bar. Once every byte is
with the server the bar has no number: it is striped, which never reads as a
finished bar (the stripes are the look, so they say it under reduced motion
too; with motion they also pulse), "Processando no servidor". Every bar's
empty track is `line-strong`, the tray's own border tone, which shows on the
tray and on a card in every theme.
While bytes go, the line reads "Enviando · 2,1 de 6,8 MB · 30%" (bytes and
percent rounded down, so neither reads as done early) and, under it, the rate
and the time left: the rate is a moving average of the intervals between byte
counts (spaced at least 250 ms), the time left is computed from it and eased
toward, so one burst moves it a little, and neither is shown until the send
has gone on 2 s over 4 samples. A stall is different: the browser sends no
count at all while no bytes move, so the screen keeps a 1 s clock while bytes
go (`use-upload-clock.ts`, running only then), and once nothing has been
counted for 3 s the time left gives way to "Aguardando a conexão" in the
item's line, the batch's and the tray's (`transferQuiet`). The count that
ends a stall takes at most 1 s off the time shown (`COUNTED_GAP_MS`), so it
neither drops by half nor climbs back after it. Times are coarse ("faltam
alguns segundos" under 10 s, then by 5 s, then whole minutes). The last
stretch is "Quase lá": 90% of the bytes sent, or 5 s left once past half.

The batch, at the top of the dialog and in the tray: items published of
total, one bar where each item counts the same, and the bytes, as "4,2 de
9,8 MB" once every size is known (a clip's once compressed) and "4,2 MB
enviados" until then, so a total never grows under the reader. Every amount
sent is said one way (`upload-text.ts`): rounded down, in the unit of what it
is part of (megabytes with one decimal from 1 MB, kilobytes under it), so 343
KB of a 1,8 MB picture is "0,3 MB enviados" over its own "0,3 de 1,8 MB", and
the batch never says more than its items. Its time left is the current
item's plus the rest of the bytes at the current rate, said only when nothing
is left to compress. Its bar never moves back: an item being sent counts at
most 98% of its share, the share the server's work counts until it is
published, and that part is drawn striped (`serving`). An item that failed
or was called back counts what it keeps, a clip its compressing half and a
shot nothing, never as done: the bar is not full while one is left, and
"Tentar de novo" or "Enviar de novo", which put it back where it counted
from, move nothing.

### The tray

`GalleryUploadTray`, mounted once by the locale layout (`src/app/[lang]/
layout.tsx`, inside the tooltips' provider), so every route group has it.
It shows the batches whose dialog closed with items handed over:

- **One line**, collapsed: a mark (working, done, failed), how far the batch
  has gone, "Enviando 2 de 3 · 64%" or "Quase lá · 96%" (the share its bar
  shows, rounded down, never 100% while anything goes) or "Processando no
  servidor", the time left once it is known, and the batch's bar.
  Done, it says "3 itens publicados" (or the kind, for one) with "Ver na
  galeria" and a close button; with failures, "2 de 3 publicados" and how
  many failed.
- **Opened**, the batch's count and bytes, that the upload continues while
  browsing the site but stops if the tab closes, and each item with its
  picture or poster, its name, its stage and bar, and what can be done: cancel
  (waiting, compressing, or mid-send, which then says the server may still
  publish it), try again, upload again, open the published item.
- **Where**: a bar along a phone's bottom edge above the home indicator and
  the cookie notice (`--bottom-notice`), a 360px card in the bottom right
  corner from 621px, 24px from both edges as the mineral notice is, so the
  two line up. On the toast layer, under every modal: the phone's menu and the other
  modals drawn by their own stylesheets are on the sheet layer above it
  (`--layer-sheet`, `frontend-styling.md`), so the tray dims under their veil
  with the page. Over an open play session's bar where that bar runs edge
  to edge (900px and under), and out of the way while it is opened; from
  901px, beside it, narrowed to the room the bar leaves on its right (the
  sidebar dragged wide leaves less than 360px around 1100 to 1180px). Over
  Profile Studio's bottom toolbar below lg and over its canvas from lg. The
  site footer keeps room for it as it does for the play bar. It measures how
  much of the bottom edge it covers (`--bottom-upload-tray`, as the cookie
  notice does), and the mineral notice that may end a run, in the same
  corner on the same layer, sits above it (`mineral-notices.tsx`).
- **Motion and access**: it is never in a page as it loads (the queue is empty
  then); it slides in (`starting:`) only when a dialog closes on it, and
  stands still under reduced motion. Every bar is a `progressbar` with its
  value and its words (`aria-valuetext`); a polite live region, always in the
  page, says each item's new stage and the end, never a percentage. Nothing
  takes focus on its own; an action that disappears under the keyboard's
  focus (retried, sent again, cancelled, or handed to the server) passes it
  to that item's next action, or to the tray's line. Tooltips are
  `components/ui/tooltip`.

### Leaving and the account

- **The tab.** The work lives in this tab, so while anything is waiting,
  compressing or being sent, closing or reloading the tab asks first
  (`beforeunload`), unless the page said it is leaving on purpose
  (`leavingWithoutAsking`). The listener exists only while the queue works,
  as `UnsavedChangesGuard`'s does: Firefox keeps a page with one out of its
  back/forward cache, and the tray is on every page.
- **The account.** The session cookie decides whose gallery a request lands
  in. A batch keeps the account its dialog opened under (`viewer`), and the
  runner checks the page still names it before each item and again after a
  clip's compression (a page drawn again for another account names that one
  in every write); the route's own `account_changed` refusal of a write that
  names another account than the session's covers the rest. "Mudar de conta",
  "Sair" and "Sair de todas as contas" ask first while items are still to go
  or failed (`confirmGalleryAccountChange`, the tray's question), and say what
  happens to each: only what is waiting, compressing or being sent counts as
  "indo para a galeria"; what has not started is cancelled; the item being
  sent finishes first; what failed is dropped with the page. The change ends
  in a full load, which would abort an item mid-send (the server gets part
  of its body and publishes nothing, and the queue is gone), so a yes cancels
  what has not started and then, while an item is being sent, keeps the
  question up as "Terminando o envio" with that item's bar until it is
  published or fails. The wait is bounded at 1 minute
  (`ACCOUNT_CHANGE_WAIT_MS`); past it, or on "Mudar agora" / "Sair agora",
  the send is called back on purpose and the change goes (one whose every
  byte had reached the server may still be published, which the words say);
  "Ficar nesta conta" keeps it going and the account as it is. The page then
  loads as the new account without the browser asking again; a change that
  fails (refused, rate limited, no network) clears that
  (`galleryAccountChangeFailed`), so the next one asks and the tab warns
  again. A menu row that keeps itself open for its spinner closes instead
  when the question is coming (`useGalleryAccountChangeAsks`), so the
  question is not under the menu. Another tab moving the browser to another
  account (`ACCOUNT_SWITCHED_EVENT`) fails what was waiting with
  `account_changed` before this tab follows. "Adicionar conta" is a page of
  its own: the switch happens when the new account signs in there, and from
  then on the route refuses this tab's writes for the old account.
