# Share images

The pictures a link previewer shows for a uloggd address (Open Graph and
Twitter cards): one per kind of page, drawn on the server, sent as JPEG and
kept in Redis. Rebuilt on 2026-10-25 from a per-worker PNG pipeline, and
redrawn the same day on the "editorial" design (below), which gave a card to
every public page that had none. On 2026-10-26 every card lost the line in
small accent capitals over its title (below), every card's address
gained the design's version ("Changing the design"), and the figures'
captions and quiet facts left their tracked capitals for the words' own
case (`v5`, below). On 2026-10-30 the list card learned the two board
shapes of migration 0142, a tier list laid out as a pyramid and a bingo
card (`v6`, "Every card").

## The path of a request

Every `opengraph-image.tsx` under `src/app/[lang]` (30 routes, listed under
"Every card" below) answers with one call:

```ts
return shareImage({ kind, lang, subject }, () => draw(), plainCard(lang));
```

There are no `twitter-image` routes: Next fills `twitter:image` from
`og:image` when a page names none (`postProcessMetadata` in Next's
`resolve-metadata.js`), so a page's card is one address and one Redis entry.
Every route declares its picture through `generateImageMetadata`
(`cardImageMetadata` in `og-route.ts`): its size, `image/jpeg`, and an `alt`
in the page's language naming the subject when the address does (a
username, a game's or a company's slug). It reads nothing, since Next calls
it again on every request for the card, before the Redis lookup; a card
addressed by an id (a review, a list) names its kind. The picture's id is
the design's (`card-v6`, from `CARD_DESIGN` in `card-design.ts`), and Next
puts it in the address: `/pt-BR/opengraph-image/card-v6` for the site's
card, `.../opengraph-image-<hash>/card-v6` beside a page under a route group
(the hash is Next's, from the group's path), and
`/pt-BR/developers/docs/card/<page>/opengraph-image/card-v6` for a
documentation page. An address with another id is a 404 from Next.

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
card; if even the plain card cannot be drawn, a 307 to `/logo.jpg`. Next's
own errors are the exception, and go to Next (below).

## Never prerendered

Every card route exports `dynamic = "force-dynamic"` and no other cache
option of Next's (`revalidate`, `fetchCache`), which `og-caching.test.mts`
holds. Without it, `generateImageMetadata` makes Next generate each card's
route (`.../opengraph-image-<hash>/[__metadata_id__]`) with a
`generateStaticParams` of its own (`getDynamicImageRouteCode` in Next's
`next-metadata-route-loader.js`; the Turbopack build emits the same), so the
build lists the route as prerendered on demand and a card's first request
is a static render. A static render may not read the request, and a card
reads it twice: the API's address in its reads (`serverApiOrigins`) and
`If-None-Match` for the 304. Next answered with a `DynamicServerError`,
which the card's catch took for a failed draw: the first build of the
editorial design (below) answered the plain card for every kind, kept by
Next as the route's answer. It never reached production.

`force-dynamic` reaches the generated route (the loader re-exports a route's
own exports into it), becomes `revalidate: 0` when the build collects the
route (`isPageStatic`), which leaves the route out of
`prerender-manifest.json`, so no request for a card is a static render. No
`revalidate` and no `fetchCache`: the card is kept in Redis, never by Next.
The site's card and the documentation's had no `generateImageMetadata`
until 2026-10-26 (they have it now, for the design's id) and carried
`force-dynamic` already, so the rule is one. The unit test sees only the
export line. A build shows the effect: its
`.next/prerender-manifest.json` names no `opengraph-image` route, in
`routes` or in `dynamicRoutes`. Served, `share-cards.spec.ts` asks the
about card (which has `generateImageMetadata` and reads nothing) for an
answer without Next's `x-nextjs-cache` header and for a 304 to its own
ETag, neither of which a card kept by Next gives.

Next's errors are never a failed draw. Every catch on the card's path
(`share-image-core.ts`, the picture loader in `og-image-source.ts`, any a
route adds) hands what it caught to Next's `unstable_rethrow` first, which
throws again a `DynamicServerError`, a `notFound`, a redirect or a
postponement, or one of them given as an error's `cause`. The picture
loader reaches it through the card's scope (`rethrowNextError` in
`og-scope.ts`), since `next/navigation` does not load in its tests. Not on
that rule: a draw finished past its deadline, which has nobody left to
tell; `og-data.ts`, which keeps a 404 and throws the rest; and
`share-image-cache.ts`, which catches only the store's failures.
`og-caching.test.mts` scans for a catch that answers first, and
`share-image-core.test.mts` throws Next's real `DynamicServerError` through
the path. The scan reads the routes and `src/server/seo` only, and only
`catch`: not the providers they call (the catches in
`src/integrations/igdb/igdb.ts`), a rejection handler given to `.then` or
`Promise.allSettled`. None of those can meet Next's errors today, since no
card is a static render and nothing on the path calls `notFound`,
`redirect`, `forbidden` or `unauthorized`.

