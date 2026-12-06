# Profile Studio

Profile Studio lets a person compose their own profile page: which parts it
has, where they sit, how wide they are and how they look. It is a visual
editor over a small, closed layout model. The owner decides the composition;
uloggd keeps deciding what each part is, which data it shows to whom, and how
it is drawn.

## The model

A layout is a JSON document (`src/features/profile/layout/`), schema 2:

```text
layout      schema: 2, page { width, density }, sections[1..12]
section     kind: "flow", id, gap, tablet (columns|stack), stackOrder, surface, valign,
            background, columns[1..3]
column      id, span (3..12 of 12, spans of a section add up to 12), blocks[0..12]
block       id, type, visibility { mobile, tablet, desktop }, style, config
background  media (an image source, or null while it waits for one), fit
            (cover|contain), position (center|top|bottom), dim (0..80), tone
            (auto|light|dark)
style       surface, padding, align, height, background, radius, border (none|subtle|
            strong), shadow (none|sm|md|lg)
source      { kind: "media", id } | { kind: "screenshot", id } | { kind: "cover", slug }
```

A section is not free positioning. A block has a place in reading order, not
coordinates, which is what lets one document produce a phone, a tablet and a
desktop page without anybody designing three, and what a screen reader
follows. Two profiles can still be very different: a centred single column, a
narrow identity sidebar beside a wide game collection, a three column row of
numbers, all with the same blocks. Every section still says `kind: "flow"`,
the name it had when it was one of two kinds; the other, canvas sections of
freely placed elements, is gone (see below).

Ids are random, lowercase, 6 to 16 characters, and never derived from
position, so moving a block keeps it the same thing (its configuration, its
undo history, its selection).

### Images and backgrounds

