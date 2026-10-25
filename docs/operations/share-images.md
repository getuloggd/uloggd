# Share images

The pictures a link previewer shows for a uloggd address (Open Graph and
Twitter cards): one per kind of page, drawn on the server, sent as JPEG and
kept in Redis. Rebuilt on 2026-10-25 from a per-worker PNG pipeline; the
visual redesign of the cards comes later and only swaps the drawings.

## The path of a request

Every `opengraph-image.tsx` under `src/app/[lang]` (15 routes; each
`twitter-image.tsx` re-exports its twin) answers with one call:

```ts
return shareImage({ kind, lang, subject }, () => draw(), plainCard(lang));
```

`shareImage` (`src/server/seo/share-image.ts`, the logic in
`share-image-core.ts` and `src/server/cache/share-image-cache.ts`):

1. Names the card from the address alone, before anything is read:
   `<kind>:<locale>:<subject>`.
2. Looks for the finished JPEG in Redis. A hit is one `GET` and the answer.
3. On a miss, a render already running in this process for the same card is
   shared. Otherwise the worker takes the card's lease (`SET NX PX`, 10 s).
   Whoever holds it draws; the others look for its card every 100 ms for up
   to 4 s, take the lease over if it lapses without a card, and draw it
   themselves if the wait runs out.
4. Draws within 3 s: the route's reads, its pictures, the drawing, the JPEG.
   Past the deadline the plain card answers and is kept a minute, and the
   real card, when it finishes, replaces it in Redis.
5. Stores the card for its kind's time (below), or for 60 s when it is a
   fallback: the plain card for a subject that could not be read, a card a
   failed render fell back to, or a card drawn without a picture whose fetch
   failed in a way that may pass.
6. Sends it: `Content-Type: image/jpeg`, `Content-Length`, a strong `ETag`
   (answering `If-None-Match` with 304 and no body), and `Cache-Control`
   `public, max-age=0, s-maxage=86400, stale-while-revalidate=604800`, or
   `public, max-age=0, s-maxage=60` for a fallback.

Nothing reaches a crawler as an error: a render that throws is the plain
card; if even the plain card cannot be drawn, a 307 to `/logo.jpg`.

## In Redis

| Key                             | Holds                                                                |
| ------------------------------- | -------------------------------------------------------------------- |
| `{uloggd:og:v2}:card:<member>`  | One flags byte (fallback or not), then the JPEG; its own `PX` expiry |
| `{uloggd:og:v2}:index`          | Sorted set of the members by expiry                                  |
| `{uloggd:og:v2}:sizes`          | Hash of each member's charge, and `__bytes`, the namespace's total   |
| `{uloggd:og:v2}:lease:<member>` | The lease: a random token, 10 s                                      |

`v2` is the design version: the redesign bumps it, and every old card is
retired with it (they expire on their own within a day).

The subject is the address's slug or public id as written, a username
lower-cased (lookups ignore case, so `/u/Ana` and `/u/ana` are one card),
`<username>:<year>` for a year card; anything outside `[A-Za-z0-9._~:-]` or
longer than 64 characters is named by the first 32 hex digits of its SHA-256.

How long each kind is kept (`SHARE_IMAGE_HOURS`). The time is the whole
invalidation, since the card is looked up before anything about its content
is known, and nothing deletes a card when its subject changes. That covers
more than edits: a review made private or marked as a spoiler, a shot or a
list deleted, a profile or a clip taken down by moderation keeps its card
until it expires. So every card of something a person owns is kept one
hour, no longer than before this cache (an hour of card data, then an hour
of PNG, per worker); only what nobody owns is kept longer.