## In Redis

| Key                             | Holds                                                                |
| ------------------------------- | -------------------------------------------------------------------- |
| `{uloggd:og:v6}:card:<member>`  | One flags byte (fallback or not), then the JPEG; its own `PX` expiry |
| `{uloggd:og:v6}:index`          | Sorted set of the members by expiry                                  |
| `{uloggd:og:v6}:sizes`          | Hash of each member's charge, and `__bytes`, the namespace's total   |
| `{uloggd:og:v6}:lease:<member>` | The lease: a random token, 10 s                                      |

`v6` is the design version, `CARD_DESIGN` (below): a change in how the
cards look bumps it, so a card drawn by the old design is never served after
the deploy. The editorial redesign bumped it from `v2` to `v3`, taking the
kind's line off every card from `v3` to `v4`, setting the captions in
their own case instead of tracked capitals from `v4` to `v5`, and the
pyramid's and the bingo card's layouts from `v5` to `v6`; the old keys
expire on their own within a day and are counted by nobody.

### Changing the design

Bump `CARD_DESIGN` in `src/server/seo/card-design.ts` (`v6` to `v7`) in the
same change as anything that alters how a card looks: a colour, a size, a
line added or taken away, a new kind's layout. Nothing else names the
version; the one constant changes two things at once.

- **The Redis namespace** (`{uloggd:og:<design>}`, the store's default), so
  no card of the old design is served after the deploy.
- **Every card's address** (the id `card-<design>` from `cardImageMetadata`,
  `siteCardPath` in `seo.ts`, `docsCardPath` in `site-pages.ts`), so every
  page names a picture no chat has seen. A chat app keeps a preview by the
  picture's address, apparently for good, and asking it to look again is
  per app and per link. Before 2026-10-26 the site's card had no id: its
  address stayed `/pt-BR/opengraph-image` through the editorial redesign,
  and uloggd.com went on unfurling the old card in every chat where it had
  been shared, while `/en`, never shared, showed the new one. The other
  cards had moved to `.../card` with that redesign, by chance, and would
  have kept that address through the next one.

The proxy lets any `card-<id>` through under `/developers` (its card
pattern), so a bump needs nothing there. It requires the id: without it,
the documentation's bare address would fall to the docs catch-all, whose
`notFound()` comes after the layout has streamed a 200. `og-cards.test.mts`
holds every route to `cardImageMetadata`, the four places to the constant
and the proxy to both; `share-cards.spec.ts` checks the address each page
names ends in the design's id, and that the site's and the
documentation's bare addresses answer 404. An old address answers 404, and
the next unfurl reads the page again.

The subject is the address's slug or public id as written, a username
lower-cased (lookups ignore case, so `/u/Ana` and `/u/ana` are one card),
`<username>:<year>` for a year card, the page's name for a site page
(`about`, `legal:terms`, `docs:arcade~sdk`); anything outside
`[A-Za-z0-9._~:-]` or longer than 64 characters is named by the first 32 hex
digits of its SHA-256.

