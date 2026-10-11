# Profile Studio

Profile Studio lets a person compose their own profile page: which parts it
has, where they sit, how wide they are and how they look. It is a visual
editor over a small, closed layout model. The owner decides the composition;
uloggd keeps deciding what each part is, which data it shows to whom, and how
it is drawn.

## The model

A layout is a JSON document (`src/features/profile/layout/`):

```text
layout   schema, page { width, density }, sections[1..12]
section  id, gap, tablet (columns|stack), stackOrder, surface, valign, columns[1..3]
column   id, span (3..12 of 12, spans of a section add up to 12), blocks[0..12]
block    id, type, visibility { mobile, tablet, desktop }, style, config
```

It is not free positioning. A block has a place in reading order, not
coordinates, which is what lets one document produce a phone, a tablet and a
desktop page without anybody designing three, and what a screen reader
follows. Two profiles can still be very different: a centred single column, a
narrow identity sidebar beside a wide game collection, a three column row of
numbers, all with the same blocks.

Ids are random, lowercase, 6 to 16 characters, and never derived from
position, so moving a block keeps it the same block (its configuration, its
undo history, its selection).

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
| `image`       | 8   | one of the owner's screenshots, by public id               |
| `comments`    | 1   | the comment wall                                           |
| `text`        | 8   | the owner's Markdown, through the showcase's sanitizer     |
| `heading`     | 12  | plain text                                                 |
| `divider`     | 12  | none                                                       |
| `spacer`      | 12  | none                                                       |

Every block reads real data through the same reads and permissions as the
page it summarises; a block whose data is empty draws nothing for visitors.

### Adding a block type

1. Add its config schema to `blockConfigs` and its definition to `BLOCKS`, and
   add it to the `blockSchema` union.
2. Add its view and data request to the renderer's map, and its properties
   form to the editor's map (TypeScript lists what is missing).
3. Add a case to the unit tests if it has rules of its own.

A config change that older documents cannot satisfy bumps `LAYOUT_SCHEMA` and
adds an upgrade step in `readStoredLayout`, so stored layouts keep reading.
A value added at the end of an option list (a metric, a shortcut) needs
neither: every stored document still parses, a replica that predates the
value drops only the block that uses it, and the table's checks (0115) look
at the document's outline only, so no migration either. A new value joins
the defaults only on purpose: the shortcut row a new profile gets keeps its
eight items, and the library's shelves (played, playing, backlog, wishlist)
are there to pick.

## Validation and safety

- **Writes** go through `validateLayout`: strict zod objects (unknown keys and
  unknown types refused), then document rules (unique ids, spans adding to 12,
  the block total and per-type maxima, the required header present and
  visible, at most 48,000 bytes). The editor runs it too, but only the
  server's run is trusted.
- **Reads** of stored documents go through `readStoredLayout`, which drops
  blocks this build does not understand (a newer replica may have written
  them during a rolling deploy) and returns null when the structure itself is
  unreadable; the page then draws the default layout.
- **Nothing in a layout is markup, script or a URL.** Text is rendered by
  React or by the showcase's Markdown sanitizer; images are references to the
  owner's screenshots, which were uploaded, screened and moderated already;
  games are catalogue slugs; lists are reached by folder. References are
  resolved through the owner's own reads, so a reference to someone else's
  content, or to something deleted, resolves to nothing.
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
`layout-operations.ts`, each of which returns the next document or a refusal
with a reason. A drag that ends somewhere invalid is refused by the same
operation the keyboard uses, so it cannot leave a broken document behind.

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
nothing in its place.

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
until the pointer leaves the band or pushes further toward it.

Whole layouts can start from a template (`layout-templates.ts`, offered in
the editor's menu and, while the layout is still the default, at the top of
the palette). Applying one keeps the owner's header and page settings and is
one undo step. A section can be copied in place (`duplicateSection`); one
holding a block that may appear only once is refused whole, and the refusal
names that block. The palette can be searched by name and description in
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