| Kind                                               | Hours |
| -------------------------------------------------- | ----- |
| `site` (the locale's own card)                     | 24    |
| `game` (catalogue entry and rating)                | 12    |
| every other kind (each is something a person owns) | 1     |
| any fallback                                       | 60 s  |

### The budget

The instance is the catalogue's, 512 MB with `noeviction` and no
`CONFIG SET` (`igdb-series-performance.md`): Redis evicts nothing, and a full
instance fails every write, the IGDB gate and the catalogue's leases
included. Measured on 2026-10-25 (read only): `used_memory` 325 MB, the
catalogue at its 416 MiB charge cap and reclaiming at 432 MiB. The share
images get their own **32 MiB**, enforced by one Lua script per write
(`src/integrations/redis/redis-share-image-store.ts`):

- each card is charged its bytes, its key and 512 bytes for Redis's own
  entries; at most 4,096 cards. The 512 is an estimate, not Redis's
  allocation (allocator rounding of a 50 KB value alone can exceed it), so
  the namespace's real use runs somewhat above 32 MiB; the 432 MiB line
  below bounds the instance whatever the estimate misses;
- cards whose expiry passed are forgotten (Redis already freed them), then
  the soonest to expire are dropped until the new card fits: a fallback kept
  a minute goes before a game's card kept twelve hours;
- a card larger than the whole budget is sent and not kept;
- nothing is added once Redis as a whole reports 432 MiB in use (used memory
  or allocator RSS, as the catalogue's script reads it);
- the two bookkeeping keys expire 25 hours after the last write, and a lone
  one is reset.

At the measured sizes (20 to 70 KB a card as JPEG) the budget holds about
500 to 1,500 cards.

`tests/db/redis-share-image-store.test.mts` holds the script to this
against a real Redis: bytes round trip, eviction by expiry, the oversize
(-1) and memory line (-2) refusals, the counter after rewrites and
expiries, the entry cap, the bookkeeping's expiry and reset, the lease
released by its holder only, and two workers drawing a card once. It reads
only `REDIS_TEST_URL` (never `REDIS_URL` or `.env.local`) and is skipped
when that is empty, as `.env.test.local` leaves it; a throwaway Redis on
127.0.0.1 is enough (Redis 8.0.5 in WSL was used). The unit tests hold the
cache to the same contract with a stand-in store.

## What stays in the process

Nothing of a card's: no rendered image, no card data, no source picture.
`unstable_cache` no longer wraps the card reads (`readCardData` in
`og-data.ts`; the sitemap keeps its hour in the Next data cache), pictures
are fetched with `cache: "no-store"`, and the per-worker PNG cache
(`og-render-cache.ts`) is gone. Nothing is written to disk either: a card
is bytes from the renderer to Redis to the response.

What remains, and why:

- **The fonts**, about 1.7 MB of files and what the renderer parses from
  them, read on a process's first render and kept. They are code the
  renderer cannot draw without, like its WebAssembly, not a cache; a
  process that never draws a card never reads them. The owner's rule for
  share images is "everything cached in Redis, nothing in process memory":
  this is the one exception, made knowingly.
- next/og's own modules (yoga and resvg WebAssembly, about 1.5 MB) and
  sharp's libvips, loaded on the first render.
- Renders in flight (at most 64 entries, each removed when it settles) and
  one timestamp that keeps a failing Redis to one warning a minute.

`src/instrumentation.ts` turns libvips' operation cache off at every
process's start (`loadSharp`): next/og loads sharp on its own, so a worker
that drew a card before any upload ran with libvips' default cache.

## Fonts

Inter **4.1** (font version 4.001), the site's typeface, from the project's
release: <https://github.com/rsms/inter/releases/download/v4.1/Inter-4.1.zip>
(SHA-256 `9883fdd4a49d4fb66bd8177ba6625ef9a64aa45899767dde3d36aa425756b11e`),
files `extras/ttf/` and `LICENSE.txt`, committed under
`src/server/seo/fonts/`:

| File                  | Weight                                     | Bytes   |
| --------------------- | ------------------------------------------ | ------- |
| `Inter-Regular.ttf`   | 400                                        | 411,640 |
| `Inter-SemiBold.ttf`  | 600                                        | 419,744 |
| `Inter-Bold.ttf`      | 700                                        | 420,428 |
| `Inter-ExtraBold.ttf` | 800                                        | 421,796 |
| `Inter-OFL.txt`       | the SIL Open Font License 1.1, as released | 4,380   |

Static TTF because the renderer reads neither WOFF2 nor variable fonts. A
weight the cards ask for that is not here resolves the CSS way (650 draws
at 700; 750 and 850 at 800). Before, next/og's one bundled face, Geist
Regular, drew every weight at 400.

They reach the standalone build by `outputFileTracingIncludes` in
`next.config.ts` (`/**/opengraph-image*`, `/**/twitter-image*`), are read
from the working directory (the standalone server's), and both deploy-tree
checks (`scripts/deploy/verify-deploy-tree.sh`, the workflow's verify step)
require all five files.

## Text the fonts lack, and emoji

next/og fetches whatever its fonts lack during the render: emoji from
jsDelivr (Twemoji 14, with no timeout, and a failure failed the card) and a
Google Fonts subset for each distinct run of Japanese, Arabic and the rest,
kept in the process forever. A card now draws only what the bundled faces
cover, enforced on every piece of text before the renderer sees it
(`src/server/seo/og-text.ts`), so the renderer never asks:

- **Emoji are left out.** The site draws Twemoji 17 from jsDelivr in the
  browser; the repository holds that art only as the picker's sprite sheets
  (`public/emoji/twemoji-17-*.webp`, a 2,074 or 4,026 pixel square to decode
  per emoji, and emoji-mart's grid data to find one), and the renderer can
  place an image inside a line of text only through the download it must
  not make. "Café ☕" reads "Café"; an emoji whose text form Inter has (❤,
  ♥) keeps that form. Options for the redesign: vendor the Twemoji SVGs
  names actually use, or a monochrome emoji font.
- **Other scripts are drawn as boxes**, one □ per character, the way a
  browser without the font shows them. Inter covers Latin, Latin Extended,
  Greek, Cyrillic and Vietnamese (2,852 code points). A fallback face for
  CJK would be 5 to 16 MB per weight; the boxes are the decision until the
  site's names show the need.
- Invisible characters the faces lack (joiners, variation selectors, stray
  combining marks) are dropped, not boxed.

## Pictures

Fetched by `renderableImage` and `coverStrip` (`og-image-source.ts`),
embedded as data URIs, never fetched by the renderer:

- 1.5 s per download (was 8 s), at most 1 s waiting for the worker's image
  slot (shared with uploads), and the card's 3 s over everything.
- At the size drawn: game covers as IGDB's `t_cover_big` (264x374, for the
  224 point picture); a shot's or clip's thumbnail (640 px WebP) when it has
  one, not the full capture; the game's cover only when the card shows it;
  the tier list author's avatar at 96 px.
- A tier list's covers are IGDB's `t_cover_small` (90x128), cut, rounded and
  bordered with sharp into one picture per row: the renderer's time grows
  with the number of pictures it places (24 covers 1.4 s, 4 rows 0.8 s).
- A download that times out, meets a busy slot or a 5xx/408/429 marks the
  card (`og-scope.ts`), which is then kept 60 s. A 404 is not a failure,
  nor are bytes sharp cannot decode (an error page served as 200): the card
  without that picture is the real card, kept its hours rather than redrawn
  every minute. In a tier row such a cover is one empty tile; the others
  stay.

## Measured

Local, on the workstation (Windows, Node 24, synthetic pictures, other work
running), warm medians; Linux replicas will differ. Bench scripts are not in
the repository.

| Card                         | Before (Geist, PNG) | After (Inter, JPEG q85)          |
| ---------------------------- | ------------------- | -------------------------------- |
| Locale card                  | 84 ms, 94 KB        | 105 ms, 21 KB                    |
| Profile with avatar          | 128 ms, 207 KB      | 160 to 330 ms, 33 KB             |
| Game with cover              | 99 ms, 256 KB       | 290 ms, 51 KB                    |
| Tier list, 24 covers         | 1.8 s, 143 KB       | 0.97 s + 4 x 63 ms strips, 61 KB |
| Profile with emoji, Japanese | (fetched at render) | 300 to 370 ms, 32 KB, no fetch   |

The JPEG encode (mozjpeg) is about 33 ms of a plain card's time; plain
libjpeg would be 7 ms and 40% larger. These are miss costs, paid once per
card per kind's time for the whole fleet; a hit is one Redis `GET`. In
production the tier list took 2.3 to 2.5 s on every request (its 24 covers
fetched by the renderer, no cache) and other cards 0.6 to 1.2 s on each of
the four cold workers.

## Redis down, rolling deploys

- **Redis unreachable or not configured:** every request draws its card,
  as every cold worker did before, renders in flight in a process are
  shared, and the shared client's 30 s cooldown keeps each attempt fast.
  Nothing falls back to memory.
- **Rolling deploy:** the replica still on the previous build keeps its
  per-worker PNG cache and never reads `{uloggd:og:v2}`; the new one serves
  JPEG from Redis. For the window a link can unfurl as either, and a page
  from the old build announces `og:image:type` `image/png` for a picture
  the new build may send as JPEG (previewers read the bytes).
- No migration, no environment variable.

## Not done

- A Cloudflare cache rule for `*/opengraph-image*` and `*/twitter-image*` on
  uloggd.com: the edge does not keep these extensionless paths today
  (`cf-cache-status: DYNAMIC` on squareweb.app), so every unfurl reaches a
  replica, a Redis hit at best. The owner's decision, in the dashboard.
- Deleting a card when its subject changes: an edit, and above all a
  change of visibility, a spoiler mark, a deletion or a moderation action.
  Only the hour today. A purge would delete
  `{uloggd:og:v2}:card:<kind>:{pt-BR,en,es}:<subject>` from wherever those
  changes are made (the database cascades included), which is why the
  kinds a person owns stay at an hour until it exists. A Cloudflare cache
  rule that honours `s-maxage` would keep a card at the edge for a day and
  serve it stale for a week whatever Redis holds, so such a rule needs that
  purge (or a shorter `s-maxage`) first. Link previewers keep their own
  copies regardless.
- The Twitter twin is a second URL for the same card (one Redis key, two
  edge keys).
- The redesign; card-sized catalogue reads instead of `getGameBySlug`.