How long each kind is kept (`SHARE_IMAGE_HOURS`). The time is the whole
invalidation, since the card is looked up before anything about its content
is known, and nothing deletes a card when its subject changes. That covers
more than edits: a review made private or marked as a spoiler, a shot or a
list deleted, a profile or a clip taken down by moderation keeps its card
until it expires. So every card of something a person owns is kept one
hour, no longer than before this cache (an hour of card data, then an hour
of PNG, per worker); only what nobody owns is kept longer.

| Kind                                                                 | Hours |
| -------------------------------------------------------------------- | ----- |
| `site` (the home's card) and `page` (site pages, policies, the docs) | 24    |
| `game` and `company` (catalogue entries; a game's rating)            | 12    |
| every other kind (each is something a person owns; an Arcade game)   | 1     |
| any fallback                                                         | 60 s  |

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

At the sizes measured on the editorial design (2026-10-25, the contact
sheet's fixtures), a card without art (a site page, the plain card, a
private profile) is 17 to 25 KB, and a card with covers or shots 52 to 136
KB, most of them 60 to 110 KB. The budget holds about 250 to 550 cards with
art, against 500 to 1,500 for the first design's 20 to 70 KB, across 31
routes in three locales kept mostly an hour: a busy hour now drops cards
sooner, and a dropped card is drawn again on its next request. Raising the
budget or lowering the JPEG quality (85, `og-render.ts`) is the owner's
call, given how little room the instance has above the catalogue.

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

## The design ("editorial", 2026-10-25)

Every card is one spread, drawn from `src/server/seo/og-card.tsx` and
nothing else (no route draws a frame of its own; a unit test holds it):

- **Colour.** Dark only, since a preview is one picture whatever the theme of
  the chat it lands in. Only the dark theme's tokens, named in `OG_COLOR`
  (`tokens.css`): the canvas `#0f0e11`, the panel `#17151b` the art stands
  on, raised `#1c1a20`, screen white, dim and muted for text, blurple for a
  person without a picture, gold for an earned star, the white logo plate.
  No glow, no gradient.
- **Frame** (`Spread`). The wordmark at the top left; at the foot of the text
  column the title in Inter 800 at -0.04em, then its secondary lines and the
  kind's facts; then a hairline and the foot (figures, or the author). The
  art stands on the right, edge to edge. Without any picture the art column
  is left out and the text widens.
- **No card names its kind.** Each title used to stand under the kind and a
  detail in small tracked accent capitals ("Jogo · 2025", "Premiação ·
  2026", "Empresa", and "Diário e comunidade de jogos" under the home's
  lockup), which a friend of the owner read as filler (2026-10-26). The art,
  the title and the facts say what a card is. A fact such a line carried
  moved to the line its card already has: a game's year leads its credits
  ("2025 · Nintendo EPD · Nintendo Switch"), a session's day joins its time
  played, an edition's year leads its facts (unless its name says it), a list's and a board's
  count is a facts line under its words, and a documentation page's tab
  leads its description. The awards board's categories are plain dim text.
- **No capitals.** The figures' captions, the game's community line, a
  private profile's "Perfil privado" and the wallet's mineral names
  (`Label`) were the last small tracked capitals after the kind's line went;
  since `v5` they are written as the site writes them ("Jogos", "Nota da
  comunidade · 1 avaliação"), in the muted grey, Inter 600 at 22 points
  with no tracking: a lower-case letter there is about as tall as the old
  16 point capital, so a caption reads as well at chat size in about the
  same width. `og-cards-render.test.mts` reads every drawn card's styles for a
  text transform or a positive letter spacing, and the captions for their
  words.
- **Text is held by its box.** Every title and body is clamped to its lines
  with an ellipsis (`lineClamp`), so a 60 character name, a 120 character
  title or a 300 character bio cannot push the figures off the card. Each
  kind's sizes are set so its longest case fits under the wordmark.
- **People** are one component: the round avatar, the name, then the verified
  mark wherever the person is verified, on every card (the profile's
  included, the owner's choice). No avatar: the site's letter for the person
  (`avatarInitial`) on a blurple disc.
- **Pictures.** A game's cover whole at 3:4 (`t_cover_big_2x` for the large
  one), never squared; a missing cover is the game's name set on a raised
  panel. Shots, clips and an Arcade game's cover edge to edge (760 px of
  the card's height, cut from the centre, the full capture rather than the
  640 px thumbnail), with the site's play mark on a clip. A company's logo
  contained on the white plate. A game's hero or a profile's banner is the
  backdrop under a veil.
- **Figures** leave out what is zero: no "0 sessions" tile. A private profile
  keeps its card with the figures left out, and "Perfil privado" in the
  foot; its workspace and numbers cards leave out their covers and shots
  too. The person is drawn as the page shows them to anyone, avatar and
  banner included. A suspended account draws the plain card, as its page
  shows nothing of it (`readCardProfile`, held by
  `tests/unit/server/seo/og-card-profile.test.mts`): `/profiles/:u` answers
  a suspended account's row and every person card used to draw it.
- **Ratings** are the site's stars (Lucide's, gold where earned, halves
  clipped): a review in its own scale ("4,5/5", "85/100", whole stars for a
  level, a check or a cross for a recommendation), a game the community's
  score out of 100 with how many gave it.
- **Copy** in pt-BR, English and Spanish, from the site's own words; the
  plain card is `plainCard(lang)`, the wordmark and one localized line
  (`siteLine`), the same for every kind. The site pages' titles and
  descriptions are said once, in `site-pages.ts`, for both the page's
  metadata and its card.

### Every card

| Address                                                                                            | Kind                            | Shows                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/` and the fallback                                                                               | `site`                          | The lockup large, what the site is for, a wall of twelve of the home's most logged games (one picture)                                                                 |
| `/about`, `/branding`, `/contact`, `/safety`, `/verification`, `/qirvox`, `/developers`, `/search` | `page`                          | The page's title and description                                                                                                                                       |
| `/legal/[document]`                                                                                | `page`                          | The policy's title and opening words                                                                                                                                   |
| `/developers/docs/[[...slug]]`                                                                     | `page`                          | The page's title, and its description led by its tab ("Arcade · ...")                                                                                                  |
| `/u/[username]`                                                                                    | `profile`                       | Name and mark, handle and pronouns, bio, games, reviews and followers; the avatar on the banner                                                                        |
| `/u/[username]/connections`                                                                        | `connections`                   | The person; followers and following                                                                                                                                    |
| `/u/[username]/stats`                                                                              | `stats`                         | The person; hours, sessions, games; the covers of the most played                                                                                                      |
| `/u/[username]/year/[year]`                                                                        | `year`                          | "2026 em jogos", the person, the year's four totals, its games' covers; "Nada registrado" when empty                                                                   |
| `/library/[username]`, `/reviews/[username]`, `/gallery/[username]`                                | `library`, `reviews`, `gallery` | The person and the count; the library's or the reviewed games' covers, or the latest safe shots                                                                        |
| `/wallet/[username]`                                                                               | `wallet`                        | The person, the minerals held with their art (`public/minerals`) and amounts, the total                                                                                |
| `/lists/[username]`, `/awards/[username]`                                                          | `lists-shelf`, `awards-shelf`   | The person and the count; the lists' first covers, the editions' winners                                                                                               |
| `/game/[slug]`                                                                                     | `game`                          | Cover on the hero, the year, developer and platform on its credits line, the community score                                                                           |
| `/company/[slug]` (and `/publisher`, by redirect)                                                  | `company`                       | Logo on the plate, name, published and developed, its games' covers                                                                                                    |
| `/review/[id]`                                                                                     | `review`                        | The game, the verdict, the review's title and words (a spoiler's words held back), the author and date                                                                 |
| `/entry/[id]`                                                                                      | `entry`                         | The game, the day and the time played on one line, the note (held back on a spoiler or a sensitive session), the author                                                |
| `/journal/[id]`                                                                                    | `journey`                       | The run's title, the game, sessions and hours, the author; the cover on the hero                                                                                       |
| `/lists/[id]`                                                                                      | `list`                          | Name, words, count, the first six covers (numbered by each game's place when ranked; a game without a cover leaves its number out); a tier list its board of four rows |
| `/lists/[id]`, a pyramid                                                                           | `list`                          | Name, words, count; its five rows centred, the k-th with k places in the tier's colour and label, open places quiet                                                    |
| `/lists/[id]`, a bingo card                                                                        | `list`                          | Name, words, count; its 25 cells, empty ones quiet, the FREE centre in blurple with the lockup and "Livre"; nobody's marks                                             |
| `/awards/[id]`                                                                                     | `award`                         | Name, rules, the year with categories and winners, a board of the first four winners                                                                                   |
| `/shot/[id]`, `/clip/[id]`                                                                         | `shot`, `clip`                  | The picture edge to edge (a clip's poster with the play mark), the game's cover, the author; a spoiler shows the cover instead, a sensitive item neither               |
| `/arcade`                                                                                          | `arcade`                        | What the Arcade is, and the first listed games' tiles                                                                                                                  |
| `/arcade/[slug]`                                                                                   | `arcade`                        | Cover edge to edge, icon, name, tagline, who made it                                                                                                                   |

Every page names its own card (`socialMetadata` with `image: null`, or the
documentation's address); a page that names a third party's picture (a raw
cover, hero, logo or upload) fails `seo-contract.test.mts`. The
documentation is one optional catch-all route, under which Next refuses a
metadata image ("Catch-all must be the last part of the URL"), so its cards
answer at `/developers/docs/card/<page>/opengraph-image/card-v6`
(`docsCardPath`). The proxy answers unknown paths under `/developers` with a
404, so it lets these through, and the landing's own card beside it, under
any design's id.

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
- At the size drawn: IGDB covers at the size the card draws them
  (`coverSize`: `t_cover_small` for a tier tile or a board's thumbnail,
  `t_cover_big` for a wall, `t_cover_big_2x` for the large cover), a hero at
  `t_720p`; a shot's full capture for the edge-to-edge picture and its
  thumbnail for a mosaic; the game's cover only when the card shows it.
  Anything converted is resized to the size drawn; a picture nothing shows
  through (a backdrop, a cover, a shot, a logo on its plate) is flattened and
  sent as JPEG (`ground`), since a banner with an alpha channel took 0.7 s
  to encode as PNG.
- Several covers are one picture: a wall, a mosaic or a tier row is cut,
  rounded and bordered with sharp (`pictureGrid`, `coverStrip`), because the
  renderer's time grows with the number of pictures it places (24 covers
  1.4 s, 4 rows 0.8 s).
- A download that times out, meets a busy slot or a 5xx/408/429 marks the
  card (`og-scope.ts`), which is then kept 60 s. A 404 is not a failure,
  nor are bytes sharp cannot decode (an error page served as 200): the card
  without that picture is the real card, kept its hours rather than redrawn
  every minute. In a tier row such a cover is one empty tile; the others
  stay. A bingo card's empty cell is that same tile (each row of five
  cells is one strip, which keeps an empty cell's place), and a pyramid's
  open places are drawn alike in the markup, so a row with no game, and an
  empty board, fetch nothing and hold no image slot.

## Measured

The editorial cards, 2026-10-25, on the workstation (Windows, Node 24,
other work running): each kind drawn from the real card code with real-size
fixture pictures (covers 528x704, a 1800x600 banner, 1920x1080 shots, AVIF
and WebP avatars), `fetch` stubbed, so no download time is in these. Cold is
a fresh process (fonts parsed, the renderer's WebAssembly and sharp loaded);
warm the median of three more renders. Pictures include fetching (stubbed),
converting and composing.

| Card (two full runs)          | Cold           | Warm           | JPEG          |
| ----------------------------- | -------------- | -------------- | ------------- |
| Site page, plain card         | 0.32 to 0.47 s | 0.08 to 0.14 s | 18 to 25 KB   |
| Home (wall of 12 covers)      | 0.59 to 0.93 s | 0.36 to 0.51 s | 118 KB        |
| Profile (AVIF avatar, banner) | 0.62 to 0.67 s | 0.39 to 0.42 s | 65 KB         |
| Library, stats, year (wall)   | 0.58 to 0.74 s | 0.35 to 0.49 s | 86 to 98 KB   |
| Review                        | 0.78 to 0.87 s | 0.55 to 0.62 s | 105 KB        |
| List (six covers, numbered)   | 0.66 to 0.80 s | 0.45 to 0.57 s | 123 to 133 KB |
| Tier list, 24 covers          | 0.82 to 0.94 s | 0.56 to 0.64 s | 100 KB        |
| Awards edition (board)        | 0.90 to 0.94 s | 0.69 to 0.71 s | 58 KB         |
| Shot, clip                    | 0.50 to 0.67 s | 0.30 to 0.39 s | 75 to 79 KB   |
| Game (cover on hero)          | 0.74 to 0.86 s | 0.50 to 0.54 s | 72 KB         |

The two board shapes of 2026-10-30, measured beside the tier card on the
workstation (`fetch` stubbed, each kind alone in a fresh process, two
runs), with its covers at the size a board's tiles actually fetch
(`t_cover_small`, 90x128) and filled with noise, so the JPEG sizes are a
worst case:

| Card (two runs)             | Cold           | Warm           | JPEG  |
| --------------------------- | -------------- | -------------- | ----- |
| Tier list, 24 covers        | 0.73 to 0.76 s | 0.52 s         | 93 KB |
| Pyramid, 15 covers (full)   | 0.70 to 0.73 s | 0.51 to 0.52 s | 55 KB |
| Bingo card, 24 covers, FREE | 0.62 to 0.65 s | 0.42 to 0.45 s | 89 KB |

The slowest cold card is under a third of the 3 s deadline; the real
downloads (in parallel, at most 1.5 s each) come on top. The previous
design, before and after the move to Inter and JPEG (synthetic pictures,
warm medians):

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
- **Rolling deploy:** the replica still on the previous build reads and
  writes `{uloggd:og:v5}`, draws a pyramid as a tier list of its first
  four rows and a bingo card as a collection of its first six covers (the
  kind it does not know), and names the cards at `.../card-v5`; the new one
  reads `{uloggd:og:v6}` only and names them at `.../card-v6`. An address
  from one build reaching the other is a 404, and the next unfurl reads
  the page again; for the window a link can unfurl as either design. (The
  `v4` deploy and the editorial one changed the addresses the same way:
  from `.../card`, and the site's bare `/<lang>/opengraph-image`, to
  `.../card-v4`; and to `.../opengraph-image-<hash>/card` with no
  `twitter-image`.)
- `force-dynamic` changes nothing for the previous build, whose card routes
  had no `generateImageMetadata` and were dynamic already.
- No environment variable, and no migration of the cards' own. The list
  card reads the list through the API, whose answers select 0142's
  `tier_shape` and `cell`, so 0142 is applied before the build that draws
  the `v6` layouts serves: on a database without it those reads fail, and
  every list card is the plain one, kept a minute.

## Not done

- A Cloudflare cache rule for `*/opengraph-image*` and `*/twitter-image*` on
  uloggd.com: the edge does not keep these extensionless paths today
  (`cf-cache-status: DYNAMIC` on squareweb.app), so every unfurl reaches a
  replica, a Redis hit at best. The owner's decision, in the dashboard.
- Deleting a card when its subject changes: an edit, and above all a
  change of visibility, a spoiler mark, a deletion or a moderation action.
  Only the hour today. A purge would delete
  `{uloggd:og:v6}:card:<kind>:{pt-BR,en,es}:<subject>` from wherever those
  changes are made (the database cascades included), which is why the
  kinds a person owns stay at an hour until it exists. A Cloudflare cache
  rule that honours `s-maxage` would keep a card at the edge for a day and
  serve it stale for a week whatever Redis holds, so such a rule needs that
  purge (or a shorter `s-maxage`) first. Link previewers keep their own
  copies regardless.
- Card-sized catalogue reads instead of `getGameBySlug`.
- Emoji are still left out of card text (see above).