Nothing in a layout is a URL. An image is a reference the renderer resolves
through the owner's own reads: a **layout media** the owner uploaded for
their layout (`media`, by public id; the upload pipeline and its quota are
the media feature's, see `database.md`), one of the owner's **shots** from
the Galeria (`screenshot`, by public id, veiled when it is a spoiler or
sensitive, as the galleries veil it) or a game's **cover** from the
catalogue (`cover`, by slug). A reference to somebody else's picture, or to
one that is gone, resolves to nothing. The Studio offers shots alone, never
a clip: its picker asks `kind=shots` and drops any clip itself, since a
replica on the build before the kinds ignores the parameter. A document
written through the API can still name a clip's public id; it resolves to
the clip's poster and links to `/clip/<id>`. The image block takes the same union in `config.source`
(schema 1's `screenshot` field becomes a source of that kind on read), with
an `alt` the owner writes; a screenshot or a cover has a name of its own to
fall back on.

Screenshots and covers are read through block requests like any other data
(`imageSourceRequest`, `shapeImageSource` in `block-data.ts`). Layout media
need no read: the public layout read (`GET /profiles/{username}/layout`)
answers, beside the document, a map from the ids the published document
names to their URLs and sizes, and only those, so an unpublished upload
cannot be found through a profile. The renderer gets that map as
`bundle.layoutMedia`; the editor fills the same field from the owner's own
media list. The public read is `readPublishedLayout` in
`server/api/profile-layout.ts`: the profile and its published document in
one statement, then `readPublishedLayoutMedia`
(`profile_layout_media_for(target => id)`) in the same transaction, kept
only for the ids the document names.

Every section and every block can have a background: an image source,
darkened by `dim` percent. Blocks also gain corners, a border and a shadow. Backgrounds are resolved once for the whole document before the
first pass (`resolveLayoutBackgrounds`), because a frame cannot wait on a
read of its own without holding back what it frames; a background the read
cannot resolve draws nothing.

### What a block's style does

Every option the editor offers does what its label says on every type that
shows it (the owner reported alignment and "no border" doing nothing;
fixed 2026-12-06). The frame (`blockFrameClass` in `layout-grid.tsx`) owns
all of it; `profile-block-style.test.mts` holds the rules.

- **Surface** is the fill and the corners: a panel is `bg-panel` with 12px
  corners, an outline the corners alone. Its line is the **border**'s:
  none draws no line, on a panel too. An outline is nothing but its line, so
  one stored with no border keeps the subtle one (`blockBorder`) and the
  editor offers no "none" beside it. A framed block (social, badges, the
  charts, text) is created with the subtle border written out, and a
  schema 1 panel or outline is upgraded with it, so they look as they
  always did.
- **Radius** none is the surface's own corners (12px with a surface, square
  without), and the editor names it so ("Padrão da superfície", "Surface
  default", "Predeterminadas de la superficie", drawn dashed), not
  "Retos". The other values replace the corners and say the radius in
  `--block-radius`, which the image block's picture follows, since there
  the picture is the block's edge.
- **Alignment** is `text-align` for words, and for whatever is laid out in
  rows a set of variables the views read: `--block-x` places a row's items
  (`ALIGNED_ROW`: the shortcuts, the social icons, the inline numbers, the
  game and gallery grids, the strips; `ALIGNED_COLUMN`: the social list),
  `--block-fill` and `--block-track` turn a grid's auto-fill tracks into
  only as many as it has items, at their least width, so the group moves as
  one (the games grid and shelf, the gallery, the shortcuts grid, the lists
  row), and `--block-ms`/`--block-me` place one box narrower than its
  block (`ALIGNED_BOX`, the activity map). A block title
  takes the rest of its row, so the title moves and "Ver todas" keeps the
  end. Cards keep their own words at the start (`UNALIGNED`): a centred
  block moves its cards rather than centring the text inside each. Start
  sets nothing, so every view keeps its own layout there. Views that fill
  their width (the stream of reviews and activity, the genre chart, the
  number tiles, a picture) only move their title.
- **Alignment is not offered** where it cannot apply (`blockStyleApplies`):
  a divider, a spacer, the comment wall (a form as wide as its block), the
  header, which its variant lays out (`centered`), and the activity map,
  centred since 2026-12-02 while every stored map carries the old default
  `start`, so offering the field would have moved every existing map. The
  frame draws such a type with its own default whatever is stored
  (`drawnBlockStyle`): a header stored as centred no longer half-centres
  its bio, and a map stays centred.
- Padding, minimum height, shadow and the background picture already
  applied to every type; a view's own panels (the number tiles, the
  showcase's body, a review card) stay opaque over a block's picture.

There are no colours to pick for text or behind it (the owner's decision,
after the first release offered them): a block and a background have no
colour of their own, so every word on a profile is the theme's and reads in
the light, dark, gray and onyx themes alike. Documents saved while colours
existed still load, save and publish: `upgradeLayout` (every read, every
save) takes out a background's `color` and a block style's `textColor`, and
a background that had a colour and no image becomes null. That is not a
schema step: taking keys away needs no version to know whether it applies,
so it runs on every document, and an API client that still sends them has
them dropped rather than refused.

### Canvases and the page background, removed

Until October 2026 a layout could also hold canvas sections (fixed-aspect
artboards whose images, texts, shapes and embedded blocks sat at free
coordinates) and a background behind the whole page. The owner removed both
on 2026-10-19, from the editor, the public profile and API v1 alike (a
documented exception to the versioning rule, beside the colours'; see the
developer docs' Versioning page). Sections and blocks keep their
backgrounds, and the `data-tone` tokens they need.

Nothing in the database had to change: canvases and the page background
lived only inside the layout JSON, and the table's checks (0115) look at the
document's outline only. The same step that takes the colours out,
`upgradeLayout` in `layout-validation.ts`, runs `withoutCanvases` first, on
every read and every save, without a schema bump: every section of
`kind: "canvas"` goes whole (its elements and the blocks they embedded with
it) and `page` loses its `background` key. A profile that had a canvas
therefore reads as the flow sections it also had, not as the default layout,
since a canvas could never hold the required header. The stored blocks are
counted after that step (`storedItemCount`), so what was taken on purpose
does not raise `draft_incomplete`; a block this build cannot read still
does. A save that still sends either (an older replica's editor, an API
client) is stored without them. A hero header that sat under a canvas is the
first block once the canvas goes, so the page banner can move to the top of
the page (`layoutOwnsPageBanner`).

The uploads such a canvas or page background used stay "in use", and count
against the owner's quota, for as long as a stored draft or published copy
still names their ids; the owner's next save and publish write documents
without them, and the seven-day release takes them from there. Freeing them
for owners who never come back would take a data migration that rewrites
both documents (and raises `version`, so an open editor would get a 409);
it was not done. The editor's old choice of guides and grid stays orphaned
in `localStorage` under `uloggd:studio-aids`, which is harmless.

A background must not leave the site's own text unreadable: white text on a
pale page in the dark theme, dark text on a darkened picture in the light
one. Its `tone` says whether it is light or dark, and the frame that draws
it takes that theme's tokens for everything inside (`data-tone`, scoped in
`src/styles/tokens.css`; see `frontend-styling.md`), with `text-fg` on the
frame because an inherited colour was resolved against the page's theme.
`auto`, the default, decides from what is drawn (`backgroundTone` in
`layout-grid.tsx`): an image darkened by 50 or more is dark; anything
lighter leaves the visitor's theme alone, since nothing says which way an
undarkened picture leans (`light` and `dark` can still be forced). A
background that draws nothing (one waiting for its picture, an image the
read did not resolve) has no tone, whatever it says. A tone that matches
the visitor's theme changes nothing, and gray and onyx keep their own
darks, except for the text: a dark-toned part sits over a darkened picture
rather than a theme's surface, so in every theme its text, secondary and
quiet colours are lighter ones of its own (`tokens.css`, checked by
`colour-contrast.test.mts`; onyx's own quiet grey had read at 1.75:1
there). What they can promise depends on the picture: over the lightest
one that still counts as dark (white darkened by half) nothing reaches
4.5:1, white itself reads at 3.95:1 and all three hold 3:1; over a picture
darkened by 60% the text and secondary text reach 4.5:1 and the quiet one
4.4:1.

Text is always the theme's text colour (`text-fg`, read where it is drawn,
so it follows the tone too).

### Responsive rules

`resolveSectionGrid` decides, for every column, its span and order on each
device; the renderer only applies the answer:

- **Desktop** (container 1024px and up): the owner's spans.
- **Tablet** (768 to 1023px): columns stay side by side when the section asks
  for it and every column can be at least a third of the width; narrower
  columns borrow from the widest one (a 3/9 sidebar becomes 4/8). Otherwise
  the section stacks.
- **Phone**: every section stacks, in natural order or reversed (a sidebar on
  the right can come first).

Breakpoints are container queries on the layout's root, not the viewport, so
the editor previews a phone by narrowing its canvas and a profile beside an
expanded sidebar lays out by the width it actually has. Each block can also be
hidden per device; the required header cannot.

Blocks follow their own width too. Every block frame is a `@container/block`,
and each phone rule (`max-width: 620px`) that a block view reuses from the
profile stylesheet has a copy right after it as
`@container block (max-width: 30rem)`, with the same selectors so the cascade
is unchanged: a header or a shelf in a narrow sidebar column takes its phone
shape on a wide screen. The blocked-viewer notice has no copy: it is drawn
after the layout, outside every block frame. Styles owned by other features
(the activity stream, list cards, comments, Markdown) still answer to the
window.

The page-level banner (the profile pulled up under the site header with its
banner behind it) belongs to one placement only: a `hero` header with its
banner as the first block of a first section that is one full-width column
with no surface (`layoutOwnsPageBanner`). That is the default layout, which is
why it looks exactly like the profile before Profile Studio. Anywhere else the
banner is drawn inside the block and the page sits in normal flow.

The Twitch live card is drawn by the header block, directly under it, so it
goes wherever the owner puts the header and there is no block of its own to
place.

A viewer on either side of a block sees only the header and the shortcuts
(`blockedLayout`), in the places the owner gave them; columns and sections
left empty are dropped and the remaining columns widen to fill their row.
Whether the header owns the page banner is still decided on the whole
layout, the one the page used for `layoutOwnsPageBanner`, so the page and the
header never disagree about it.

## The registry

`layout-blocks.ts` is the one list of block types. A definition carries the
name and description in three languages, a category, how many a profile may
hold (one makes it a singleton), whether it is required, the zod schema of its
configuration and that configuration's defaults. The renderer and the editor
each keep a `Record<BlockType, ...>` of their implementations, so a type added
to the registry is a compile error until it can be drawn and edited.

| Type          | Max | Data                                                       |
| ------------- | --- | ---------------------------------------------------------- |
| `identity`    | 1   | the profile header and its achievements; required          |
| `shortcuts`   | 1   | the profile's workspaces with their counts                 |
| `social`      | 1   | the profile's own social links                             |
| `stats`       | 4   | counts from the profile summary                            |
| `showcase`    | 1   | the Markdown showcase (`profiles.drawer`)                  |
| `games`       | 6   | library by source (recent, rated, status, liked) or picked |
| `reviews`     | 3   | latest reviews and/or journal entries                      |
| `activity`    | 1   | the activity stream                                        |
| `lists`       | 4   | public lists, by kind, by folder, recent or most liked     |
| `screenshots` | 3   | the Galeria's latest shots and clips, spoilers hidden      |
| `image`       | 8   | a layout media, one of the owner's shots or a cover        |
| `comments`    | 1   | the comment wall                                           |
| `heatmap`     | 1   | activity per day, 30/90/180/365 days (`stats/days`)        |
| `genres`      | 1   | genres of the games played, 3 to 8 (`stats/genres`)        |
| `badges`      | 1   | the badges earned, newest first, 4 to 24 (`badges`)        |
| `text`        | 8   | the owner's Markdown, through the showcase's sanitizer     |
| `heading`     | 12  | plain text                                                 |
| `divider`     | 12  | none                                                       |
| `spacer`      | 12  | none                                                       |

Every block reads real data through the same reads and permissions as the
page it summarises; a block whose data is empty draws nothing for visitors.

### The charts

The activity map (`heatmap`) and the genre chart (`genres`) sit in the
palette's "Gráficos" category (added 2026-12-01; the counts, `stats`, stay
under "Identidade" as the owner decided). Both draw an aggregate the
database computes in one statement, read as the visitor through the tables'
own row-level policies, as `/profiles/{username}/stats` does, so a private
session or a closed library counts nothing for a stranger. The readers are
`readActivityDays` and `readTopGenres` in
`server/api/profile-insights.ts`, behind
`GET /api/v1/profiles/{username}/stats/days?days=` and
`GET /api/v1/profiles/{username}/stats/genres?limit=`.

