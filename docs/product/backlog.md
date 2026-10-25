# uloggd product backlog

This backlog follows the stabilization pass completed in July 2026. Items are
ordered by dependency and deliberately stop short of implementation until the
product behavior and privacy rules are agreed.

## 1. Profile activity

- Decide which events belong in the public activity stream.
- Add pagination without duplicating or reordering entries.
- Define empty, loading, private, blocked, and deleted-content states.
- Keep reviews, diary sessions, lists, and follows visually distinguishable.

## 2. Journeys and session history

- Add journey summaries to profiles and game history.
- Define whether journey progress is manual, session-derived, or both.
- Add filters for active, completed, abandoned, and replay journeys.
- Preserve private session visibility in every aggregate.

## 3. Social discovery

- Define recommendation inputs and an explicit explanation for every result.
- Avoid exposing private libraries or inferred sensitive attributes.
- Add dismiss, mute, block, and report paths before recommendations ship.
- Measure usefulness without fabricating online or popularity signals.

## 4. Notifications

- Define event types, grouping, retention, and read state.
- Add per-category preferences before enabling delivery.
- Start with an in-product inbox; email or push requires separate consent.
- Rate-limit noisy events such as likes and follows.

## 5. Sharing

- Define stable Open Graph previews for profiles, lists, reviews, and journeys.
- Preserve spoiler gates and visibility rules in server-rendered metadata.
- Provide copy-link and native Web Share paths with equivalent feedback.
- Add revocation behavior for content changed from public to private.

## 6. Organization accounts (closed)

Removed in September 2026. A profile could declare itself a store, studio,
publisher, outlet or community, with a tagline, a website, a claimed company
slug and a team of members. One account ever used it, and it put a branch in
nearly every read that returned a profile.

The decisions it left open, about dispute paths for a claimed brand handle and
about how person-shaped requirements read for a company, are moot: there is one
kind of account again. Impersonation is still reportable, and a verified badge
is still what says an account is who it claims to be.

## 7. Session tags (closed, for now)

Backloggd puts custom tags on a play session: co-op, story, grind, boss,
sidequests. The question was whether uloggd should.

Not now, and the reason is that uloggd already answers it differently. A
session here is a **playlog**: a sequence of things that happened, each one a
note, a place reached, a picture or a stop. "Beat the tower boss" is an event
with a time on it. A tag saying `boss` is the same sentence with the sentence
removed, and having both would mean two vocabularies for one thing, asked for
in two places, disagreeing about the same session.

The other half of the case is filtering and statistics, and neither has a
demand yet. Nobody has asked to see their co-op sessions, and the numbers page
has categorical data it is not using (status, medium, ownership, storefront).
Adding a field to every session composer to feed a filter nobody has asked for
is how a fast flow becomes a form.

What would change this: somebody actually wanting to filter or count by a kind
of session that the events cannot express. If that arrives, tags belong on the
diary entry, personal to the author, applied from the playlog bar in one press
and never required.

## 8. Folders, and what a folder is not (closed: built)

Somebody with a hundred lists cannot find one, and the filters beside them
cannot help: they ask what a list is (ranking, tierlist, public), never what
it is for. A folder answers the second question in the owner's own words.

What it deliberately is not:

- **Not a second privacy control.** A folder carries no visibility. Filing a
  private list does not publish it and filing a public one does not hide it,
  because two privacy controls on one object is how people publish things by
  accident.
- **Several, but not tags.** A list can be under more than one heading,
  because "Zelda" and "2026" are both true of the same list and filing it
  under one leaves the other shelf missing something. It is still filing: a
  folder is a heading somebody put over their own lists, made by hand, with
  no meaning to anybody else and no visibility of its own.
- **Not a container.** Deleting a folder leaves the lists standing and
  unfiled. Tidying a shelf is not throwing out what was on it.

It is reachable from the first moment, not once somebody has enough lists to
need it, and it carries a short public id like everything else here that can
be linked to: a folder in the address bar is `?folder=7RZ4UZS94g`, not a
uuid. A list's own page says which folder it is in, to its owner, with a way
back to the rest of that folder.

## 9. One editor for everything people write (superseded on 2026-10-24)

