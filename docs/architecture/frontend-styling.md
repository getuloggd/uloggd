# Frontend styling

uloggd is **Tailwind-first** and **mobile-first**. A component's layout,
spacing, sizing, type, borders, colour, responsive behaviour, hover and focus
live in its markup as Tailwind utilities that read the design tokens. Opening
one file should be enough to see how something looks and how it changes from a
phone to a wide screen.

The site is part way through moving there from a stylesheet per feature. This
document is the rule for new code and for anything being touched; the migration
status is at the end.

## The rule

```tsx
// Do: the layout is where the element is.
<div className="flex min-w-0 items-center gap-3 md:gap-4">

// Don't: a class whose only job is to point at a stylesheet.
<div className="profile-row">
/* .profile-row { display: flex; align-items: center; gap: 12px; } */
```

Write the base for a phone and widen it: no prefix is the phone, `sm:` from
621px (the site's phone boundary has always been 620px; the theme moves `sm`
there), `md:` from 768px (tablets get their own look, not a squeezed desktop),
`lg:` from 1024px, `xl:` from 1280px. Reach for `max-sm:` only to adjust
something that is otherwise the same everywhere.

The sidebar has its own variants (in `tokens.css`): `rail:` for its compact,
icons-only form, whether the reader collapsed it or the window is 1100px or
narrower; `collapsed:` for what only the reader's choice changes;
`sidebar-ready:` for transitions that must not run on the first paint; and
`sidebar-resizing:` while its edge is dragged. The shared row and label classes
are in `components/layout/sidebar-classes.ts`, a plain module so Server and
Client Components can both import it (a function exported from a `"use client"`
file cannot be called on the server).

Inside flex rows, give the item that holds text `min-w-0` (and the text
`truncate`), or a long name pushes the page sideways instead of being cut.

A value that comes from data (a colour someone chose, a picture) goes in
`style`, since Tailwind only generates the classes it can see. A picture's URL
there, as a background or a custom property a stylesheet reads, goes through
`cssUrl` (`src/shared/utils/css-url.ts`), never a template string: React
escapes the server-rendered attribute for HTML, not the value for CSS, so a
quote or a form feed in a URL would end the string and write declarations of
its own. The helper draws only https addresses and paths on the site, and
escapes everything that could end the string.

## Tokens

The tokens in `src/styles/tokens.css` are exposed to Tailwind by an
`@theme inline` block, so every utility reads the CSS variable and every theme
(light, gray, dark, onyx) keeps working:

| Utility                                                                         | Reads                                |
| ------------------------------------------------------------------------------- | ------------------------------------ |
| `bg-page` `bg-canvas` `bg-panel` `bg-raised` `bg-inset` `bg-hover` `bg-overlay` | the surfaces                         |
| `text-fg` `text-dim` `text-muted`                                               | primary, secondary and tertiary text |
| `border-line` `border-line-strong` `border-edge` `border-control`               | dividers and edges                   |
| `border-field` `hover:border-field-hover`                                       | form field outlines, 3:1 (below)     |
| `bg-brand` `text-brand-bright` `bg-brand-wash` `text-brand-tonal`               | the accent                           |
| `text-danger` `text-gold` `text-success` `text-warning` ...                     | semantic colours                     |
| `text-playing` `bg-playing-soft` `border-liked-border` ...                      | game states                          |
| `text-9` ... `text-30`                                                          | font size in px, **size only**       |
| `rounded-4` ... `rounded-16`                                                    | radius in px                         |

Tailwind's stock palette is switched off (`text-gray-400` does not exist), so a
colour that ignores the themes cannot slip in. `white` and `black` remain for
text and scrims over artwork, which keep their colour in every theme.

The three text steps (`text-fg`, `text-dim`, `text-muted`) each hold 4.5:1,
WCAG AA for small text, on every surface they can sit on (`bg-page`,
`bg-canvas`, `bg-panel`, `bg-raised`, `bg-inset`, `bg-hover`, `bg-overlay`)
in all four themes, so an 11px caption, hint or timestamp may take the muted
step anywhere; pick the step for its place in the hierarchy, not to rescue
contrast. Until 2026-10-17 the muted step was under that in gray (3.11:1 on
hover to 4.21:1 on canvas) and onyx (2.77:1 to 3.32:1, every surface), and
some small words were moved to `text-dim` for it. Gray's is now `#a9adb7`
and onyx's `#818188`, the first even lift of each that reaches 4.5:1 on the
theme's lightest surface, hover. Gray's surfaces are light enough that its
muted step now sits one small step under dim (1.15:1, as close as the dark
tone's steps), which is the closest the two may come: on every surface the
text reads strongest, then dim, then muted, and muted stays at least 1.1:1
from dim. `colour-contrast.test.mts` holds both rules, with the semantic
text colours (`text-gold`, `text-success`, `text-warning`), in all four
themes.

A form field's outline (a text box, a textarea, a select's trigger, a
checkbox, a switch's track, a search box, a code cell) reads `border-field`
(`var(--field-border)` in a legacy stylesheet), and its hover
`border-field-hover`, never `border-line-strong`, which is fainter than the
rest state. The owner's rule (2026-10-15) is WCAG 1.4.11: the boundary that
shows where a field is holds 3:1 against every surface it can sit on, in
every theme. The outline is translucent and the browser paints it over the
field's own fill, so the test blends it over each fill a field uses (a new
fill goes into its table) before holding it against each surface.
`border-control` stays for what is not a field (menus, dialogs, cards,
buttons with a label), which keep their quieter edge.
`control-border-contrast.test.mts` checks the values.

Next to a 3:1 outline, an accent edge alone no longer says "focused", so a
field shows focus with the site's 2px ring: `focus-visible:outline-2
focus-visible:outline-offset-2 focus-visible:outline-brand` on the field, or
`has-[:focus-visible]:outline-2 ...` on a frame around its input (whose own
outline is off). A text field keeps that ring after a click: `base.css`
hides rings after a pointer only on what is not a text field. A hover edge
stands down while the field has focus (`hover:not-focus:` or
`hover:not-focus-within:`) wherever it would otherwise win over the focus
edge.

Every focus ring holds 3:1 on every surface in every theme (decided
2026-10-15). Gray's accent, `--brand-blurple`, is under that on gray's
lighter surfaces, and it is the colour most rings name: the shared ring in
`base.css`, `outline-brand`, and `var(--brand-blurple)` in the legacy
sheets. Gray keeps the accent for buttons and fills and draws its rings in
`--brand-blurple-bright`, through one rule in `base.css`: in the base layer
with `!important`, so it outranks the utilities and the unlayered sheets
alike, it recolours the outline of a focused element, of a field's parent
frame (or the form around a `.search-field-hit` label), and of a frame
carrying `focus-within:outline-brand` or
`has-[:focus-visible]:outline-brand`. A legacy frame that wraps its field
deeper than that keeps the accent: ring it with the utility, or name the
bright step. It changes only the colour, so no
outline appears where there was none and the pointer rule still hides a
ring after a click. A ring in another colour (a danger or warning action,
an invalid comment, the Spawnd button) is spared by name; a new one goes
into that list, or `control-border-contrast.test.mts` fails. A new ring is
simplest in `outline-brand-bright`, 3:1 in every theme as it is. A ring
drawn as a box-shadow is not reached by the rule and names the bright step
itself.

A part of a page can take a theme of its own: `data-tone="dark"` or
`data-tone="light"` on an element gives it and everything inside that
theme's colours, whatever the visitor's theme (the profile's backgrounds use
it, so the site's text stays readable over a picture the owner chose; the
profile has no colours of the owner's for text or behind it). The colour
tokens live in a rule of their own in `tokens.css` for this reason, apart
from the measures and layers, which a scoped theme must not declare again. Put `text-fg` on the toned element too: an inherited
colour was resolved against the page's theme. CSS written against the root
(`:root[data-theme="light"] .x`, the `[[data-theme=light]_&]:` variant)
follows the visitor's theme, not the tone, so prefer tokens to theme
variants for anything that may sit inside a toned part. Markdown's `<dark>`
and `<light>` blocks do this: which side shows is a token
(`--md-dark-display`, `--md-light-display`), so a block on a dark profile
picture shows its dark side in the light theme too. Every token the light
rule sets is declared again by the dark-tone rule, and every one gray or
onyx sets by the light rule; `colour-contrast.test.mts` checks both. A
dark-toned part also takes lighter text colours of its own in every theme
(declared after all of them), since it sits over a darkened picture, not
a theme's surface.

Type uses the pixel scale (`text-11`, `text-13`), never `text-xs`/`text-sm`:
those also set a line-height, which the interface never does, so they change
line spacing as a side effect. Anything else the theme has no name for is
written as a variable: `bg-(--overlay-panel-sticky)`, `z-(--layer-popover)`,
`duration-(--motion-quick)`, `shadow-(--shadow-raised)`.

A colour token named like a Tailwind keyword answers to it too: with
`--color-inset` in the theme, `ring-inset` also sets the ring's colour to
the inset well (`--tw-ring-color: var(--color-inset)`, emitted after
`ring-<colour>`), which hid an edition winner's accent ring (2026-10-18).
An inner ring is `inset-ring-<n> inset-ring-<colour>`, never `ring-inset`.

## Variants and merging

`cn()` (`src/shared/utils/utils.ts`) joins classes and resolves conflicts with
tailwind-merge, configured with the theme's scales so `text-12` (a size) and
`text-muted` (a colour) are never mistaken for each other. When a token is added
to the theme, add it there too; `tests/unit/shared/utils/class-merge.test.mts`
fails until you do.

A component with real variants (a tab that fills its row, a bar that wraps)
uses class-variance-authority and exports a function that runs the result
through `cn()`, so a caller's `className` replaces the defaults it conflicts
with. `src/components/ui/tabs.tsx` is the model:

```tsx
<nav className={tabBarClass({ className: "mb-4" })}>
  <Link className={tabClass()} aria-current="page" data-ui>...</Link>