- **Activity** is what the profile's activity stream shows: play sessions on
  the day they were played (`diary_entries.played_on`; a session still
  running, `open_since`, is not one yet), reviews and shots (not removed by
  moderation) on the day they were posted, counted in `America/Sao_Paulo`.
  A status change is not counted: a library row keeps only when it last
  changed, so it has no day per change. The answer holds only the days with
  something; `heatmapDays` (`block-data.ts`) fills the window with zeros.
  The map is a column per week from Monday, rows labelled by weekday in the
  reader's language, five shades of the accent relative to the busiest day,
  and a "Menos ... Mais" legend; pointing at a day says what it held in the
  line under the map, and the grid is one image for assistive technology,
  named by the window's total. The map and that line share one frame as wide
  as the block up to a 2.5rem week column, centred beyond it
  (`heatmap-classes.ts`), so a wide block grows the squares instead of
  leaving most of itself empty.
- **Genres** are the catalogue's full genre lists (`getGameFactsByIds`, one
  read, not the card's first two) of the library games the profile played:
  not in the backlog or the wishlist, or with sessions, at most 500, most
  played first. A game counts once in each of its genres, most games first
  and minutes between equals. The radar's axes are out of the top genre's
  count, drawn in SVG with the accent (`fill-brand-bright`), with each
  genre's short name around it (the catalogue's abbreviation, "RPG") and the
  whole names and counts in a list beside it; under three genres there is no
  shape and the list stands alone. The catalogue names genres in English, from
  IGDB's small fixed set; `genre-names.ts` writes them in the reader's
  language, and a genre it does not know keeps the catalogue's name.

