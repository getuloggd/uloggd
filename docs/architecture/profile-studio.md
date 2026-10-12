# Profile Studio

Profile Studio lets a person compose their own profile page: which parts it
has, where they sit, how wide they are and how they look. It is a visual
editor over a small, closed layout model. The owner decides the composition;
uloggd keeps deciding what each part is, which data it shows to whom, and how
it is drawn.

## The model

A layout is a JSON document (`src/features/profile/layout/`), schema 2:

```text
layout      schema: 2, page { width, density, background }, sections[1..12]
section     one of two kinds
  flow      kind: "flow", id, gap, tablet (columns|stack), stackOrder, surface, valign,
            background, columns[1..3]
  canvas    kind: "canvas", id, aspect (0.2..3, height over width), phone (scale|stack),
            background, elements[0..24]
column      id, span (3..12 of 12, spans of a section add up to 12), blocks[0..12]
block       id, type, visibility { mobile, tablet, desktop }, style, config
element     id, type, box { x, y, w, h; w and h from 0.001 }, rotation (-180..180),
            opacity (0.1..1), locked, visibility { mobile, tablet, desktop }, config
  image     source (an image source or null), alt (<=140), fit, radius, shadow
  text      text (<=500, line breaks kept), font (display|body|mono), size (0.01..0.2 of
            the width), weight, align, padding
  shape     shape (rect|circle|line), fill, stroke (hex or null), strokeWidth (0..8 px,
            a border), radius, thickness (a line's, 0.001..0.05 of the width; optional)
  block     block: one of stats, social, heading, shortcuts, image (a whole block)
background  media (an image source, or null while it waits for one), fit
            (cover|contain), position (center|top|bottom), dim (0..80), tone
            (auto|light|dark)
style       surface, padding, align, height, background, radius, border (none|subtle|
            strong), shadow (none|sm|md|lg)
source      { kind: "media", id } | { kind: "screenshot", id } | { kind: "cover", slug }
```

A flow section is not free positioning. A block has a place in reading
order, not coordinates, which is what lets one document produce a phone, a
tablet and a desktop page without anybody designing three, and what a screen
reader follows. Two profiles can still be very different: a centred single
column, a narrow identity sidebar beside a wide game collection, a three
column row of numbers, all with the same blocks.

A canvas section is where free placement lives, inside that structure: a
fixed-aspect artboard whose elements sit at coordinates expressed as a
fraction of the canvas width (x and w run from 0 to 1, y and h from 0 to the
aspect), so the whole artboard scales as one picture and a 2:1 poster stays
a 2:1 poster on a phone. The elements' order in the array is both the
z-order (later is in front) and the reading order a screen reader follows.
A whole page of absolute coordinates was rejected: it has no phone layout and
no reading order. A canvas counts as a section (twelve at most), holds up to
24 elements, and a profile holds up to 80 elements in all.