```

Componentise by meaning and behaviour (a tab, a menu, a dialog), not to save
characters: two elements that happen to share four classes are not a
component.

## One standard: the shared pieces

The owner's decisions of 2026-10-16, and the primitives that carry them.
Reach for these before writing a button, a field, a title or an empty
state; an area's own name for one (`settingsButtonClass`, `portalPrimary`)
is a call into the shared one, never a copy.

**Radius tiers.** Two for surfaces, two for what sits in them:

| Radius                    | For                                                                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `rounded-16`              | standalone frames: the sign-in card, the portal's groups, dialogs, a page-level empty state, `IconTile`'s large square                                                                                                         |
| `rounded-12`              | cards and panels inside the app: Settings, the console, profile blocks, game sections, list and library cards, an empty state in a page, the long-form pages' cards, a floating notice (the cookie banner, the install prompt) |
| `rounded-9`               | a row inside a card (`settingsRowClass`)                                                                                                                                                                                       |
| `rounded-8`, `rounded-10` | controls: 8 at the small and middle sizes, 10 at the large one                                                                                                                                                                 |

11, 13 and 14 are retired, and since 2026-10-18 none is left: a card went to
12, a dialog or a standalone frame (the age gate's card, Studio's canvas,
the legacy dialogs and their phone sheets) to 16, and a field to its
control's 10 (the search page's box, the Markdown editor's frame).

**Titles.** Every in-app page title is `pageHeadingClass`
(`components/shared/page-sections.tsx`), 28px on a phone and 30px from 621px
at weight 660, on lines of 32px and then 36px. A page without a banner
(Settings, Moderação, Rascunhos, Conexões, the search page, the developer
portal, Arcade) opens with `PageHeader`: that title, an optional lead
(`pageLeadClass`), and optional actions at the end of the row from 621px.
Its loading state draws `PageHeaderSkeleton`, whose lines are the title's
and the lead's (24px). Every one of them opens at the same top, the page
column's 20px (`pageColumnClass`), with the title's line first in its row
(2026-10-18; at 1440px they ranged from 91 to 102px): the pages under a
profile (Conexões, Os números, a year) take `profileSubpageClass` and
Rascunhos `draftsPageClass` (the same utilities) rather than
`.social-page`, whose 32px top an unlayered rule holds, and the game's
logs the page column itself; Settings top-aligns its title with the
search box beside it, which had pushed the title 4px down; and the
moderation console's row, as tall as its section tabs, starts above the
column's top by what centring the title in it adds, its placeholder in
the same class (`consoleHeaderClass`), so the title does not jump when the
page arrives. A list's page, a tierlist's and an edition of awards, with
their placeholders, open at that top too, in `listDetailPageClass`
(`features/lists/list-detail-classes.ts`, the same utilities) rather than
`.social-page`, which put a list's title at 111px against 90px at 1440px;
an edition's first line is its eyebrow (the year and the kind), its title
under it.
The workspaces' hero (`WorkspaceHero` on the
library, lists, reviews, gallery, wallet and awards) takes the same title,
`heroTitleClass` being `pageHeadingClass` (the owner's decision of
2026-10-18, "resolver tudo que tá errado e inconsistente"; it had a clamp of
its own up to 42px, beside 30px titles on Settings and Arcade). The
profile's own hero keeps its larger name. The long-form editorial pages
(Sobre, Segurança, Marca, Desenvolvedores, Verificação, Qirvox) keep the
display title, `pageTitleClass`. A section inside a page is titled with `sectionTitleClass`
(17px, 18px from 621px, weight 630, an icon before it muted), in a
`sectionRowClass` row whose other end is the "Ver tudo" link
(`sectionLinkClass`).

**Buttons** (`components/ui/button.ts`). `buttonClass({ tone, size })` and
`iconButtonClass({ tone, size })`, plain functions a Server Component can
call too:

| Size | Height                    | Radius, type | For                                                   |
| ---- | ------------------------- | ------------ | ----------------------------------------------------- |
| `sm` | 32px, 40px under a finger | 8px, 11px    | dense rows (the console's)                            |
| `md` | 40px                      | 8px, 12px    | a card's, a panel's or a toolbar's controls (default) |
| `lg` | 44px                      | 10px, 13px   | a dialog's answers, a form's submit, a page's action  |

An icon button is square at the same heights, and grows under a finger (`sm`
to 40px, `md` to 44px). Tones: `primary` (the accent fill, for the one
action a view exists for), `neutral` (raised, the control edge, hovering to
`border-line-strong` and the hover fill; one neutral hover everywhere, where
Settings used to hover to the accent), `quiet` (no edge or fill until
hovered: the partner of a pair, what only adjusts the view) and `danger` (a
tinted fill, `bg-danger/10` hovering to `/20`, its ring in the danger
colour). The moderation console keeps two tones of its own over these
(`consoleButtonClass`): a tinted accent step, and its danger as an outline,
since there a removal is one decision among several and never the loudest.
`settings*ButtonClass`, `consoleButtonClass`, `dialogActionClass`,
`dialogCloseClass`, the portal's `portalPrimary`, `portalSecondary` and
`portalDanger`, and the long-form pages' `primaryActionClass` and
`secondaryActionClass` are thin calls into these.

**Fields** (`components/ui/field.ts`). `fieldClass({ size })` for a text
field or a textarea, `md` 40px in a toolbar or filter row and `lg` 44px in
a form (the default), filled with `--field-fill` (`bg-(--field-fill)`) with
the 3:1 `border-field`, focus drawn by one ring, `outline-brand-bright` with
`outline-solid`. The fill is the inset well in the dark themes and white in
light (2026-10-18): light's grey well was the look of its disabled
controls, so a text box, a select and the code cells read as switched off.
A disabled field takes the well back as well as fading, and light's outline
went from 55% to 58% to hold 3:1 over white on a hovered row. A field
written in an area's own classes moves onto the token when it is touched,
as do the choice cards that draw a radio's options; such a field that can
be disabled takes `disabled:bg-inset` with it (a legacy rule, its own
`:disabled` rule). A choice card (`settingsChoiceClass`) is edged in
`--choice-border`: the quiet card edge in the dark themes, where its fill is
darker than the card around it, and the field's outline in light, where a
white box on a white card has nothing else to show it. The chosen card's
edge is `--choice-border-checked`, the strongest edge in its row in every
theme: the accent at 45% in the dark themes, and in light the bright step,
solid, since the accent at 45% was fainter than the outline of the cards
not chosen. The appearance tab's tiles (a theme's miniature, a font's
sample) are choice cards drawn as the rows are, on `--field-fill` with
these edges and the rows' 9px corner (2026-10-18: they had been raised
over the card in the dark themes, beside the sunken choices of Privacidade
and Preferências, and at 10px). A group of choices lays out with no option
alone on a row: all in one row once each fits, one per row before that,
or an even split (Privacidade's three-option groups through
`settingsChoiceGridClass`, which their placeholder shares; Aparência's five
fonts go three over two below 732px, and its themes pair up under
Automático from 570px).
`--choice-tile-fill` is a tile raised out of what holds it, the raised
step in the dark themes and white in light: the library's view switch
(grid or list) draws its chosen segment on it, over its inset track, and
the share dialog's two answers are tiles on it, inside the field's outline
in light, where the neutral button's grey had them greyer than the faded,
unavailable one. The view switch's segment carries the accent icon and a
soft shadow, never an accent
ring, which reads as focus (2026-10-18): on the panel colour the segment
had been fainter against the track in the dark themes than before, and the
fill holds each theme's earlier contrast (dark 1.14:1, gray 1.36:1, onyx
1.11:1) while light goes from 1.06:1 to 1.23:1. The height is a
minimum, so a textarea still grows from the base style. `fieldLabelClass` is
the label around a field, semibold; the field states its own weight (400),
as does each size of the select trigger, because base.css gives inputs and
buttons `font: inherit`. `selectTriggerClass({ size })` draws a select's
trigger as a field (`md`, a toolbar's, by default), with what it chooses
named inside it before the value (`selectTriggerLabelClass`), so a row of
them reads on a phone without a label over each. `FilterSelect`
(`components/shared/filter-select.tsx`) is that trigger in a workspace's
filter row, and every `.editor-select-trigger` (the composers', the dialogs'
and `VisibilitySelect`) is it at `md`, full width, with `data-ui`; the class
stays only as the specs' hook, and no stylesheet may name it, not even from
inside a row (`select-triggers.test.mts`): an unlayered row rule beat the
trigger's own height and width. A row that wants another size passes it as
classes (`VisibilitySelect`'s `className`, the copies toolbar's pickers, the
awards form's 42px selects).

**Choice controls** (`components/ui/switch.tsx`, `checkbox.tsx`,
`radio-group.tsx`, `toggle.tsx`). Their look is utilities in the component,
exported as class strings (`switchClass`, `checkboxClass`, `radioItemClass`,
`toggleClass`), and each carries `data-ui`. `ui-switch`, `ui-checkbox`,
`ui-radio-item`, `ui-toggle` and their parts are hooks for the specs only: no
stylesheet may name them (`choice-controls.test.mts`), since an unlayered
rule would take the look back from the component and from its caller's
classes. The create-list dialog's format cards, the last to draw on the
radio item from a sheet, are utilities on the item now.
Every state holds 3:1 against what it sits on, in all four themes
(the owner's rule of 2026-10-16, after the light theme's switch off showed a
white thumb on a pale track):

- off or empty, a switch's track and a checkbox are fields inside
  `border-field`. The empty checkbox is filled as a text field is
  (`--field-fill`: the inset well in the dark themes, white in light, and
  the well again when disabled), since in light the well beside the white
  fields read as switched off (2026-10-18). The switch's track off keeps
  the inset well in every theme, the grey an off switch has everywhere,
  and its thumb is the muted text colour, never white;
- on or ticked, the accent fill edged in `border-brand-bright` (the accent
  alone is under 3:1 on gray's lighter surfaces), with a white thumb or tick;
- a toggle at rest is a quiet outline, as a button with a label may be, and
  pressed takes the accent's wash and the `border-brand-bright` edge.

A radio item has no look of its own: its group draws the options, on the item
itself or on a box inside it, and a caller's utilities reach the item.

**Small labels.** `eyebrowClass` (`components/ui/eyebrow.ts`) is the small
heading in capitals over a value, Settings' fact-card label; a short state
beside a name is `statusPillClass`. A count beside a tab's or an option's
label is `tabCountClass`, the accent's fill; given `count` and it is 0, the
badge is quiet (the muted text on the hover grey) and stays, since an empty
tab is worth knowing about but not as loud as a full one.

**Empty states** (`components/shared/empty-state.tsx`). `EmptyState` with
`variant="page"` when the empty thing is the page's whole content: a dashed
`border-line-strong` frame at 16px, `IconTile` large, a 17px title, a 14px
sentence and at most one action. `variant="inline"` inside a card or panel:
a dashed box at 12px with a line or two of muted text, which the console
also uses as a class on its own paragraphs (`consoleEmptyClass` is
`emptyStateClass({ variant: "inline" })`), as Settings does for an empty
list in a card (`settingsEmptyClass`: no one blocked, no request, no
passkey, no Arcade game, no game an import could validate, Twitch or Steam
not connected with its button under the line), where
it had drawn a raised row, an inset band with a lock and one without.

**Avatars** (`components/shared/avatar.tsx`). `Avatar` is always a circle,
the workspace heroes included, at one of five sizes (`xs` 18, `sm` 24, `md`
32, `lg` 40, `xl` 64px; `className` for a size between them). The picture is
`next/image` at an explicit CSS size, cropped to the circle, so a photo in
any proportion fills it; with no picture it shows `avatarInitial`. It is
hidden from screen readers beside the name it belongs to, and named by
`label` where it stands alone.

**Workspaces** (`components/shared/workspace-hero.tsx`). The pages of
somebody's own things (Biblioteca, Listas, Avaliações, Galeria, Carteira,
Premiações) are one frame (`workspacePageClass`), one hero (`WorkspaceHero`,
waiting as `WorkspaceHeroSkeleton` in the same classes) and one body
(`workspaceBodyClass`). The hero is a banner hero: the owner's banner under a
scrim, the round `Avatar` beside the title and its sentence, the owner's
action under them, and the frosted counters (`WorkspaceHeroStats`), with the
library's "who can see it" with them through `side`. On a phone it is as
tall as what it holds at every width, banner or not, and opens 20px under
the header, where a `PageHeader` page's title is; from 1024px the counters
sit beside the words, both from the top, and from 1280px the library's
"who can see it" beside its counters rather than over them (2026-10-18;
stacked, the column left a 110px blank under the words at 1440px, and side
by side at 1024px it squeezed the words to 200px), in the hero and its
placeholder alike (`heroAsideClass`). From 621px the avatar starts at the
title's top (`heroIdentityClass`), so it sits at one height on every
workspace whatever the sentence under the title takes; on a phone it is
centred on the words. It had a 344px minimum from 621px,
which without a banner left a 150px empty band over the title; the page's
loading state cannot know whether there is a banner, so the hero has one
height either way. The title says whose the page is the same way
everywhere: "Sua biblioteca", "Suas listas", "Suas avaliações" (one line) to
the owner, "Biblioteca de {name}" (a `NamedTitle`, two lines on a phone, one
from 621px, cut with an ellipsis when the name is long) to anybody else, and
the page's loading state draws the same for each (`useOwnPageSkeleton`). A
filter row on these pages, the awards' included, is `FilterSelect`, what it
filters named inside the trigger and kept on a phone. A shelf's search and
filters sit in one bordered panel under its tabs (2026-10-18), all four
shelves (the gallery's, the library's, the lists' and the awards') through
`collectionToolbarClass` (`lists/collection-toolbar-classes.ts`, with
`CollectionSearch` in `lists/components/collection-toolbar.tsx`), at 12px
corners, 9px in on a phone and 12px from 621px, with one 8px gap between
every control. Below 1024px the search takes a row and the selects the row
under it, each select a row of its own on a phone (the library's view
switch too, its halves across the row); from 1024px the selects sit on the
search's row, centred on it, while they fit. The search box's button is
`SearchSubmit` at its own 34px, the 4px around it, as in every search box.
The awards' heading sits 28px under the panel (22px on a phone) and 14px
over its cards, as the gallery's does. A
list card's picture is one frame whatever the list is
(`listPreviewFrameClass`, in `list-preview-card.tsx`): a bordered panel the
card's width at 5:2, never under 104px, with 7px under it, which a
collection's fan (five covers as tall as the panel, spread across its
width) and a tierlist's or an edition's board (`ListPreviewBoard`) both
fill, so cards side by side keep one frame and their titles on one line.
The 104px is a phone's: at 5:2 a card two to a row had a 67px board with
covers of 12 by 16px.

**Card captions.** Every card previewed by a picture wears the list card's
caption (decided 2026-10-20), from one place, `components/shared/card-caption.tsx`:
the list and award cards, and every shot or clip that is a card (the
Galeria's grid, the home's community gallery, a profile's gallery block).
Under the picture, 11px down (7px under the frame and the card's 4px gap),
4px between lines: the title, 13.5px at 620 on one line (`cardTitleClass`,
two on the home's popular lists); the byline (`.list-preview-owner`) only
where the card can be somebody else's (a list or an award given its
author, the home's community gallery; never on a Galeria or a profile's
gallery block, where every item is the page owner's); one row of facts at 10.5px
(`cardFactsClass`), who sees it first where the reader is the owner (the
mark of the visibility control and its word), then the card's own facts
(a shot's or a clip's time), the likes and the replies last, always shown,
the reader's own like in the liked colour with its heart filled
(`cardCountClass`). A list's or an award's facts wrap; a shot's or a
clip's stay on one line (`cardFactsLineClass`), because their grids and
placeholders count one: the time gives way first with an ellipsis
(`cardFactTimeClass`), then the word of who sees it
(`CardVisibilityFact` with `line`), and the counts and the marks are never
cut. Then the words, 11.5px, two lines at most, 2px under the facts
(`cardNoteClass`). The media tiles used to set their name, their
words and a row of when and how many apart, each with a size and a gap of
its own. Placeholders draw the same lines at their heights
(`CardCaptionSkeleton`).

**Gutters.** Every page's side margin is `pageColumnClass`'s: 12px on a
phone, 24px from 621px, 32px from 1024px. The workspace body, the hero's
content, and the legacy `.social-page` and `.profile-page` (with
`--profile-page-gutter`, which the Studio's frame reads through
`pageGutter`) use the same steps, so the left edge stays put between pages.
Every tab bar sits on that gutter too (2026-10-18): the game's, Conexões'
and Rascunhos', and their placeholders, hung 2px past it on a phone
(`max-sm:-mx-0.5`). A row that scrolls sideways and needs room for its
first tab's focus ring pads inside by as much as it reaches out (the
library's shelves, `max-sm:-mx-0.5 max-sm:px-0.5`), so its tabs still start
on the gutter.

## When a stylesheet is still right

Keep CSS for what CSS does better, and say why in a comment:

- tokens, themes, reset and base (`src/styles`);
- keyframes and animations too intricate for a utility;
- third-party DOM: fumadocs, CodeMirror, Base UI internals, the image cropper;
- pseudo-elements and selectors that would read worse as arbitrary variants;
- scrollbars and browser-specific behaviour;
- media features other than width: `prefers-reduced-motion`, `hover`,
  `pointer`, `print`.

No new feature stylesheet, and nothing new in `globals.css`. `@apply` is not a
way to keep the old CSS: utilities belong next to the markup.

## Spoilers and sensitive pictures

One pattern, in `components/shared` (decided 2026-10-16). Each kind of
covered content has one component; a new place that hides something uses one
of them instead of drawing a sixth look.

| What is covered                                                          | Component                                                      |
| ------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Whole content: a review's body, a session's note and pictures, a comment | `SpoilerCover` (`kind` picks the title)                        |
| A picture the viewer has to ask for                                      | `SensitiveCover`, the heavier sibling (a panel, not a row)     |
| A picture in a grid, a strip, a feed or a text                           | `SpoilerVeil` over the picture blurred by `veiledPictureClass` |
| A few words, `\|\|texto\|\|`, in Markdown and in comments                | `SpoilerMark`                                                  |
| The author's mark in a composer or an edit dialog                        | `SpoilerFlagField` (`SensitiveFlagField` for the other mark)   |

- **Covers** (`CoverDisclosure`) are native details/summary: server-rendered,
  working before hydration, the expanded state free for a screen reader.
  Closed, a row says what is behind it ("Esta avaliação contém spoilers")
  and how to open it for the pointer in hand ("Toque"/"Clique para
  revelar"); open, it shrinks to "Ocultar spoilers", which closes it again.
  Its open look keys on its own details (`[details[open]>&]:`), never on an
  open ancestor. The spoiler row's dashed edge is the controls' 3:1 outline
  (`border-field`, hovering to `border-field-hover`) in every theme; the
  strong line colour all but vanished in dark and onyx. Its 11px words (the
  hint and the open row) are `text-dim`, which holds 4.5:1 on every surface
  in all four themes (`spoiler-legibility.test.mts`); they moved there when
  `text-muted` was 3.3:1 in onyx, and stay, since the hint is the row's
  instruction.
- **The warning tone** (`text-warning`, `bg-warning/10`) is the spoiler
  accent: the cover's icon tile, the switch row's tile, the revealed mark's
  trace and the moderation console's "Marcado como spoiler".
- **The inline mark** is a fine diagonal hatch in `--field-border` (3:1 in
  every theme) on a surface pill, with the same padding hidden and revealed so
  nothing reflows. Hidden it is a button named "Revelar spoiler"; revealing is
  one way, drops the role and the Tab stop, and leaves a faint warning trace.
  Its focus ring is drawn on the inside edge of the box
  (`-outline-offset-2`): the mark is a space away from the words beside it,
  and a ring outside it ran into them.
  In Markdown a spoiler is covered line by line, since any line can start a
  list item, a quote or a heading that would end a single mark and leave the
  rest in the clear; the lines share a group, and revealing one reveals the
  whole spoiler. A fenced block inside a spoiler is covered the same way, one
  line of inline code per line (a code block cannot sit inside a mark), and
  a spoiler that opens inside a quote keeps the quote's markers outside its
  marks. HTML the author types in a spoiler stays HTML only when it is inline
  (the phrasing the sanitize schemas allow) and closes on its line; anything
  else (a `<div>`, a table, a closing tag for something opened before the
  pipes, a raw `<a>`, which inside a link closes it) would end the mark, so it
  is written as text under it. Markdown links in a spoiler stay links, and a
  `<!-- comment -->` is dropped as anywhere else. The marks are built before
  the HTML is parsed: cut where emphasis, a link or a table cell crosses a
  `||`, and given back by code that took their tags in as text (a block
  indented by four spaces, a tilde fence), so nothing between the pipes is
  drawn uncovered. Code spans are read as Markdown reads them, across a line
  break but not a blank line, so a span that opens before a `||` and closes
  after it makes those pipes code, in the editor and on the page alike.
  Comments are plain text: their `||` marks hold words only. The editor
  highlights exactly what the renderer covers (`markdown/spoiler-syntax.ts`).
- **The veil** is black and white over artwork (a scrim and a pill), never the
  theme's tokens, whose "white" is near-black in light. On a shot's own
  page (decided 2026-10-16) a spoiler is not a cover row: the picture keeps
  its place and shape, blurred under a veil that also says what it covers and
  how to reveal it (`SpoilerVeil` with `title`, on a darker scrim so those
  words read over any picture), so a reveal moves nothing, and "Ocultar
  spoilers" over the picture covers it again. A clip's page does the same
  with its poster in the player's 16:9 frame, the player taking its place
  once revealed, and behind a sensitive clip's cover there is no player at
  all (nothing is fetched) until the cover is opened. A covered item's
  description is where a plain item's is, in the card under the game,
  and is neither drawn nor read out until the picture (or a sensitive
  item's cover) is revealed; it goes again when it is covered
  (`ShotRevealScope`, decided 2026-10-17, so the page has one layout).
- **One ask.** When a picture is both a spoiler and sensitive, the sensitive
  cover (or the veil's sensitive wording) is the only one, and says the
  spoilers too ("Também contém spoilers").
- **Nothing is remembered** and there is no "always show spoilers" setting:
  every page load starts covered. A spoiler review's title stays visible, so
  the review composer's hint asks authors to keep spoilers out of it.

| Words                 | pt-BR                           | en                             | es                                |
| --------------------- | ------------------------------- | ------------------------------ | --------------------------------- |
| Cover title (review)  | Esta avaliação contém spoilers  | This review contains spoilers  | Esta reseña contiene spoilers     |
| Cover title (session) | Esta sessão contém spoilers     | This session contains spoilers | Esta sesión contiene spoilers     |
| Cover title (comment) | Este comentário contém spoilers | This comment contains spoilers | Este comentario contiene spoilers |
| Cover title (images)  | Imagens com spoilers            | Spoiler images                 | Imágenes con spoilers             |
| Cover title (shot)    | Este shot contém spoilers       | This shot contains spoilers    | Este shot contiene spoilers       |
| Cover title (clip)    | Este clip contém spoilers       | This clip contains spoilers    | Este clip contiene spoilers       |
| Cover hint            | Toque / Clique para revelar     | Tap / Click to reveal          | Toca / Haz clic para revelar      |
| Open row              | Ocultar spoilers                | Hide spoilers                  | Ocultar spoilers                  |
| Inline mark           | Revelar spoiler                 | Reveal spoiler                 | Revelar spoiler                   |
| Spoiler image         | Revelar imagem com spoiler      | Reveal spoiler image           | Revelar imagen con spoiler        |
| Veil pill             | Spoiler / Conteúdo sensível     | Spoiler / Sensitive content    | Spoiler / Contenido sensible      |
| Author switch         | Contém spoilers                 | Contains spoilers              | Contiene spoilers                 |

## Motion

**Pages never fade or rise in.** The owner's rule (2026-10-14): a page that
animates while it renders looks like the page flickering, so only the
elements on a page may move, never the page.

- No entrance animation when a page renders or is navigated to: none on a
  page wrapper, a route key, a hero, a panel, a section, or a card grid on its
  first paint, and no `template.tsx` transitions.
- What may still move:
  - elements that appear through interaction: dialogs, menus, popovers,
    drawers, toasts, tooltips, press and hover states, a confirm check, a
    section the reader folds;
  - skeleton pulses (`skeleton-block`);
  - spinners and progress bars;
  - a newly added item, arriving in a list already on screen;
  - the splash screen.
- The question that tells the two apart: **does it run because the page
  rendered** (or part of its first content did, or it was navigated to)? Then
  it goes. If it runs because the person did something, or because something
  arrived live after the page was shown, it may stay, and it still honours
  reduced motion (the site's switch and the OS setting).

`tests/unit/shared/ui/no-page-entrance-animation.test.mts` guards the rule:
it fails when a route renders through a `template.tsx`, when anything keyed
on the address animates, when a removed page entrance comes back (by its
keyframe's name or on its selector), when a keyframe outlives its last use,
and when a component painted with the page starts from transparent. Keep it
green; never loosen it to let an entrance through.

## Layers: why a utility sometimes does nothing

Tailwind's utilities are in `@layer utilities`, and **unlayered CSS beats every
layer whatever its specificity**. Reset and base are in `@layer base`; shared
semantic classes that remain (`.skeleton-block`) are in `@layer components`.
Feature stylesheets are still unlayered, so a utility on an element that some
feature rule also matches loses silently. When migrating an element, remove
every rule that matches it, including descendant rules elsewhere
(`node scripts/maintenance/css-audit.mjs --for <folder>` lists them).

There is one Tailwind build. fumadocs (the docs and legal frame) is compiled
by it, from `fumadocs-ui/css/neutral.css` and `preset.css` in `globals.css`,
not loaded as its own precompiled `style.css`. Two builds on one page each
carry their own `.grid` or `.px-3`, and whichever sheet loads later wins over
the other's variants, in both directions: layering one under the other only
moves the breakage. Don't add a second precompiled Tailwind sheet.

The root, the body and fumadocs's background (`--color-fd-background`) are
the canvas the app's shell paints (`--console-canvas`), so a page drawn
without the shell, the docs and the 404 for an address no route has, is
the site's colour (2026-10-18; they were `--console-black`, in light a grey
step darker than every other page). `bg-page` keeps that darker tone for
what is drawn over the whole screen on purpose: the editors' and the
player's frames, the splash, the picture viewer.

fumadocs's surfaces, `--color-fd-card` and `--color-fd-secondary` (a code
block, a callout, a prose table, the search button), are the panel and
their text the site's (2026-10-18), so a code block sits on the page as the
app's cards do; fumadocs' neutral greys were a shade darker than the light
canvas. A block inside a card (an endpoint's example) takes the inset well,
as Markdown's code does, without fumadocs' block shadow (`shadow-none`). The
reference's tables are utilities (`tables.tsx`): prose's table rules tie
with a single utility and come later, so the margin is set from inside prose
(`[.prose_&]:my-0`), and the head belongs to the frame (no corners or edge
of the table's own, head cells `bg-raised`, clipped by the frame's 12px
corners). An endpoint's parameters stack per parameter below a
480px frame, each part naming its table role (`table`, `row`,
`columnheader`, `cell`), since WebKit drops a table's semantics once CSS
draws it as a block or a flex row. `theme-bridge.tsx` gives fumadocs its
`dark` class in every dark-toned theme, gray included.

`globals.css` and `profile.css` (imported right after it by the locale
layout) reach the browser as two files, and the bundlers link them in
opposite orders: webpack put `profile.css` first, Turbopack puts it last. A
rule in one and a rule of the same specificity in the other, on one element
and one property, therefore has no fixed winner. Found when the build moved
to Turbopack (2026-10-17): the comments under a post came out 20px lower
(`.content-comments` against `.profile-comments`), the level ring beside a
profile name smaller, and the level dialog's title, a pending follow request
and the minerals note field changed look. Each was fixed to what webpack
showed, the reviewed look, by moving the property to a utility or deleting
the losing declaration; `stylesheet-order.test.mts` keeps the two files from
tying again. The route stylesheets (awards, catalog, publisher, developers,
legal) are linked after both on every bundler, so a tie with them always
resolves the same way. Don't add a rule to `profile.css` for something a
global sheet already styles; put the difference in the markup.

Migrated interactive elements carry `data-ui`. The legacy global rules in
`src/styles/controls.css` (hover outlines, link colours, transitions) skip
anything with `data-ui`, so a migrated control owns its states. When nothing is
left without `data-ui`, that file goes.

## Checking a change

- `npm run typecheck`, `npm run lint`, `npm run test:unit`.
- `tests/e2e/responsive-overflow.spec.ts`: every main page at nine widths and
  two landscape phones, failing on any horizontal scroll and naming the element
  that causes it. Fix the cause; never hide it with `overflow-x-hidden` on the
  body.
- `tests/e2e/visual-regression.spec.ts` (with `VISUAL=1`): pixel diffs of the
  main pages at 390, 768 and 1440 against a baseline taken before the change.
  A styling refactor should leave it unchanged; anything it reports is either
  intended or a regression.
- `node scripts/maintenance/css-audit.mjs`: how much is still stylesheet, how
  much is utilities, and which stylesheet classes nothing uses.

## Migration status

Done: foundation (tokens in the theme, reset and base layered, `cn()` with the
theme's scales), tabs (`components/ui/tabs.tsx`, every tab bar on the site),
menus (`components/ui/dropdown-menu.tsx` styles every panel, row, separator
and label by default; rows take a `tone` and are 44px on touch screens), the
sidebar and the phone's drawer (`components/layout`).

Dialogs: `components/ui/dialog.tsx` stays unstyled, because forty callers
pass their own classes and a default would restyle all of them. The site's
skin is opt-in from `components/ui/dialog-skin.ts` (plain functions, so a
Server Component can call them): `dialogBackdropClass()`,
`dialogPopupClass({ size, tone, inset })` (a bottom sheet with the safe-area
inset on a phone, a centred card at 16px from 621px; `tone: "danger"` for
confirmations that destroy), the header, title, description, close, mark,
footer and `dialogActionClass({ tone })`. Use it for any dialog being
migrated instead of writing another skin. `inset: "flush"` drops the popup's
padding for an editor whose parts carry their own inset, between
`dialogHeaderBarClass` and `dialogFooterBarClass` (the header and the footer
as bars with a divider; the footer bar keeps the home indicator's inset on a
phone). A dialog's width is a utility on the popup (`sm:w-[...]`), never a
stylesheet rule: an unlayered width beats the sheet's and pins it to the
left edge, which happened three times. The root keeps a classic
scrollbar's room (`scrollbar-gutter: stable`), so a modal that hides the
bar does not shift the page; a fixed backdrop stops where that strip
starts, so while `dialogBackdropClass()` is in the page it tints the root
too (`[html:has(&)]:`), to the canvas under its own veil, and the strip
no longer stays bright at the window's right edge (2026-10-18). A panel
against the window's right edge takes the strip as its own surface
(`bg-panel`), since the strip is beside it rather than beside the veil:
the search filters' drawer passes `dialogBackdropClass(className,
"drawer")`, the panel's colour from 621px and the veil's under a phone's
bottom sheet; a moderation case, the whole window on a phone and a panel
on a tablet, passes `"panel"`, the panel's colour at every width. Every
other modal backdrop does the same through `rootVeilClass(veil)`, in the
same module, beside its own class: the picture viewer's (black at 90%),
the phone's drawer and the notifications' (`--overlay-scrim`, whose canvas
under it is the token `--overlay-scrim-root`, theme by theme), the cookie
and cover dialogs', the phone's search, and the verified badge's frame
and the tier list's dialogs, each tinting the root to the canvas under its
own darkness. Only the root's colour changes, so the page does not move. A
backdrop in a new colour adds its veil there. The editors' and the
player's frames drop the gutter, so their own backdrops need none.

On the skin (2026-10-16): Settings', the moderation console's, the portal's
and Arcade's dialogs, sharing and a list's members, the comment wall's
notice and block question, making a list, the awards' five, and the
editors. The editors (a review and the game's studio, a journey and its
days, a copy, a list's settings, note, collaborators and folders, adding to
a list, closing a session, sending minerals) open on `editorDialogClass()`
(`components/shared/editor-dialog-class.ts`: flush, the frame never
scrolling) under `EditorDialogHeader` (`components/shared/
editor-dialog.tsx`). Their bodies are still `.social-editor-form`, from
`lists/styles/editor-controls.css`, scoped under `social-editor-dialog`,
which stays on the popup as a hook for the specs and those rules only, as
`review-studio-dialog`, `journey-details-dialog`, `play-close-dialog`,
`game-copy-dialog` and `list-folders-dialog` do. The review studio's popup is
`reviewStudioDialogClass` (`features/reviews/review-studio-dialog.ts`), of a
definite height on a phone. Studio keeps its own centred `dialogClass` on its
editor surface, at 16px. Short states beside a name ("Ativa", "esta sessão")
use `statusPillClass({ tone })` from `components/ui/status-pill.ts`.

A dialog still off the skin stacks on the same layer as the skin, or one
that opens from inside an editor opens behind it: the image check's dialog
(`.verified-dialog`, the verified badge's frame, which the level dialogs
share too) kept 110 and 111 when the editors moved to the dialog layer, and
the editor, inert under a modal nobody could see, took no click. That frame
takes `z-(--layer-dialog-backdrop)` and `z-(--layer-dialog)` as utilities on
each dialog, and its stylesheet rule holds no z-index, which would beat them.
Of two dialogs on one layer, the one opened later is drawn on top.

The modals still drawn by their own stylesheets (the phone's menu, the
notifications, the phone's search, the cover picker, the cookie settings)
are on the sheet layer, `--layer-sheet-backdrop` and `--layer-sheet`,
between the toasts and the dialogs. They were at 60 to 91, under the toast
layer, so the gallery's upload tray, the XP card and the cookie notice were
drawn over the open phone menu, outside it for a screen reader and still
taking clicks. Over the toasts, as every modal is; under the dialogs,
because a dialog opens over some of them (the accounts sheet from the menu's
account row, a notification's detail over the notifications) and its veil has to
cover them (`shell-overlaps.test.mts`).

Settings: the page frame, tab row and most tabs and dialogs are utilities;
the Profile tab's forms still wear stylesheet classes. The Backloggd import
is a `SettingsCard` like the rest, so `features/settings/styles/settings.css`
is gone, and the onboarding library page draws the card without any
stylesheet. The image crop dialog is on the dialog skin with a definite height
(its stage is a size container); `profile.css` keeps only the two rules that
size react-image-crop's own elements, because that library's stylesheet is
unlayered. `UnsavedChangesGuard` and the follow button's "Desfazer conexão
recente?" question are on the skin too.
Every card is `SettingsCard` from `features/settings/components/
settings-card.tsx` (the Preferences card: the shared `IconTile`, a bold title,
a divider under the header; the Profile tab's layout card included), with
`SettingsSwitchRow`, `ChoiceDot` and the
`settings*Class` strings for rows, buttons, errors and results. A card opens
a body only for children that render (`[false, false]` is no body), and a
card's result line is `SettingsResult`: one `role="status"` element that is
always in the page and visually hidden while empty, never a hidden live
region beside a visible copy, which a screen reader read twice. A radio
item (`settingsChoiceItemClass`, carrying `group` so `ChoiceDot` reads its
state) holds a box that draws the option (`settingsChoiceClass`). That box
began as a way round an unlayered rule on the radio, gone since 2026-10-16;
it stays because the appearance tab's cards draw a box of their own in the
same item. Opened tabs stay mounted and hidden rather than
unmounted, so a draft survives a tab switch; a panel with unsaved edits marks
its tab by calling `useSettingsTabDirty(dirty)` (`features/settings/
components/settings-tab-state.tsx`). Card headings carry ids
(`security-sessions-title`), listed in `features/settings/
settings-search-index.ts`, which are both the search's targets and links
(`?tab=security#security-sessions-title`).