Neither needed a migration: both read existing tables and the catalogue.

### The header and its achievements

The `identity` block is the one every layout has (`required`, never hidden
on any device): the name, the verified mark, the handle, the follow and block
controls, in three shapes (`hero`, `card`, `centered`). It reads nothing of
its own and draws in the first pass.

Since 2026-12-06 it also carries a fixed achievements strip
(`AchievementsStrip`), so every profile shows its achievements in the same
place without anybody having to keep a removable block: the latest badges as
small art (32px, each opening the badge's dialog, the badge block's
`BadgeGrid` and `BadgeDialog`), the mission streak (the current days with a
flame, the best in small type while it is above them, both in the hint), and
"Ver todas" to `/u/<username>/badges` when there are badges. Five badges
from a header 22rem wide, three in a narrower one (a phone, a sidebar card),
and the row wraps under the name rather than overflowing. In the hero it is
its own row under the name and the handle, the whole width on a phone; in
the card and centred shapes, under the handle, centred in the latter. It has
no setting and changes nothing stored: no schema, no migration.

What it shows follows the badge block's and the streak's own rules
(`shapeAchievements`, `block-data.ts`): the badges are the badge block's
request, `GET /profiles/{username}/badges` as the visitor (`badgesRequest`),
so the profile's visibility and blocks are the API's, and a badge moderation
hid is left out, the owner's included. The streak is `mission_streak` from
the profile read, which is null when `mission_streak_visible` is off (for
the owner too) or the reader may not see it, absent from a replica before
0161, and left out until its best is a day. With no badge and no streak
there is no strip and no empty box. When either side blocked the other the
strip is not asked for at all, as the header's presence is not.

It is not part of the header's data: the public renderer hands it to the
view as a slot (`BlockSlots.achievements`, like the live presence) in a
Suspense boundary of its own, so the header never waits on the badges (for
the owner that read also re-evaluates every badge family). The read goes
through the same cached reader as the badge block, so a page with both asks
once. A read that fails or answers 404 (a replica on an older build) leaves
the streak alone, or no strip; the header draws either way. The Studio's
canvas fills the same slot from its session's answers
(`useCanvasAchievements`), sharing the badge block's answer too, so the
editor and its preview show the strip the page will.

### The badges

The `badges` block (added 2026-12-05, under "Identidade") draws the badges
the profile earned, newest first, as a grid of their art alone: four to a
row in a narrow column, six from a block 448px wide and eight from 672px
(`@md/block`, `@2xl/block`), with "Ver todas" to `/u/<username>/badges`
in its heading row. Each opens the badge's dialog. Its configuration is a
title and how many to show (4 to 24, 8 by default). It reads
`GET /profiles/{username}/badges` as the visitor, as an optional request:
a replica still on the build before badges answers 404 and the block draws
nothing. A badge moderation hid is left out, even for the owner, whose
badges page says so; a profile with no badge draws nothing, and the Studio
draws its placeholder. It carried the mission streak under the grid until
the header's strip took it (2026-12-06): every profile has the header, so
the line only repeated it. The default layout carries it after the recent
games, so every profile that never saved a layout gained it; the classic
template does the same, and the sidebar and spotlight templates put it in
their narrow column under the numbers. What a badge counts and how it is
awarded is `badges.md`.