Superseded by the owner's two decisions of 2026-10-24, recorded in
`docs/architecture/rich-text.md`: every field is a source editor, as
Discord's message box is, the markers kept in sight and what is between
them formatted as it is typed, rather than a field that shows only the
result. The compact field became one first; the long editors (the
showcase, reviews and the Studio's text block) followed the same day,
keeping their toolbar, preview and full screen, and CodeMirror and the
WYSIWYG editor are gone. The text is stored exactly as typed, with no
conversion and no migration, which settles the storage question below.
Durable mentions are still to come (phase 7 there). What follows is the decision
of 2026-10-21 as it was written; where it disagrees with the architecture
document, the document holds.

The owner's decision of 2026-10-21. Writing on uloggd uses CodeMirror (a
Markdown source editor) in a few places and a plain field everywhere else,
rendered with `react-markdown`. Discord and Steam show what a person types as
it will look, and a Markdown source editor in every field would be ugly. The
whole stack moves to TipTap (tiptap.dev, ueberdosis/tiptap), with emoji-mart
for emoji. The `tiptap` skill is installed for the work.

Two kinds of writing surface:

- **The full editor**, for long pieces: the profile's showcase (vitrine) and
  reviews. Our own TipTap editor with the toolbar these have today (headings,
  bold, italic, strike, link, quote, code, lists, mentions, spoilers, images
  and, for the showcase, its many blocks of its own) and a preview, side by
  side as well, because these are long and complex. The showcase keeps every
  custom tag and block it has, which reviews do not; reviews keep exactly
  their current set (heading, bold, italic, strike, link, quote, code, lists,
  mention, spoiler, image, spoiler image).
- **The compact field**, everywhere else: comments, bio, the thought,
  shot and clip descriptions, and the like. A plain-looking input (like the
  settings' bio field today) that shows its formatting as it is typed, the
  way Discord's message box does (`**bold**` reads bold, `` `code` `` reads
  as code, a fenced block is highlighted), limited to what Discord's chat
  allows, so a comment never turns into a page: **bold, italic, inline code
  and code blocks (with syntax highlighting), lists, emoji**. No headings,
  no images, no quotes beyond that set. The thought and the bio are the
  tightest (bold, italic, emoji).

Everywhere:

- **Emoji**: a button beside every field opens emoji-mart in a popover,
  following the site's light and dark theme and its three languages, drawing
  Twemoji (the set the site renders already, `@twemoji/api`). Custom emoji
  like Discord's come later; the picker and the stored form must leave room
  for them.
- **Mentions**: `@user` with a suggestion list, in every field on the site,
  through TipTap's mention extension, stored so the mention survives a
  username change.
- **Our custom tags** (spoilers, game cards, the showcase's blocks) become
  TipTap nodes or marks, and what is already stored keeps rendering: the
  saved form stays Markdown with our tags (TipTap's Markdown extension), or
  a migration converts it; that is the first decision of the work.
- **Markdown shortcuts** keep working while typing (`**`, `*`, `` ` ``,
  `- `, ` ``` `).

Docs to read before starting: tiptap.dev/docs, and the examples for
formatting, mentions, syntax highlighting and Markdown shortcuts
(tiptap.dev/docs/examples/basics/formatting,
/examples/advanced/mentions, /examples/advanced/syntax-highlighting,
/examples/basics/markdown-shortcuts); emoji-mart
(github.com/missive/emoji-mart, its theme, locale and set options).

## What is finished, and what that means

"Finished" here means a person can use it: the model, the API, the interface
and the tests. A column nobody can edit is not a feature, and this list is
kept honest about that distinction.

| Thing                      | State                                               |
| -------------------------- | --------------------------------------------------- |
| Copies                     | Usable: game page, paged library view, API, stats   |
| Journey as playthrough     | Usable: editor, copy, dates, replay, mastered       |
| Playlog                    | Usable: four kinds, resume, timeline, run progress  |
| Series progress            | Closed: game, short summary, global paged workspace |
| Ignoring an entry          | Usable: it leaves the count and stays in the row    |
| Numbers                    | Usable: all-time, runs, copies, genres and studios  |
| List folders               | Usable: chips, settings picker, API, policy tested  |
| List visual markers        | Usable: colour, dimming, public rendering           |
| Session tags               | Closed, see above                                   |
| Starting a session for you | Not built, deliberately: see playlog.md             |

## Release gate

Every item requires Portuguese and English copy, responsive loading/empty/error
states, keyboard and screen-reader behavior, theme coverage, database policy
tests, and Playwright geometry checks before release.