Page headers, empty states and avatars (2026-10-16): Settings, Rascunhos,
Conexões, the developer portal's home, apps and app pages, the Arcade
directory and the search page open with `PageHeader`, and their
`loading.tsx` draw `PageHeaderSkeleton` or the same lines (the portal's
`portalTitle` and `portalLead` are `pageHeadingClass` and `pageLeadClass`,
so `ArcadeHeading` and its skeleton follow). The portal's page area is
`pageColumnClass` (2026-10-18), its gutters and top the app's, and the apps
page's "Novo aplicativo" is the page's 44px `primaryActionClass` while the
portal's other controls stay `portalPrimary` (40px). The moderation console keeps
its own title row, where the sections sit beside the title from `lg`, and
its title reads `pageHeadingClass`. The search page's top is `SearchHero`
(`features/catalog/components/search-hero.tsx`, its placeholder
`SearchHeroSkeleton`): `PageHeader` over the scope's search box in a panel
at 12px. `social-empty`, `lists-empty`, `library-empty`,
`profile-subpage-empty`, `catalog-results-empty`, `entity-results-empty`
and `awards-empty` are gone: those pages draw `EmptyState` (the page
variant; the awards pickers' lines take the inline one through
`emptyStateClass`), and the specs find the state by its heading. An app page
whose app is not the reader's (the portal's and Arcade's) is `AppNotFound`
in `app-screen.tsx`, the page variant drawn with its own h1, since its
title is the page's. `CommentAvatar`, the list collaborators and the
console's parties draw `Avatar`; `PartyAvatar`, `PersonAvatar`,
`.profile-comment-avatar` and `.list-person-avatar` are gone. The Arcade
directory's cards and the store page's panels are at 12px, the store page's
card titles are `sectionTitleClass`, and the directory's search is the
shared search box (44px, the field outline, the clear link and
`SearchSubmit` inside it), as on the Galeria and the lists. So is the search
on the 404 for an address no route has (2026-10-18), whose own
`.status-screen-search` rules, a field and a separate button that stacked
on a phone, are gone.