### Adding a block type

1. Add its config schema to `blockConfigs` and its definition to `BLOCKS`, and
   add it to the `blockSchema` union.
2. Add its view and data request to the renderer's map, and its properties
   form to the editor's map (TypeScript lists what is missing).
3. Add a case to the unit tests if it has rules of its own.

A config change that older documents cannot satisfy bumps `LAYOUT_SCHEMA` and
adds an upgrade step in `readStoredLayout`, so stored layouts keep reading
(schema 2 did: canvases, since removed, backgrounds, the new style fields
and the image source). A save is validated at the current schema, but an older one is
upgraded first with the same steps (`upgradeLayout`, called by
`readLayoutSave`) and stored as the current one: during a rolling deploy the
editor of a replica still on the previous build keeps sending schema 1, and
so may an API client. The database's check only asks for a whole number from
1 to 100, so that replica's own API can still store schema 1 meanwhile, and
every reader upgrades it. The other direction has no such step: a replica
still on the previous build reads a schema 2 document as unreadable, so until
it is replaced it draws the default layout for every profile published in
schema 2 (visitors it serves see the standard profile for those minutes, and
nothing stored changes).
The second release of schema 2 (colours removed, the canvas box floor
lowered, lines' `thickness`) has the same window without a new number: a
replica still on the build before it reads a document the new build saved
with its strict schemas, which still require the colour fields and the old
floor, so it draws the default layout for that profile, and an autosave
the owner's editor sends to it is refused with a 400 until the editor's
next request reaches a new replica. That is accepted for the minute or so
the two builds run side by side rather than writing documents the old
build could read: nothing stored is lost, and the editor keeps the edit and
retries. Removing the canvases and the page background has the same window
once more: a replica still on the build before it requires `page.background`,
so it draws the default layout for a profile the new build saved, and
refuses its autosaves, until it is replaced; the new build reads and saves
every older document, stripping what it no longer has. The new editor reads
the owner's state the API answers it the same way (`readStudioAnswer` in
`use-studio.ts`, on opening and on a reload), because that request can reach
the old replica, whose answer still holds canvas sections: drawn as they
came they would take the editor down, and Discard would put that published
copy back. The read rebuilds objects with their keys in its own order (a
section's `kind` comes before its `id`, which `defaultLayout` writes
first), so the editor compares documents by value whatever that order
(`layoutKey` sorts every object's keys): a profile that never saved opens
as the default, with the templates card in the palette and nothing to
publish.
A value added at the end of an option list (a metric, a shortcut) needs
neither: every stored document still parses, a replica that predates the
value drops only the block that uses it, and the table's checks (0115) look
at the document's outline only, so no migration either. A new value joins
the defaults only on purpose: the shortcut row a new profile gets keeps its
eight items, and the library's shelves (played, playing, backlog, wishlist)
are there to pick.

## Validation and safety

- **Writes** go through `validateLayout`: strict zod objects (unknown keys
  and unknown block types refused; the colours, canvases and page background
  that no longer exist are taken out before, by `upgradeLayout`),
  then document rules (unique ids across sections, columns and blocks; spans
  adding to 12; the block total and per-type maxima; the required header
  present and visible; at most 48,000 bytes). The editor runs it too,
  but only the server's run is trusted. A schema 1 save is upgraded before
  this gate (`upgradeLayout`) and judged as the schema 2 document it becomes.
- **Reads** of stored documents go through `readStoredLayout`, which upgrades
  a schema 1 document (every section becomes `kind: "flow"`, backgrounds and
  the new style fields arrive at "nothing", the image block's `screenshot`
  becomes a `source`), takes out the canvases and the page background,
  drops blocks this build does not understand (a newer replica may have written them during a rolling deploy)
  and returns null when the structure itself is unreadable; the page then
  draws the default layout.
- **Nothing in a layout is markup, script or a URL.** Text is rendered by
  React or by the showcase's Markdown sanitizer; images are references to the owner's own layout media and screenshots,
  which were uploaded, screened and moderated already, or to a catalogue
  cover by slug; games are catalogue slugs; lists are reached by folder.
  References are resolved through the owner's own reads, so a reference to
  someone else's content, or to something deleted, resolves to nothing. The
  URL a background resolves to is written into inline style through `cssUrl`
  (`src/shared/utils/css-url.ts`), which draws only https and same-site
  addresses and escapes whatever could end the CSS string, since a custom
  cover or a legacy screenshot address is not ours to vouch for.
- The database (`0115_profile_layouts.sql`, see `database.md`) is the
  structural backstop and the authority on who reads what: the draft is the
  owner's alone, the published copy follows the profile's visibility, blocks
  and suspension, and every write is the caller's own row and rate limited;
  saves and publishes are also version checked.
- Text fields refuse control characters (NUL cannot even be stored in
  jsonb), and single-line fields refuse line breaks, so a bad character is a
  400 the editor can explain rather than a server error it retries forever.

## Persistence

One row per profile in `public.profile_layouts`; no row means the default
layout (`default-layout.ts`), which is today's profile, so nothing needed a
backfill. The row holds a `draft`, autosaved while editing, and a `published`
copy that visitors see and that changes only on Publish. `version` moves on
every draft change and never repeats for a profile, not even after a reset;
every save names the version it was based on and a mismatch is a 409 carrying
the current version, so two open editors cannot overwrite each other
silently. Reset deletes the row.

When a stored draft holds something the running build cannot read (a block
type added by a newer release, during a rolling deploy), the owner's read
drops it and says so with `draft_incomplete`, and the editor warns before its
first save replaces the stored draft.

API: `GET/PUT/DELETE /api/v1/profile/layout`, `POST /api/v1/profile/layout/publish`
and the public `GET /api/v1/profiles/{username}/layout` (see the developer
documentation).

## The editor

The editor keeps its document in a bounded undo history
(`studio/layout-history.ts`, 100 steps, quick edits to the same field are one
step) and changes it only through the pure operations in
`layout-operations.ts` (sections, columns, blocks, the page), each of which
returns the next document or a refusal with a reason. A drag that ends
somewhere invalid is refused by the same operation the keyboard uses, so it
cannot leave a broken document behind. The drop and divider arithmetic the
editor previews with is pure, in `studio-geometry.ts`, so a drop lands where
the drag showed.

The history can also amend the present without a step of its own (`amend`
in `layout-history.ts`), for a correction that follows from what is on
screen rather than from an edit, so undo takes the edit back with it. Until
the owner edits, a correction is not saved: opening the editor saves
nothing, and two editors open on different devices do not overwrite each
other. Once the owner has edited in that session it is saved like an edit
(`afterCorrection`), and while nothing but corrections separates the
document from the published copy, the editor counts it as published. The
canvases' measurements (a box hugging its content, a frame taking its
picture's proportions) were the corrections; since they went, nothing in the
editor makes one, and the mechanism is kept for the next that does.
Publishing always saves the document on screen first and publishes that
(`publishPresent`), never an older stored copy.

Autosave (`studio/layout-saver.ts`) waits for a pause, keeps one request in
flight, sends edits made meanwhile afterwards on the version the server
returned, and says "saved" only when the server has confirmed and nothing
newer is waiting. Network and server failures keep the edit and retry with
backoff; a refused document waits for the next edit; a conflict stops and
asks; an ended session stops and says so. Publish flushes first, so what goes
live is what the editor showed.

The editor lives at `/[lang]/studio` (signed in, behind the same second-factor
challenge as settings, since the database refuses profile writes from a
session that owes one). Its canvas is not a mock-up: it draws the page through
the public renderer's own frames and block views
(`components/layout/layout-grid.tsx`, `block-views.tsx`) and the same data
requests, so what the owner arranges is what visitors get. The editing chrome
(selection outline, handles, toolbars, section tabs, column dividers) floats
over the page instead of taking space in it, and block content is `inert`
while editing so a click selects instead of navigating. Device previews narrow
the canvas frame; because the layout answers to its container, that is the
real phone or tablet layout, not an imitation.

The editor is full screen. Its route sits in its own group,
`src/app/[lang]/(editor)/`, outside the site's shell (the precedent is the
developer docs and portal): no sidebar, header (with its create button),
footer or play-session bar, and the editor's top bar is the only chrome. The
frame is exactly the window, without the scrollbar gutter, and the panels and
canvas scroll inside it; while the cookie notice is up the frame lifts the
editor above it. The way out is "Sair do editor" at the start of the bar (an
icon with its name below lg). It is a button, not a link: it sends what is
waiting at once and goes to the owner's profile, where the site's shell is
back, only once the server holds what is on screen. When the save cannot go
through (offline or a server error, a conflict, a refused change, an ended
session) it asks first, with the reason, and leaving then leaves that edit
behind. It leaves edit mode; it is not a back button.