A canvas may embed a few block types, the bounded ones (`stats`, `social`,
`heading`, `shortcuts`, `image`): the block sits in the element's box,
laid out at the reference width and scaled with the canvas (see the
canvas's rules below), its box hugging its height, drawn by the same block
view and reading the same data as it would in a column. Counts and singleton rules apply across the flow and
every canvas, so a profile still has one `shortcuts` wherever it is. An
embedded block is configured and styled through the block operations with
the block's own id; its place, its copy and its removal belong to its
element, so `removeBlock`, `duplicateBlock`, `moveBlock` and `stepBlock`
answer `canvas` for it (the element's id in `detail`) and the editor goes
on with the element operation. The element's visibility is the one that is
drawn; `setBlockVisibility` on an embedded block changes the element's.

Ids are random, lowercase, 6 to 16 characters, and never derived from
position, so moving a block or an element keeps it the same thing (its
configuration, its undo history, its selection). An embedded block has an id
of its own beside its element's; `layoutIds` lists both.

### Images and backgrounds

Nothing in a layout is a URL. An image is a reference the renderer resolves
through the owner's own reads: a **layout media** the owner uploaded for
their layout (`media`, by public id; the upload pipeline and its quota are
the media feature's, see `database.md`), one of the owner's **screenshots**
(`screenshot`, by public id, veiled when it is a spoiler or sensitive, as the
galleries veil it) or a game's **cover** from the catalogue (`cover`, by
slug). A reference to somebody else's picture, or to one that is gone,
resolves to nothing. The image block takes the same union in `config.source`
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

The page, every section and every block can have a background: an image
source, darkened by `dim` percent. Blocks also gain corners, a border and a
shadow. Backgrounds are resolved once for the whole document before the
first pass (`resolveLayoutBackgrounds`), because a frame cannot wait on a
read of its own without holding back what it frames; a background the read
cannot resolve draws nothing.

There are no colours to pick for text or behind it (the owner's decision,
after the first release offered them): a text element, a block and a
background have no colour of their own, so every word on a profile is the
theme's and reads in the light, dark, gray and onyx themes alike. The one
colour left is a shape's fill and stroke, `#rrggbb` strings the schema
validates and the renderer writes as inline style. Documents saved while
colours existed still load, save and publish: `upgradeLayout` (every read,
every save) takes out a background's `color`, a block style's `textColor`
and a canvas text's `color`, `background` and `radius` (the corners of that
background), and a background that had a colour and no image becomes null.
That is not a schema step: taking keys away needs no version to know
whether it applies, so it runs on every document, and an API client that
still sends them has them dropped rather than refused.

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
4.5:1, white itself reads at 3.95:1 and all three hold 3:1; from 60% (the
poster's) the text and secondary text reach 4.5:1 and the quiet one 4.4:1.

A text is always the theme's text colour (`text-fg`, read where it is
drawn, so it follows the tone too), and a new shape is the site's accent
(#5865f2, over 3:1 on both pages). A shape cannot tone what is over it, so
the templates never put words on a solid one: the poster's picture is its
canvas's background, waiting for the owner's image and already darkened by
60% so the words turn light the moment one is chosen, and the card sits on
a 12% tint of the accent that every theme's text reads over
(`profile-layout-templates.test.mts` holds both rules).

An image element with no source is a placeholder: the canvas templates ship
them for the owner to fill, the editor draws them as such, and visitors see
nothing in their place. Likewise an empty text element, and a background
whose `media` is still null (the poster's), which the editor marks in its
canvas's corner.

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

A canvas section is a box with `aspect-ratio`, a query container of its own
(`canvas`), and its elements absolutely placed by percentages of it, rotated
and faded by their own values; the geometry is written as custom properties
on the element (`--el-x`, `--el-y`, `--el-w`, `--el-h`, `--el-r`) that fixed
classes read (`layout-grid.tsx`: `canvasElementStyle`, `canvasElementClass`),
so the editor can move an element by rewriting a variable while a pointer
drags, and a container query can still override the placement.

What you see is what is placed, aligned and scaled, the same in the editor,
the preview and the visitor's page at every width. Texts and embedded
blocks are laid out at a reference canvas width (`CANVAS_REFERENCE_WIDTH`,
1000px at the usual 16px root, written as 62.5rem): a box `--el-bw` as wide
as the element is there, a text of size 0.05 at 50px, a block's views at
their real size, and that box is scaled to the canvas as one picture
(`canvasContentClass`: `scale: tan(atan2(100cqw, 62.5rem))`, the canvas's
width over the reference as a number, from the top left; the canvas is the
nearest container). So a text wraps and a block reflows in the same places
on every screen, and the server's first paint is already right. Being in
rem, the reference grows with a reader's larger text setting together with
the blocks' rem type, so they wrap the same for everybody and only the
final scale differs (which is why the rows a canvas embeds, the social
marks and the shortcuts' circles, are sized in rem too: a size in px would
not grow with the rest); and it is set in the site's own face (Inter, the
`--interface-font-family` variable set again on the box, which the blocks'
stylesheet also reads) whatever face the reader chose for the interface,
so every editor measures, and every visitor sees, the same lines. (A text
in the mono face uses the system's monospace, which no web font pins yet.)
Its lines are the face's own height (`line-height: normal`), not the
page's roomier leading, so a hugged heading or row of numbers ends where
its letters do and aligns flush; a block that would scroll sideways under
the header (the shortcuts' row) wraps inside its box instead, told by its
placement (`embedded`). There is no 12px floor in this mode, since a floor
breaks the picture's proportions and cut words; the editor marks a text
that falls under 12px on the device on screen with a small sign just
outside its left edge, in the chrome layer, where it covers neither its
words nor those of a text under it. Their boxes hug their content (the editor
measures its layout box, which a scale, a turn or the editor's zoom does
not change, and keeps the height in step), an embedded block's frame fills
its box with its content from the top and is clipped to it (only a stale
height, before the editor has measured it, clips anything), and a text is
not clipped at all, so no word is ever cut. A line is a stroke
across its box, as thick as its `thickness` (a fraction of the width, so it
scales too; a line saved before that field existed keeps its
`strokeWidth` in pixels at the reference width), and its box hugs the
stroke, which is why a box may be as thin as a thousandth of the width.

On a phone (below the tablet width) a canvas in **scale** mode is the same
picture, smaller; in **stack** mode it is a column instead: its elements
follow each other at the page's width in the order they are seen (top to
bottom, a row read left to right; `stackOrder`), not their layers, an image
at its picture's own proportions (never taller than 70% of the screen), a
text at 60% of its size at the reference width (12 to 40px) and a block at
its real size, and its shapes (decoration placed around other elements)
left out. Elements are hidden per device like blocks.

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
| `identity`    | 1   | the profile header; required, never hidden                 |
| `shortcuts`   | 1   | the profile's workspaces with their counts                 |
| `social`      | 1   | the profile's own social links                             |
| `stats`       | 4   | counts from the profile summary                            |
| `showcase`    | 1   | the Markdown showcase (`profiles.drawer`)                  |
| `games`       | 6   | library by source (recent, rated, status, liked) or picked |
| `reviews`     | 3   | latest reviews and/or journal entries                      |
| `activity`    | 1   | the activity stream                                        |
| `lists`       | 4   | public lists, by kind, by folder, recent or most liked     |
| `screenshots` | 3   | latest screenshots, spoilers hidden by default             |
| `image`       | 8   | a layout media, one of the owner's screenshots or a cover  |
| `comments`    | 1   | the comment wall                                           |
| `text`        | 8   | the owner's Markdown, through the showcase's sanitizer     |
| `heading`     | 12  | plain text                                                 |
| `divider`     | 12  | none                                                       |
| `spacer`      | 12  | none                                                       |

Every block reads real data through the same reads and permissions as the
page it summarises; a block whose data is empty draws nothing for visitors.

The canvas element types live beside the registry in `layout-canvas.ts`
(`ELEMENT_TYPES`, their configs, defaults, names in three languages,
`createElement`, and the box arithmetic `clampBox` and `boxFits` every
operation shares); `EMBEDDABLE_BLOCK_TYPES` there names the blocks a canvas
may hold, kept in step with the `embeddedBlockSchema` union in
`layout-blocks.ts`. Elements read data in the same terms as blocks
(`ELEMENT_DATA`, `elementRequests`, `shapeElementData`, `loadElementData` in
`block-data.ts`): an image its source, a block element what its block reads,
a text and a shape nothing. The views are in
`components/layout/canvas-elements.tsx`; a block element is drawn by the
block views inside its own frame.

### Adding a block type

1. Add its config schema to `blockConfigs` and its definition to `BLOCKS`, and
   add it to the `blockSchema` union. If a canvas may embed it (it has a
   height of its own), add it to `EMBEDDABLE_BLOCK_TYPES` and to
   `embeddedBlockSchema`.
2. Add its view and data request to the renderer's map, and its properties
   form to the editor's map (TypeScript lists what is missing).
3. Add a case to the unit tests if it has rules of its own.

A config change that older documents cannot satisfy bumps `LAYOUT_SCHEMA` and
adds an upgrade step in `readStoredLayout`, so stored layouts keep reading
(schema 2 did: canvases, backgrounds, the new style fields and the image
source). A save is validated at the current schema, but an older one is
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
The second release of schema 2 (colours removed, the box floor lowered to
0.001, lines' `thickness`) has the same window without a new number: a
replica still on the build before it reads a document the new build saved
with its strict schemas, which still require the colour fields and the old
floor, so it draws the default layout for that profile, and an autosave
the owner's editor sends to it is refused with a 400 until the editor's
next request reaches a new replica. That is accepted for the minute or so
the two builds run side by side rather than writing documents the old
build could read: nothing stored is lost, and the editor keeps the edit and
retries.
A value added at the end of an option list (a metric, a shortcut) needs
neither: every stored document still parses, a replica that predates the
value drops only the block that uses it, and the table's checks (0115) look
at the document's outline only, so no migration either. A new value joins
the defaults only on purpose: the shortcut row a new profile gets keeps its
eight items, and the library's shelves (played, playing, backlog, wishlist)
are there to pick.

## Validation and safety

- **Writes** go through `validateLayout`: strict zod objects (unknown keys,
  unknown block and element types, a shape colour that is not `#rrggbb`
  refused; the colours that no longer exist are taken out before, by
  `upgradeLayout`),
  then document rules (unique ids across sections, columns, blocks, elements
  and embedded blocks; spans adding to 12; every element's box inside its
  canvas, `y + h` no more than the aspect; the block total and per-type
  maxima counted across flow and canvases; 80 elements at most; the required
  header present and visible; at most 48,000 bytes). The editor runs it too,
  but only the server's run is trusted. A schema 1 save is upgraded before
  this gate (`upgradeLayout`) and judged as the schema 2 document it becomes.
- **Reads** of stored documents go through `readStoredLayout`, which upgrades
  a schema 1 document (every section becomes `kind: "flow"`, backgrounds and
  the new style fields arrive at "nothing", the image block's `screenshot`
  becomes a `source`), drops blocks and elements this build does not
  understand (a newer replica may have written them during a rolling deploy)
  and returns null when the structure itself is unreadable; the page then
  draws the default layout.
- **Nothing in a layout is markup, script or a URL.** Text is rendered by
  React or by the showcase's Markdown sanitizer; a canvas text is text;
  images are references to the owner's own layout media and screenshots,
  which were uploaded, screened and moderated already, or to a catalogue
  cover by slug; games are catalogue slugs; lists are reached by folder.
  References are resolved through the owner's own reads, so a reference to
  someone else's content, or to something deleted, resolves to nothing. The
  URL a background resolves to is written into inline style through `cssUrl`
  (`src/shared/utils/css-url.ts`), which draws only https and same-site
  addresses and escapes whatever could end the CSS string, since a custom
  cover or a legacy screenshot address is not ours to vouch for.
  A shape's colours are validated hex strings written as inline style;
  shapes are `aria-hidden`.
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
`layout-operations.ts` (sections, columns, blocks, the page) and
`canvas-operations.ts` (canvases and their elements), each of which returns
the next document or a refusal with a reason. A drag that ends somewhere
invalid is refused by the same operation the keyboard uses, so it cannot
leave a broken document behind. Inside a canvas, boxes are clamped rather
than refused: a drag past the edge lands against it, a group move stops
when its first member reaches an edge, a canvas made shorter moves its
elements up and shrinks what still does not fit. What cannot be clamped into
sense is refused: a locked element answers `locked`, a move that changes
nothing `edge`, a full canvas `limit`. The snap, align, distribute and nudge
arithmetic the editor previews with is pure, in `studio-geometry.ts`,
`element-geometry.ts` and `element-visual.ts`, in the same canvas units the
operations keep, so a drop lands where the drag showed.

Alignment, distribution and snapping follow what an element draws, its
visual rect (`element-visual.ts`), not its box: a cover picture, a shape, a
text and a block fill their (hugged) boxes; a picture shown whole is drawn
at its own proportions in the middle of its frame (`drawnRect`, from the
picture's size, which the canvas notes as it draws it); a line is its
stroke; a turned element covers the upright rectangle around it
(`rotatedBounds`). The box moves with the drawing, and when the box would
have to leave the canvas for the drawing to reach an edge, it becomes the
drawing, which looks the same (`placeAt`). One element aligns to the
canvas, several to the rectangle around all of them; locked ones count for
that rectangle and stay put (`alignItems`, `distributeItems`), so locking
one is how to align the rest to it. Aligning a text to a side also sends
its words to that side, and a block whose content can be narrower than its
box (a heading, a row of numbers, the social marks, the shortcuts' row:
`contentFollowsAlignment`) takes that alignment too, so what is seen meets
the edge. A locked element is offered no alignment at all. Nothing on the
element's own box is clipped, since the editor's handles hang from it; an
embedded block is clipped by its frame inside.

A picture chosen for an image (a new source, not an opened layout) brings
its frame to the picture's proportions, keeping the frame's width and
centre (`fitBoxToPicture`), and a resize then keeps the picture's
proportions unless Shift frees them. Corrections that follow from what is
on screen (a box hugging its content, a frame taking its picture's
proportions) are not undo steps of their own: they amend the present
(`amend` in `layout-history.ts`), so undo takes the edit back with them.
Until the owner edits they are not saved: opening the editor saves
nothing, and two editors open on different devices do not overwrite each
other with their measurements. Once the owner has edited in that session
they are saved like an edit (`afterCorrection`), so a height measured after
the last change (a block resized, a picture arriving) is not left behind
when the editor closes. Publishing always saves the document on screen
first, corrections included, and publishes that (`publishPresent`), never
an older stored copy. While nothing but corrections separates the document
from the published copy, the editor counts it as published, so neither
Publish nor leaving asks about changes nobody made; a publish clears that,
since what was corrected then went live.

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
nothing in its place. The same goes for a canvas image without a source and
for an empty canvas text (`elementIsEmpty`). On a canvas those placeholders
fit whatever box they are given: the box is a size container, and the
placeholder says as much as fits whole (the block's name and what will
appear in a roomy box, the icon and the name, or the icon alone), never a
sentence cut off at the box's edge.

The public page's wait state (`profile-skeleton.tsx`) draws the default
layout, as the route cannot know the profile's own; given a layout it draws
a canvas section as a box of its aspect (`CanvasSkeleton`), which is also
how the page itself holds a canvas's room from its first pass, since the
artboard's box needs no read and only its image elements and embedded
blocks wait behind their own boundaries.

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
for the window, and the canvas stays unseen (keeping its place) until its
room is measured, so nothing jumps into place. The canvas zooms to fit its
room by default (`canvasFrame` in `studio-geometry.ts`, rounded down so the
frame never needs a scrollbar it would then make room for) or at a fixed
100, 75 or 50%, where it scrolls sideways and a drag scrolls it on both axes.
A drag that starts inside an edge band does not scroll toward that edge
until the pointer leaves the band or pushes further toward it. A drag on a
canvas element scrolls only until the canvas's edge reaches the visible
area's (`scrollWithinCanvas`): the element cannot leave its canvas, so the
editor does not run on to the rest of the profile without it.

Whole layouts can start from a template (`layout-templates.ts`, offered in
the editor's menu and, while the layout is still the default, at the top of
the palette). Applying one keeps the owner's header and page settings and is
one undo step. Two templates open with a canvas ("Pôster", a 2:1 artboard
whose background is the picture, a line of text, the numbers and the social
links over it; "Cartão", a 3:2 card on a tint of the accent with a square
picture, two lines and the shortcuts, stacked on phones); their pictures
are placeholders the owner fills, and their words are written in the
language the editor is read in (`applyTemplate` takes the locale). A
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

On a canvas, a click selects an element and Shift-click adds it to the
selection or takes it out; a press on empty canvas draws a marquee with a
mouse or a pen (a tap there selects the canvas itself), and Ctrl+A selects
every element of the canvas in use. The selected elements move together and
stop when the first of them reaches an edge; the only selected one shows
eight resize handles (Shift keeps its proportions, and at an edge both axes
stop together; Alt resizes from the centre; a text, a block or a line, whose
height is its content's, has only its two side handles) and a rotation
handle hanging below it (Shift goes 15 degrees at a time; the turn is the
angle swept from where the handle was taken). A turned element resizes
along its own axes with the side opposite the handle held where it is on
the page (`anchoredBox`), not on the canvas's axes. Its toolbar sits above the selection, below it
once a half turn points the handle up, and slides back to stay inside the
canvas; on a phone it keeps the grip, alignment, removal and the menu, and
to a finger a box under 6rem drops its side handles. The pointer moves
write the boxes' custom properties directly after noting the values React
drew, which go back on release (`holdStyles`), and React draws once, on the
drop (`use-element-drag.ts`, `element-geometry.ts`). A finger selects on a tap and
drags only from the selected element's grip, so a canvas never takes over
scrolling; on a phone the properties and the layers do the rest. Below lg a
canvas's tab sits wholly above the canvas's edge, so it never covers the
top of its elements. The properties of one element have an "Alinhar ao
canvas" group (left, centre, right, top, middle, bottom), and a line has its
own two fields, its colour and its thickness in % of the width, instead of
a fill and a border. Removing a canvas that holds elements asks first, as
removing a section with blocks does (`RemoveSectionDialog`, counting what
goes with it).

The element keys are `elementCommand` in `studio-keys.ts`, listened for on
the window but only from the canvas, the layers, the element toolbar or
nowhere in particular, never from a field or an open menu. The arrows nudge
by a thousandth of the width, ten with Shift, and a run of presses is one
undo step; Delete removes; Ctrl+D duplicates; Ctrl+C, Ctrl+X and Ctrl+V copy,
cut and paste; Ctrl+L locks or unlocks; Ctrl+] and Ctrl+[ step one element
through the z-order, with Shift all the way to the front or the back (Shift
turns the bracket into a brace on most keyboards, so both are read); Enter on
a focused element selects it, with Shift adds it; Escape lets go. Tab and
Shift+Tab from an element walk the canvas's elements in their order
(`cycleElement`), the same order a screen reader meets them in; anywhere else
Tab is the browser's. A focused element describes its keys to assistive
technology (`ELEMENT_HINT_ID`), and "?" lists them all.

Copied elements are document data, not text, so they stay in the
workspace's memory for the session (`copyElements` answers a
`CanvasClipboard`: the elements and the aspect of the canvas they came from)
and never reach the system clipboard. A paste puts them on any canvas, under
the pointer when it is over one, with new ids and in front of what is there;
with no canvas at all it makes one of the copied aspect. A paste is the
window's `paste` event rather than the keydown of Ctrl+V, because the event
is what carries an image copied elsewhere: when it holds image files they
are uploaded as layout media and placed, and only otherwise are the copied
elements pasted. Image files dropped on a canvas go the same way and land
where they were dropped, several of them fanning out a little from the
pointer, each a third of the canvas wide at its own proportions (`dropBox`).

The palette has three tabs. "Blocos" holds the blocks for flow sections.
"Canvas" holds a new canvas, the text, the picture frame and the shapes, and
the blocks a canvas may embed; an element goes on the canvas in use, and the
first one, with no canvas yet, makes one. It lands in the middle of the
part of that canvas on screen (the whole canvas when none of it is), and
when an element already sits in that spot it steps down and across by 3% of
the width until the spot is free, inside the canvas always
(`newElementBox` in `element-geometry.ts`, over `cascadeBoxes` in
`layout-canvas.ts`), so several added in a row fan out instead of piling
up. Copies follow the same rule: a duplicate sits a little off its
original, and a paste under the pointer or, without one, a little off
where it was copied from, and either steps further while that spot is
taken (a second copy of the same element, a paste repeated at the same
place, a copy held against the bottom right corner, which steps up and
across instead), the group keeping its arrangement. A picture picked from a list lands the same way;
a dropped one lands under the pointer, and so does a pasted one while the
pointer is over the canvas. "Imagens" is the media library inline: picking
there places the image on the canvas in use, or adds an image block when
there is none. Everything else that takes an image (an
image element, an image block, a page, section or block background) opens
the one image picker (`ImagePickerDialog` in `studio-pickers.tsx`, through
`PickImage`), with the same three sources: the owner's uploads, their
screenshots and the catalogue's covers by search. Picking answers an
`ImageSource`, never a URL.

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

The bar has two canvas aids, each the owner's choice on this device, kept
like the panels (`canvas-aids.ts`, `uloggd:studio-aids`): "Guias", the
snapping of what is drawn to the canvas's edges and centre and to what the
other elements draw, edges and centres, within a hundredth of the width,
with guide lines: a move snaps the outer edges of everything it moves
(`snapRect`), a resize the edge under its handle (`snapResize`, upright
elements only; Alt during a move passes them), and the grid, an overlay of
square cells a twentieth of
the canvas wide that guides the eye and is not a snap target. From xl they
are toggles beside the device switch
(`CanvasAids`); below xl, where the bar has no room, they are rows of the
editor's menu. An element on a canvas has a menu (`ElementContextMenu`,
Base UI's context menu over the site's menu rows) from a right-click, a
long press, Shift+F10 on the focused element or the kebab on its toolbar,
with the same rows either way: duplicate, copy, cut, paste, lock, the
z-order, an opacity submenu and remove, worded for the whole selection when
several are selected; the site's own context menu stays shut over the
canvas. The shortcuts dialog lists the element shortcuts in their own group
(`studio-chrome-text.ts`).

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