Provider marks: Google, Discord, Twitch and Steam are drawn from one module,
`components/shared/provider-icons.tsx`, by the login page, "Como você entra"
and Conexões in Settings, the profile's links and its live and Steam cards.
Google is the four-colour mark; the others are the Simple Icons paths. They
take `size` like a Lucide icon, so `IconTile` and `SettingsCard` hold them,
and their colours come from the module's `providerMarkClass` (the mark over
a neutral surface) and `providerTileClass` (a brand fill under a white mark).
Steam's navy fill keeps a 1px edge inside it in the `control` colour
(`inset-ring`, so its button stays Twitch's size): on the dark themes' cards
the navy alone was about 1.3:1. No file draws these four from react-icons; a unit test in
`tests/unit/features/settings/account-security.test.mts` holds that.

Moderation: the console, its dialogs (on the dialog skin), the suspension
screen and the shared `ReportDialog` (`components/shared/report-dialog.tsx`)
are utilities; console controls share `features/moderation/components/
console-classes.ts` (`consoleButtonClass` with a `solid` tone for the one
decision a view exists for and a `danger` outline for what takes something
away, never the loudest control; `consolePanelClass`,
`consoleIconButtonClass`). The console is split by view under
`moderation-console.tsx` (`queue-view.tsx`, `account-panel.tsx`,
`audit-log.tsx`), and its placeholders are shared with the route's
`loading.tsx` (`console-skeletons.tsx`, `consolePageClass`,
`consoleFrameClass`), so the two
cannot drift. The fourth view, `arcade` (the review queue, the published
games and, for admins, who may publish and review), lives with its feature in
`src/features/arcade/components/moderation/`, its controls on the same
console classes; `console-skeletons.tsx` draws its placeholder from that
folder's `arcade-skeletons.tsx`. From `lg` the queue is two panes as tall as the window
(`lg:h-[calc(100dvh-6.75rem)]`, never under 860px since 2026-10-19, so the
panes keep about 600px on a short window and the page scrolls instead) that
scroll on their own, the list of cases
beside the open case, with the filter bar across both; below `lg` the case
opens in a sheet (`case-sheet.tsx`: the whole screen on a phone, a panel from
the right on a tablet, closed with its X, never a back button), and on a phone
the filters wait behind one "Filtros" button. Whether the case has a pane is
`useWideConsole`, a media query read with `useSyncExternalStore` (the server
draws the wide layout). The list's rows go from two lines to aligned columns
by a container query (`@container/list`, `@2xl/list:`), so one row reads in
the narrow pane and across a tablet. The overview's tiles are three lines at
every width (label, number, and under it what the number counts), with the
third line kept empty where there is nothing to say, so a unit never fights
the number for a narrow tile and the skeleton keeps one height. Red is for
critical cases and for what destroys: the priority mark is three bars, a red
stop sign only for critical, and a unit test holds the console to the tokens
(no hex colour, no `bg-black/`, no bracketed font weight). Controls are 40px
under a coarse
pointer (`pointer-coarse:`). The shared `SensitiveCover` says "Clique para
mostrar" on a fine pointer and "Toque para mostrar" otherwise
(`pointer-fine:`). `StaffRemove` is utilities
(`staffRemoveClass({ compact, overlay })`, with an over-a-picture corner
variant); `.staff-remove-action` and `data-armed` remain only as hooks for the
e2e specs.

Sign-in and sign-up (2026-10-16): every step wears the login page's look.
Its strings live in `features/auth/components/auth-ui.ts`, mapped onto the
primitives: the card (`authCardClass`, an outline at 16px), the title
(`authTitleClass`), the fields (`fieldClass` at its form size, with
`authAffixedFieldClass` and `authAffixClass` for the username's "@" and the
birth date's calendar, which sit over a field that rings itself), the
submit (`buttonClass` large, primary, the card's width), the error and
success boxes and the inline link. The steps that stand alone (choosing a
username, the birth date, a new password) draw that card in `AuthStepFrame`
and wait in `AuthStepSkeleton` (`auth-step-frame.tsx`), so a route and its
`loading.tsx` cannot drift; the two onboarding steps share
`OnboardingSteps`. The login's "usado por último" is
`statusPillClass({ tone: "brand" })`, as Settings shows the same words.
`features/auth/styles/access.css` keeps only shared rules (the spinner and
the modal keyframes other sheets name): `.login-shell`, `.login-panel`,
`.auth-form`, `.auth-primary`, `.username-input`, `.field-*`, `.auth-error`
and their copies in other sheets are gone, and the onboarding library's
column and the home page's empty-library prompt are utilities in their own
components. The suspension screen's actions and labels are `buttonClass`
and `eyebrowClass`.

Sign-in's second factor: the code step (`/auth/mfa`) is utilities, and
`features/auth/styles/mfa.css` is gone. The page and its `loading.tsx` share
one frame, `MfaChallengeFrame` and `MfaChallengeSkeleton` in
`features/auth/components/mfa-challenge-frame.tsx`. A six-digit code is the
`OtpInput` primitive (`components/ui/otp-input.tsx`, its pure logic in
`otp-input-model.ts`): one cell per digit holding one value string, a pasted
or autofilled code filling every cell, `autocomplete="one-time-code"` on the
first cell, each cell labelled "Dígito N de 6" in three languages, and
`onComplete` when the code is whole (the caller decides whether that
submits). Use it for every authenticator code; Settings' two-factor screens
and the presence proof use it through `SecondFactorCodeField`, which adds the
switch to a recovery code. The rules that still named the old classes
(`.mfa-challenge-card` in `settings/styles/preferences.css`,
`.mfa-factor-picker` and `@keyframes mfa-card-in` in
`styles/state-overrides.css`) were removed with the page.

Developer portal: one calm surface. The page sits on `bg-panel`, framed by
the header and the sidebar on `bg-canvas` (no glass), each ruled off by a
hairline, so a group on the page (`portalCard`) is an outline on the page's
own colour, never a panel floating on a darker ground; inputs are wells
(`bg-inset`) and secondary buttons are filled (`bg-raised`). The frame runs
edge to edge, so it drops the site's scrollbar gutter. The strings live in
`features/developers/components/portal/portal-ui.ts` (`portalCard`,
`portalTitle` and `portalLead`, which are the site's page title and lead,
`portalSectionTitle` and the buttons), which the Arcade pages of the portal
(`ArcadeHeading`) and their skeletons read too.
Each page and its route's `loading.tsx` share one placeholder
(`PortalHomeSkeleton`, `AppsGridSkeleton`, `AppPageSkeleton`,
`ArcadePageSkeleton`), and the route's sidebar placeholder opens the section
the real sidebar opens on a phone. The sidebar's sections remember a fold on
this browser (localStorage); a full load draws the kept folds before
hydration from an attribute an inline script sets on `<html>`
(`data-portal-folded`, in `portal-sidebar.tsx`), so a folded section never
paints open and then snaps shut.

Search page toolbar: the catalogue's toolbar and filter drawer, and the
order and filters of every other scope, are utilities in
`features/catalog/components/catalog-filter-controls.tsx` (`FiltersTrigger`,
`SortSelect` on the menu classes, `FilterDrawerContent`, `ChoiceGroup`,
`CheckRow`, `OptionList`, `NumberField`); `catalog-filter-fields.tsx` lays the
catalogue's filters out by the groups of `catalog-filter-definitions.ts`. The
drawer is a sheet from the bottom on a phone and a panel down the right edge
from 621px (not a centred modal), on the dialog skin's veil and close button.
Its yes-or-no filters are checkboxes like its lists, and a chosen segment or
pill takes the accent's wash and edge, which reads in every theme (the
switches and the grey segment it had could not be told apart in light). Rows
that scroll sideways (the scope tabs, the toolbar's toggles) fade the edge
with more beyond it through `useScrollFade` (`shared/hooks`). The pieces are
found by data attributes (`data-catalog-filters`, `data-quick-filters`,
`data-active-filters`, `data-filter-list`), never by a class a stylesheet
could still style. The hero and the empty states are the shared pieces
(`SearchHero`, `EmptyState`); the hero's search box and the rail still
wear `catalog.css`.

The Galeria (2026-10-19; the captures' pages since 2026-10-16): the gallery
(`/gallery/[username]`), its filters, the publish form, the edit dialog (on
the dialog skin), a shot's page (`/shot/[id]`), a clip's page
(`/clip/[id]`) and the shared `MediaLightbox` are utilities. The gallery's
grid and tile and the pages' three frames are class strings in
`features/screenshots/screenshot-classes.ts`, read by the components and by
their placeholders (`ShotsBodySkeleton`, `ContentDetailSkeleton` of kind
`screenshot` or `clip`), so the two cannot drift. A shot's page and a clip's
are one post (`ScreenshotPost`) with the picture or the player at the top.

- **Addresses.** `/gallery/<username>` has two tabs, Shots (the default)
  and Clips (`?kind=clips`), each with its count once the answer has one (a
  replica on the build before clips sends none, and the tab shows no
  number). `/gallery` alone is the signed-in shortcut to the reader's own.
  The old `/shots` and `/shots/<username>` answer a 308 to `/gallery` and
  `/gallery/<username>` from the proxy, query kept, and the profile's old
  `/u/<username>/shots` goes straight to `/gallery/<username>`; robots keeps
  the bare `/gallery` out, and the sitemap lists `/gallery/<username>`, a
  clip at `/clip/<id>` and a shot at `/shot/<id>`. An id asked for at the
  other kind's address (a clip at `/shot/`, a shot at `/clip/`) is sent on
  with a temporary redirect (307, or the streamed redirect once a page has
  started), from the metadata and from the page, so a crawler that reads
  the head alone is sent on too. Not permanent: the id does belong to the
  other address for good (a clip's kind is fixed once it exists), but an
  answer during the roll from a replica that knows no kind sends every id
  to `/shot/`, and a 308 cached from that answer would outlive it.
- **Tiles.** Every picture is 16:9 and cropped, two columns on a phone,
  three from `md`, four from `xl`, then as many as fit at about 17rem. A
  grid or a card draws an item's small WebP through `shotThumbnail` (the
  whole picture when there is none) and `SafeImage`, which falls back to the
  whole picture when the small one fails; the page and the viewer draw the
  whole one, and a tile's `img` names it in `data-context-src` for the
  context menu's "Ver imagem". A clip's tile is its poster with the play
  mark in its middle and its length (`0:42`) in the bottom right corner
  (`ClipPlayMark`, `ClipDuration` in `components/shared/clip-marks.tsx`:
  the game page's video mark and the round pill of a tile's other marks,
  black and white over the picture), the same marks the feed, a run's
  moments, the home's highlights and the profile's gallery block draw. A
  tile's picture opens the viewer, where the grid's items are stepped
  through in its order; the item's page is the viewer's header link and
  the counts under the tile.
- **Previews.** A clip plays muted under the pointer or the keyboard's
  focus, only on a pointer that hovers (`(hover: hover) and (pointer:
fine)`) and only for a reader who has not asked for less motion (the
  site's switch or the system's), never under a veil and never behind the
  open viewer. The tile's video has no source and `preload="none"` until
  the preview starts, after 140ms of pointing, shows only once it plays,
  and is emptied when the pointer leaves, so a grid of clips holds no
  video. A finger never starts one: a phone has no player in the tile at
  all.
- **Covers.** A spoiler or a sensitive tile is veiled; its first press
  reveals it where it is, as in the feed, and only then does it open (or
  preview). The viewer's set leaves out what is still covered, so stepping
  never lands on a picture nobody asked to see. A spoiler's words stay on
  its page.
- **The viewer.** It zooms a picture from the pointer (a click or a tap, a
  pinch, Ctrl and the wheel), pans by a drag, the wheel or two fingers, and
  takes + / - / 0; its maths is in `features/media/lightbox-view.ts`. A
  clip is the site's player (below), at the clip's own shape as large as
  the stage allows (`@container-size` and `cqw`/`cqh`), so its controls sit
  on the picture, with no zoom or pan; it is keyed by the item, so stepping
  on unmounts it, and it is paused by hand (`VideoPlayerHandle.pause`) when
  the viewer steps or closes. The arrows step the set unless the player
  has the keyboard (focus inside `[data-video-player]`), where they seek
  it.
- **A clip's page.** The player at the top in a 16:9 frame (a vertical
  clip stands in its middle, on black), on the poster, no autoplay; a clip
  whose file is gone keeps that frame for its "no longer available" state,
  and one the browser cannot play says that instead.
- **The player** (2026-10-19; the owner: "vamos ter nosso proprio player
  de vídeo também, pode ser inspirado na do twitter"). Every place a clip
  is watched (its page, the gallery's and the feed's viewer, a moderation
  case) uses `VideoPlayer`
  (`components/shared/video-player/video-player.tsx`), whose decisions are
  a pure model beside it (`video-player-model.ts`: the time as `0:12 /
0:42`, the keys, when the controls may go, the speeds, the remembered
  volume, `clipFailure`). It is X's look on the tokens: the video in a
  black frame on its poster; until it is first played only a round 48px
  (64px from a 288px player) play button, the tiles' dark disc that fills
  with the accent under the pointer, and the tiles' length pill; then the
  controls over a black scrim at the foot: a bar of 4px growing to 6px
  under the pointer (loaded in white, played in `bg-brand`, a round thumb,
  the time under the pointer in a bubble), then play, the time, the volume
  (a slider beside the mute button under a pointer that hovers; a finger
  has the button alone), the speed menu (0.5x to 2x, the site's
  `DropdownMenu`), picture-in-picture where the browser has it and full
  screen. The controls go after 2.5s without movement while it plays, and
  never while it is paused, the pointer is on them, the bar is held, the
  menu is open or a control has the keyboard's focus; the cursor goes with
  them in full screen. Which of them fit is a container query on the
  player (`@container/player`): under 256px only play and full screen, the
  time and the volume from 256px, the speed from 288px,
  picture-in-picture from 320px, "Sem áudio" in words from 448px. Under a
  finger the buttons and the bar are 44px targets, a tap shows or hides
  the controls and a double tap on a side third moves 5s. The keys, with
  the player focused: Space and K, J and L and the arrows (5s), Up and
  Down (volume), M, F, Home and End, 0 to 9; a moderation case turns J, K
  and L off (`jklKeys={false}`), so the queue's j and k still walk the
  cases once the player has the keyboard. Full screen is the frame, so
  the controls come with it, and its tooltips and menu are drawn inside it
  then (`Tooltip`'s `container`); an iPhone gets the system's player
  (`webkitEnterFullscreen`). Nothing autoplays or loops; the volume and
  mute are kept in `localStorage` (`uloggd:video-volume`), sound on by
  default. A clip without an audio track (`audio_codec` null, or what the
  browser says once it plays) shows the volume as "Sem áudio", disabled.
  The fades and pulses honour reduced motion (the site's switch and the
  system's). A file that will not load is classified as gone or
  unplayable, also when it failed before the page hydrated, and handed to
  `onFailure` (or drawn as `ClipFailed` when nobody takes it). A new `src`
  is a new player (the one for each file is keyed by it), so a moderation
  case walking from clip to clip carries nothing of the last one over. The
  player sizes nothing itself: the caller's `className` and `style` give
  it its box, and a box that sizes to its content (the moderation case's)
  gives it a width in pixels, since a container has no width of its own.
  `[data-video-player]`, `[data-video-controls]`,
  `[data-video-progress]` and `data-controls` (`idle`, `shown`, `hidden`)
  are the specs' hooks.

`FilterSelect` keeps its name ("Jogo:", "Spoilers:") on a phone, where each
select has a row of its own. `.media-lightbox-stage`,
`.media-lightbox-caption`, `.screenshot-gallery-*` and `.screenshot-game*`
remain only as hooks for the specs. `screenshots/styles/journal.css` keeps
the journal's rules, the server `.page-links` and the connection
placeholders.

Next: the rest of the layout (header, footer, page frame), then feature by
feature: global search,
lists and tierlists, profile, journal, library, game and catalogue,
reviews, awards.