Block data on the canvas comes from a cache kept for the editing session
(`studio/canvas-data.ts`), keyed by request: a block asks again only when what
it reads changes (its source, count or kind, never its title), two blocks
reading the same thing share one answer, and moving a block or undoing a
removal does not refetch. A block with nothing to show draws an editor-only
placeholder saying what will appear there; visitors and the preview see
nothing in its place. While a block's data is on its way the canvas draws the
block's own placeholder (`BlockSkeleton`, the public page's), so the block
keeps its shape from the first pass to the last.

The public page's wait state (`profile-skeleton.tsx`) draws the default
layout, as the route cannot know the profile's own, with the page's own
frames and classes.

The editor's wait state (`studio-skeleton.tsx`, the route's `loading.tsx`;
the profile stylesheet it draws with comes from the locale layout, as on
every page) is the workspace drawn in placeholders at the workspace's own
measures: the bar with the device switch and its zoom (the loaded switch
keeps a box of the zoom's size until the stage is measured, so it does not
move when the zoom arrives); the palette's tab row, the "Blocos / Imagens"
row, the search, the templates card and every category with its blocks from
the registry; the properties' row and the page's header and settings; the
phone's toolbar in its columns (`toolbarGridClass`); and the stage, in the
workspace's own room and frame (`stageRoomClass`, `stageFrameClass`),
holding the default profile drawn by `ProfileLayoutSkeleton` in a page box
like the canvas's (`StageSkeleton`). The workspace measures its room before
it can size the frame, so on a desktop the skeleton zooms without
measuring: it is a query container as wide as the frame, and lays the page
out at a desktop page's width (`DESKTOP_PAGE_WIDTH`) zoomed by the ratio of
the two (`tan(atan2())` in CSS), as `canvasFrame` will. The workspace draws
the same `StageSkeleton` over its unseen page until the room is measured,
so the stage goes from the skeleton to the same drawing and then to the
page, never through a blank frame. `skeleton-geometry.test.mts` holds the
two to the same classes, and `loading-states.spec.ts` measures the
hand-over at 390 and 1440.

Everything a drag does has a non-drag equivalent: move up and down (which
crosses into neighbouring columns), "Move to..." a column, the layers tree,
and Alt+Arrow on a focused block. Column widths change by dragging a divider
(snapping to twelfths), by arrow keys on the divider, or from the section's
properties. Below the `lg` breakpoint the panels become sheets opened from a
bottom toolbar, and dragging starts only from the handle of the selected
block, so it never takes over scrolling.

Each desktop side panel folds to a slim rail of labelled buttons
(`studio/studio-panels.ts`). Until the owner chooses, the palette is open
from xl (1280px) up and folded below it, and the properties are open from xl
up and, below it, while something is selected; a choice the owner makes is
kept on that device in `localStorage` and wins over the defaults. The first
paint does not wait for the script: the side panels, the phone toolbar and
both forms of the exit button are drawn by the server and CSS shows the ones
for the window, and the page on the canvas stays unseen (keeping its place)
until its room is measured, so nothing jumps into place; meanwhile the frame
shows the loading state's drawing of the stage in its stead (above). The
canvas zooms to fit its room by default (`canvasFrame` in
`studio-geometry.ts`, rounded down so the frame never needs a scrollbar it
would then make room for) or at a fixed 100, 75 or 50%, where it scrolls
sideways and a drag scrolls it on both axes.
A drag that starts inside an edge band does not scroll toward that edge
until the pointer leaves the band or pushes further toward it.

Whole layouts can start from a template (`layout-templates.ts`, offered in
the editor's menu and, while the layout is still the default, at the top of
the palette). Applying one keeps the owner's header and page settings and is
one undo step. There are five, all of sections and columns ("Clássico",
"Barra lateral", "Coluna central", "Vitrine em destaque", "Coleção"); the
two that opened with a canvas ("Pôster", "Cartão") went with the canvases. A
section can be copied in place (`duplicateSection`); one holding a block
that may appear only once is refused whole, and the refusal names that
block. The palette can be searched by name and description in
the reader's language, without accents or case, and "?" lists the keyboard
shortcuts.

The preview draws the page as a signed-in visitor gets it: the header shows
Follow rather than the owner's links (the canvas's bundle says `inStudio`,
and in the preview it is not the owner's), and, as while editing, its content
is inert, so a link cannot leave the editor with the draft unsaved. While
editing, the header leaves out the owner's own links to settings and to the
studio. Leaving with a draft that is saved but not published asks first,
because the profile it opens shows the published copy: publish and leave,
leave with the draft, or keep editing. After an ended session the owner
signs in in a new tab; coming back to the editor, or "Try again", sends the
waiting save.

When the owner's read reports `draft_incomplete`, the editor says so and
saves nothing until the owner actually edits, so the stored draft (with the
part this build cannot read) survives until they decide.

An open side panel is as wide as the owner last made it. Its canvas-facing
edge is a handle (`use-panel-resize.ts`): a drag follows the pointer across
the window and writes the width to the panel's `--panel-width` custom
property as it goes, so React draws the panels once, on the drop, when the
width is stored; the keys on the focused handle (a `separator` with the
width as its value) step it by 16px, 64px with Shift, Home and End go to
the ends (240 and 560px) and Enter or a double-click forget it. The width
lives in `localStorage` beside the open choice (`studio-panels.ts`, the
same key and event), per device, and a panel that was never resized keeps
the stylesheet's measure: the width classes read `--panel-width` with that
measure as the fallback, so the same markup serves both. That measure
depends on the breakpoint (the properties are 19rem below xl, 20rem from
it) and is written once, in rem, in `DEFAULT_PANEL_REM`; the classes spell
it (a unit test holds them together), and the handle announces, steps from
and resets to it at the window's breakpoint and root font size
(`readDefaultPanelWidth`), so a first arrow moves from the width on screen. The server cannot
know a stored width, so it draws the fallback and the stored width takes
over at hydration, in the skeleton as in the workspace, the same way the
open choice does; a device that resized sees its panel settle before the
workspace arrives, not after.

A paste is the window's `paste` event rather than the keydown of Ctrl+V,
because the event is what carries an image copied elsewhere: image files on
the clipboard are uploaded as layout media, and each becomes an image block
where a click on the palette would put one (after the selected block, or at
the end of the layout). Never while typing, with a menu open, or in the
preview.

The palette has two tabs. "Blocos" holds the blocks, by category, with a
search and, while the layout is still the default, the templates. Each
block's row has a small drawing of what it looks like on a profile
(`block-thumbs.tsx`, in the theme's colours, never a picture) beside its
name, icon and description, and a line under the search says how a block
is added: a click (or a drag on the desktop) puts it after the selected
block; on a phone, a tap, and then the block's arrows move it.

With nothing selected, the properties end with "Como editar": adding,
editing, moving, removing or hiding a block, and that visitors see nothing
until Publish. Below lg the selected block's bar also has an edit button
that opens its properties sheet, where the finger already is, besides the
toolbar's "Propriedades".
"Imagens" is the media library inline: picking there adds an image block
where a click on the palette puts one. Everything else that takes an image
(an image block, a section or block background) opens the one image picker
(`ImagePickerDialog` in `studio-pickers.tsx`, through `PickImage`), with the
same three sources: the owner's uploads, their shots and the catalogue's
covers by search. Picking answers an `ImageSource`, never a URL.

The media library (`studio-media-library.tsx`, speaking to
`/api/v1/profile/layout/media` through `layout-media-client.ts`) keeps the
owner's uploads for the session: an upload button and a drop zone, two files
at a time with their progress, and the quota line, with the limits and the
counts the server sends (the client assumes no number of its own). An image
is drawable the moment its upload lands, because the library feeds the
canvas's `bundle.layoutMedia`. A refused
upload (a sensitive picture, too large, over the quota, an animation too
long, with too many frames or pixels, or still too heavy once optimized,
processing busy) is said in words of its own, a reason this build does not
know yet in general ones, and its line goes after a few seconds. Each line on its way
has a cancel button (`pending-uploads.ts` holds the lines' rules), and
leaving the editor cancels whatever is still going; a cancelled line goes
without a word, and a file the server was already processing when it was
cancelled may still land, unplaced, to be released by the seven-day rule
below like any upload no layout names. Removing an upload the
draft or the published layout still names asks first, since forcing it
leaves an empty frame there; one that no layout has named for seven days is
removed by the server. During a rolling deploy, a released key that a
replica still on the previous build drains from `media_delete_queue` loses
its queue row but keeps its Blob object, because that build's `removeImage`
does not know the `layout/` prefix: an object of at most 6 MiB that nothing
names, behind an unguessable URL, accepted because it takes a release during
a window of minutes, where the fix would be a second release whose only
purpose is teaching the old build the prefix.

## Widgets, later

The registry has room for three kinds of block, of which only the first
exists:

1. **Native blocks** (all of today's): uloggd code drawing uloggd data.
2. **Approved integrations**: a native block that shows data from a provider
   uloggd already talks to (Steam, Twitch) through its server integration in
   `src/integrations`, configured with ids, never URLs. Adding one is adding a
   native block whose data request goes to that integration.
3. **Third-party widgets**: code uloggd did not write. These would be a single
   `widget` block type whose config names a widget from a reviewed manifest
   (id, version, origin, declared config schema, size range), rendered in a
   sandboxed cross-origin iframe (`sandbox="allow-scripts"` without
   `allow-same-origin`, a dedicated origin, a frame-src allowlist in the CSP,
   no top navigation, `postMessage` with a typed protocol for size and
   theme). The layout engine would not change: a widget is a block with a
   place, a style and a validated config. Until a manifest, a review process
   and that origin exist, no widget block is offered, and an arbitrary URL is
   never treated as an embed.
