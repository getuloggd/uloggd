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

The typefaces (`shared/constants/fonts.ts`: Inter, and the reading
setting's Source Sans 3, Atkinson Hyperlegible Next and Source Serif 4) load
their upright face only, variable over every weight. Italic is that face
slanted by the browser (`font-synthesis: style` on the body in `base.css`);
weight is never synthesised, since every bold is the face's own. Real
italic faces were weighed and left out (2026-10-23): next/font preloads
every style of a subset it is given, so they would add about 170 KB of
preloaded fonts to every page for the emphasis in written text. With
synthesis off (`none`, as it was) every `<em>` stood upright, the editor's
Italic button seemingly doing nothing. `font-italics.test.mts` holds it.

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

Next to a 3:1 outline, a 1px accent edge alone no longer says "focused",
so a text field shows focus with one edge twice as thick, in the bright
step: its border turns `border-brand-bright` and a 1px outline is drawn
just inside the border, `focus:border-brand-bright focus-visible:outline-solid
focus-visible:outline-1 focus-visible:-outline-offset-2
focus-visible:outline-brand-bright` on the field, or the same with
`has-[:focus-visible]:` (`focus-within:` for the border) on a frame around
its input, whose own outline is off; a legacy sheet writes
`border-color: var(--brand-blurple-bright); outline: 1px solid
var(--brand-blurple-bright); outline-offset: -2px`. Until 2026-10-25 it was
the site's 2px ring 2px outside the field, which beside the accent border
read as a second outline around it (the owner, from a friend: "remover
essa outline triste"). The edge is an outline rather than an inset shadow:
it is painted over what a frame holds (the long editor's tabs and bar fill
its edges and would hide a shadow), takes no room, and keeps an invalid
field's danger border visible around it. What is drawn with the field
outline but pressed rather than typed into (a checkbox, a switch, a drop
zone, a share answer) is a button and keeps the 2px ring; a select's
trigger, drawn as a field, takes the same edge as a 2px outline over its
border (`outline-2 -outline-offset-2`), which `base.css` hides after a
click as it hides a button's ring. A text field keeps its edge after a
click: `base.css` hides rings after a pointer only on what is not a text
field. A hover edge stands down while the field has focus
(`hover:not-focus:` or `hover:not-focus-within:`) wherever it would
otherwise win over the focus edge. `control-border-contrast.test.mts`
holds the utilities and the sheets to this.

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
control's 10 (the search page's box, the long editor's frame).

**Titles.** Every in-app page title is `pageHeadingClass`
(`components/shared/page-sections.tsx`), 28px on a phone and 30px from 621px
at weight 660, on lines of 32px and then 36px. A page without a banner
(Settings, Moderação, Rascunhos, Conexões, the search page, the developer
portal) opens with `PageHeader`: that title, an optional lead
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
an edition opens on its title too, as a list's page does (2026-10-20: the
eyebrow over it, "2026 · Meus vencedores" in small accent capitals, was too
small to be worth having); the year is a fact on its facts' line, and a
prediction or a draft says so in a status pill (`statusPillClass`) at the
start of that line. Its byline is a list's: the verified mark beside the
name, and nothing between them since the levels left (2026-10-21).
The workspaces' hero (`WorkspaceHero` on the
library, lists, reviews, gallery, wallet and awards) takes the same title,
`heroTitleClass` being `pageHeadingClass` (the owner's decision of
2026-10-18, "resolver tudo que tá errado e inconsistente"; it had a clamp of
its own up to 42px, beside 30px titles on Settings). The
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
`border-dim`, the comment button's edge, and the hover fill; one neutral
hover everywhere, where Settings used to hover to the accent. It hovered to
`border-line-strong`, which is the control edge itself in every theme, so
only the fill moved and the hover could hardly be seen; 2026-10-21,
`settings-buttons.test.mts` holds the two edges apart), `quiet` (no edge or
fill until hovered: the partner of a pair, what only adjusts the view; never
in Settings, where every button keeps its edge and a remove action is the
neutral button turning red under the pointer, `settingsRemoveButtonClass`)
and `danger` (a tinted fill, `bg-danger/10` hovering to `/20`, its ring
in the danger colour). A switch that is on hovers to the bright accent and a
ticked checkbox likewise, so no state goes still under the pointer, and a
checkbox answers its whole label row; a tab draws its focus ring inside
itself, since a scrolling tab bar clips one drawn outside. The moderation console keeps two tones of its own over these
(`consoleButtonClass`): a tinted accent step, and its danger as an outline,
since there a removal is one decision among several and never the loudest.
`settings*ButtonClass`, `consoleButtonClass`, `dialogActionClass`,
`dialogCloseClass`, the portal's `portalPrimary`, `portalSecondary` and
`portalDanger`, and the long-form pages' `primaryActionClass` and
`secondaryActionClass` are thin calls into these.

**Fields** (`components/ui/field.ts`). `fieldClass({ size })` for a text
field or a textarea, `md` 40px in a toolbar or filter row and `lg` 44px in
a form (the default), filled with `--field-fill` (`bg-(--field-fill)`) with
the 3:1 `border-field`, focus drawn as the one accent edge inside it (the
border and a 1px outline, `-outline-offset-2`, in `outline-brand-bright`
with `outline-solid`; above). The fill is the inset well in the dark themes and white in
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
label over a value or a group, Settings' fact-card label: 11px, semibold,
muted, in normal case and without tracking. A menu's title
(`menuLabelClass`) and the console's section labels (`consoleEyebrowClass`)
are the same class, and Studio's small labels over rows (`panelLabelClass`:
the palette's categories, the layers' columns, the shortcuts' groups) take
it in the text's colour. A heading over fields is not a small label: at the
fields' own 11px semibold it reads as one more of them (2026-10-26), so it
takes a size above them on the type scale. Studio's property groups
(`panelHeadingClass`) are 14px semibold in the text's colour, two steps
over the switches' 12px names and under the panel's 15px title, and the
formatting guide's groups are 15px over the formats' 13px names, with its
column heads ("Você escreve", "Fica assim") the quietest line, 11px muted
in the text's weight. Labels were small spaced capitals until 2026-10-26; the owner found them
decorative, so they are written as the words are, and a label that only
repeats what sits beside it (a title, an icon, the trigger that opened the
menu) is not drawn at all. Capitals stay where they are the convention:
codes and keys, HTTP methods, ISO codes, calendar initials, a live badge.
A short state beside a name is `statusPillClass`. A count beside a tab's or
an option's label is `tabCountClass`, the accent's fill; given `count` and
it is 0, the badge is quiet (the muted text on the hover grey) and stays,
since an empty tab is worth knowing about but not as loud as a full one.

**Empty states** (`components/shared/empty-state.tsx`). `EmptyState` with
`variant="page"` when the empty thing is the page's whole content: a dashed
`border-line-strong` frame at 16px, `IconTile` large, a 17px title, a 14px
sentence and at most one action. `variant="inline"` inside a card or panel:
a dashed box at 12px with a line or two of muted text, which the console
also uses as a class on its own paragraphs (`consoleEmptyClass` is
`emptyStateClass({ variant: "inline" })`), as Settings does for an empty
list in a card (`settingsEmptyClass`: no one blocked, no request, no
passkey, no game an import could validate, Twitch or Steam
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
width), a tierlist's board (`ListPreviewBoard`) and an edition's winners
(`AwardPreviewWinners`) all fill, so cards side by side keep one frame and their titles on one line.
The 104px is a phone's: at 5:2 a card two to a row had a 67px board with
covers of 12 by 16px.

**File browser** (`components/shared/file-browser.tsx`, 2026-12-01). The
lists and the Galeria are file managers, after Square Cloud's: the path
(`FileBrowserPath`, "Todas as listas" or "Toda a galeria", then the open
folder), the toolbar (`FileBrowserToolbar`: the filter, the area's selects,
grid or list, and the owner's actions at the row's end) laid into the shelf's
`collectionToolbarClass` panel, the folders as cards in one bordered grid
(`FolderGrid`, `FolderCard` with up to four pictures, `FolderActionsMenu` for
renaming, deleting and moving one earlier or later), then what the open place
holds, as the area's cards or as rows (`browserListClass`,
`browserRowClass`). Grid or list is remembered per area in the browser
(`useBrowserView`, `localStorage` key `uloggd:browser-view:<area>`). A visitor
gets the same browser, read-only. The owner files an item through "Mover para
pasta" (`MoveToFolderMenu`: one place for a gallery item, a tick per folder
for a list, which can sit on several) and, with a mouse, by dragging it onto
a folder or onto the path's root (`draggableItem`). The root holds the
folders and what is in none of them; a search or a filter there looks through
every folder. The lists' "Nova lista" and "Nova pasta" are in the toolbar;
the Galeria's upload stays the hero's "Publicar na galeria", beside the
toolbar's "Nova pasta".

**An edition of awards.** Its card is drawn by who won (decided
2026-10-20; the owner found the board it drew too small for its frame, with
room to fill): its first categories side by side in the list card's frame,
each the winner's cover as tall as the frame, as many whole covers as fit
(`grid-cols-[repeat(auto-fill,75cqh)]` with `justify-between`: three in any
card at 5:2, two in a phone's narrow card), none cut; a category nobody has
won yet shows its first four nominees two by two in the cover's place, and
one with no nominees a blank cover. Each wears the category's number in the
site's count badge (`tabCountClass`, indigo with white text), the badge the
edition's page numbers its categories with. On the page a category is the
list statistics' panel (12px, `border-edge`, `bg-panel`, 14px in on a phone
and 20px from 621px); its head is the badge, then the name as a section
title (`sectionTitleClass`) with the description in muted 13px under it;
its nominees are three to a row on a phone and columns of 118 to 160px from
621px, the winner first to a reader (alphabetical in the editor), ringed
2px out in the accent with its band. The classes are in
`features/awards/award-detail-classes.ts`, read by the page and its
placeholder.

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
(a shot's or a clip's time), and at the row's end the like and the
comment buttons (`CardFacts` with `Reactions`, below), always shown, the
reader's own like pressed in the liked colour with its heart filled. The
row is the buttons' 24px. Every card's facts stay on one line
(`cardFactsLineClass`), a list's and an award's since 2026-10-20: wrapped,
they took a second line under some cards and not others, which their
placeholders could not know. A list or an award chooses what to show by
the card's width (`@container/facts`), never cutting a word: a list shows
the mark and the word of who sees it from 240px, the mark alone from
168px, and the count alone below that; a draft shows its pill from
224px, the drafts' mark from 168px and the count alone below that, and
its count is never cut (a published list's is cut with an ellipsis,
since its line may also hold the report flag and the staff's shield);
an award shows the mark and its
word from 280px, the mark from 232px, the year from 200px, and the
categories always. What is hidden stays for screen readers. A shot's or a
clip's facts give way by truncation instead: the time first with an
ellipsis (`cardFactTimeClass`), then the word of who sees it
(`CardVisibilityFact` with `line`), and the buttons and the marks are
never cut. Then the words, 11.5px, two lines at most, 2px under the facts
(`cardNoteClass`). The media tiles used to set their name, their
words and a row of when and how many apart, each with a size and a gap of
its own. Placeholders draw the same lines at their heights
(`CardCaptionSkeleton`, with `reactions` for the buttons), the facts one
line at every width.

**A game card's line** (2026-10-22; the owner, on a profile's "Jogos
recentes": "nem o nome da compania embaixo e clicavel, tem que se atentar
a essas coisas"). The small print under a game's name is `GameMetaLine`
(`features/games/components/game-meta-line.tsx`): the year, a link to the
search for that year's games (`/search?yearFrom=Y&yearTo=Y`, a year the
filter takes), and the credited company, a link to its page when the
catalogue gave its slug for that same name. Both wear the quiet underline
of a link inside a line and sit above a card's overlay link
(`.game-meta-link` beside `.game-meta-company`, in the same legacy rules:
`global-search.css`, `controls.css` and `editor.css`, the Markdown
renderer's game cards).
Whatever draws a game card hands it `primaryCompany` (the profile's games
block dropped it, so its studios were words). The catalogue's results say
more, on two lines of their own (`CatalogResultMeta`,
`features/catalog/components/catalog-result-meta.tsx`): the year and the
studio (`GameMetaLine` with `oneLine`), then the platform, a link to the
search for its games when the filter's list knows it by that name
(`PlatformFact`). The community's score, a number and a gold star, led
that second line until the owner took it off the cards (2026-10-23); the
game's page keeps its own score panel, and the company page's rail its
best-rated game. The API's `primary_company` gives their studio's slug.
Wrapped as one sentence under the card's two-line clamp, a long studio or
platform cut the line off mid-word (2026-10-22). Each line is now held to
one line (`metaLineClass`, `data-meta-line`): the year is never cut, and
the studio and the platform give way with an ellipsis inside their own
words (`metaFactCutClass`, 2px under them for a link's underline), so the
card keeps the same two lines of 1.1. The cut is never the line's: a
clipping line cut the focus ring of every link on it, so for these lines
the card's meta does not clip (`global-search.css`). The two lines are
12px tall and touch, so their links draw the ring on their own edge
(`metaLineClass`, no offset): the site's 3px offset ran it through the
other line's words (2026-10-22).

Every other game card links its facts the same way (2026-10-23; the
owner, after the catalogue: every word of its card leads somewhere, the
year included, and every card should). The pieces are in
`game-meta-line.tsx`: the year (`GameMetaLine`), a platform
(`PlatformFact`, named the short way, a link when the card has the
catalogue's id, as a showcase's game card does from `Game.platformList`),
and a release date (`ReleaseDate`), whose year is the link and whose day
and month stay words, since the year is what the catalogue searches by
(the home page's lanes, a company's announced games and trailers). A card
that was one link from edge to edge keeps no fact inside it: a series'
progress row prints its year under the game's link instead, and a
company's announced game stretches its name's link across the card
(`after:absolute after:inset-0`, the ring drawn on that overlay) with the
date's year above it. Facts with nowhere to lead stay words: a lane's
wishlist count or community rating, a copy's details, a recap's hours. A
line inside a link that cannot be split (the header search's results, a
dialog's kicker) keeps its words as text: a link within a link is
neither.

**Years are written as years** (2026-10-23): "2014", never grouped as a
quantity ("2.014", "2,014"), which is what `toLocaleString` does to a
four-digit number in Portuguese and English. The catalogue's chips and
the drawer's bounds write a number filter through `filterNumberText`
(`catalog-filter-definitions.ts`): the year filters as they are, hours and
counts with the language's grouping.

**Review cards** (2026-10-20, the home's "Avaliações em destaque"; the
owner found the highlights half empty: "bora enriquecer mais a home"). A
review shown as a card is `ReviewPreviewCard`
(`features/reviews/components/review-preview-card.tsx`): the list card's
frame, link layer and caption, so it is a list card's size and sits in the
same rows. In the frame, the game's cover as tall as the frame, then the
verdict in the review card's gold: the score in its author's scale in a
pill with a star, its 10% gold mixed over the panel as the feed's pill sits (over the frame's grey well the gold read at 4.42:1), or a gold round with the ✓ or ✗ above
"Recomendo"/"Não recomendo" (the feed card's words), or a muted quote mark
when there is neither. The verdict's type is the room the cover leaves
(`(100cqw - 75cqh - 12px)` shared by about 6.5 letters for a score, 8 for a
recommendation, 11px to 24px); in a card under 154px the cover is 80% of
the frame's height and the score drops its star. The caption is the game's
name on one line, the byline, the time with `Reactions` (the like on the
review, the comment to its thread), then the words: the review's title in
bold and its text through `reviewExcerpt` (Markdown read as words;
pictures, embeds and addresses dropped, links keep their words, code stays
code), two lines at most. Words between `||` are `SpoilerMark`s lifted over
the link layer (`relative z-2`); a review marked as a spoiler is not
featured. Where nothing can cover a spoiler (a review's page description
and its share card) the words come through `reviewPlainText`, each spoiler
left out with an ellipsis in its place. The link is named "Avaliação de
<jogo> por <pessoa>: <veredito>". On the home, the popular lists and the
featured reviews share one column 28px apart beside the gallery from
1101px, one column below that; the reviews row is the lists' grid with
`HIGHLIGHT_REVIEW_ROW` (the frame, 16px and 6.484375rem), and its
placeholder keeps the card's 4px gaps in px so it is the row's height at
every reading size. Featured are three of the eight reviews before the four
newest that "Avaliações recentes" shows (`HOME_RECENT_REVIEWS`,
`pickFeaturedReviews`): written ones first, then likes and comments, then
newest, one per author while there are enough authors. The gallery's
pictures are `clamp(104px, 9vw, 160px)`.

**Likes and comments** (decided 2026-10-20, the owner: "fazer botões pra
dar like e comentar em qualquer lugar, igual é os de review"). One like
and one comment button on every card and post that can be liked or
replied to (a comment inside a thread keeps its own quieter heart,
`CommentLike`, in the thread's row of words):
`LikeButton` (`components/shared/like-button.tsx`) and `CommentButton`
(`components/shared/reactions.tsx`), with `Reactions` for the pair. Their
look is utilities in `reaction-classes.ts` (`reactionClass({ size, kind })`),
the review row's bordered button: `post`, 32px at 11px with 8px corners,
under a post in the feed and on an item's own page; `card`, 24px at the
facts' 10.5px with 6px corners, at the end of a card's facts (24px is the
smallest target WCAG 2.5.8 accepts). At rest the quiet card edge and the
dim text; a like takes the liked edge, wash and text under the pointer and
while it is the reader's (`data-liked`); a comment the neutral hover. A
card's sits over the card's link layer (`.list-preview-link::after`), as a
sibling of the link, never inside it: the picture and the title are the
card's link, then the byline, then the like, then the comment, in that
order for the keyboard. The like toggles at once and takes the database's
answer, or puts back what was there when the write is refused
(`turnLikeOver`); it is never disabled while the answer is on its way,
since a disabled button drops the keyboard's focus. Its name says what it
likes ("Curtir a lista Congresso Games", `reaction-labels.ts`, in the three
languages) and stays when pressed, `aria-pressed` saying which; the count is
its description. The comment leads to the item's page at its thread
(`#content-comments-title`) or, given `onClick`, opens a thread already on
the page. Landing there is `CommentAnchor`'s (root layout), not the
router's: following the link, the route's skeleton is drawn first and the
router drops a hash it cannot find in it, and a page loaded directly
streams parts in above the thread after the browser has jumped. So it
waits for the heading (or `#comment-<id>`) to be drawn, puts it under the
sticky header (`scroll-mt-24` on the heading) and holds it until nothing
above it is a skeleton or the reader takes over; a back or forward step is
left to the browser (`comments-anchor.spec.ts`). A post's says "Comentar"
until somebody has replied and the count
after, a card's shows the count. Signed out, the like is a link to sign in
that comes back to the page. Signed in, it is a button for every reader,
the owner included. Who is reading comes from `canLike` where the
page knows it, and otherwise from the site's frame (`useStaff`), so a card
is never handed a viewer to draw a like. `.content-like` stays on the like
as the specs' hook; `data-reaction="like"` and `data-reaction="comment"`
name both. The buttons go where the database has the reaction: likes on
reviews, sessions, lists, shots and clips and published editions of
awards; comments on the same, a session only once it has a page. Nothing
else gets them.

**Reporting and moderating from a card** (decided 2026-10-22; the owner:
"esse botão Moderar que aparece ao dar hover em alguns cards, poderia
seguir o mesmo padrão dos cards de review [...] só os icones"). The
moderation control lives in a card's row of buttons, never over its
picture, in the feed's review card's order: the like, the comment, the
report flag, then the staff's shield. Under a post in the feed the flag is
an icon and the shield keeps its word ("Moderar"); on a preview card (a
list's, a review's, a Galeria tile) both are icons at the card size, 24px
with 6px corners like the pair beside them, so the facts' line stays the
buttons' 24px and the placeholders stay true: `ReportAction` with `card`
(the pair's look and neutral hover, named and hinted by the dialog's title,
"Denunciar lista") and `StaffRemove` with `icon` (red from the start,
named and hinted "Moderar", its confirmation unchanged). `CardFacts` takes
them as `tools` and draws them after the pair, 4px apart; each decides for
itself whether to appear (the flag for a signed-in reader who is not the
author, the shield for staff). Four buttons are about 138px, so on a row
under 11rem that holds the shield the facts step aside entirely, gap and
all (two shots to a row at 320px are 143px wide); beside the flag, a list
card's word for who sees it gives way 28px sooner (268px, its mark 196px),
so the count is still never cut. Neither carries
`data-reaction`, which the specs count the pair by. The hover pill over a
linked card (`StaffOverlay`) and the Galeria's pill over its tiles are
gone; the owner's own removal of a shot stays over the tile's corner.

**The feed's columns** (decided 2026-10-21; the owner: "cada um ter seu
tamanho e as coisas irem encaixando perfeitamente", a session of one line
stretched to the height of the clip beside it). Every stream of posts
(`ActivityStream`: the home's "Avaliações recentes" and "Últimos registros
da comunidade", a profile's activity and reviews blocks, the archive at
/reviews, a game's community and its logs, the reviews search) is two
columns once the stream itself is 856px wide (`@container/stream`, two
420px cards and the gap, so a block in a narrow column of a profile stays
one column), and each column stacks its posts at their own height, 16px
apart (12px on a phone, 10px in the home's latest logs, `tight`). No card
is stretched to its neighbour: its footer follows the post at the card's
16px. This replaces the footers that ended on one line (2026-10-17) and
the odd last card that took the whole row (2026-10-05); one post alone
still does. Which column a post goes in is decided from the posts alone
(`streamColumns`, `features/activity/stream-columns.ts`): newest first,
each under the column that is shorter so far, by an estimate of its height
from what it holds (a clip or a shot about 400px, a session of one line
190px, words by the line up to the preview's five, a session's pictures by
the row). The server draws the columns and the browser draws the same
ones, so the feed arrives in its final places and nothing is measured or
moves when the page wakes. A post's place depends only on the posts before
it, so each page after the first (`LoadMoreActivity`, which draws the
first page too) goes under the shorter columns and moves nothing.
Narrower than 856px the columns are `contents` and `order` draws the posts
in the feed's order, one column as before. The keyboard and a screen
reader follow the markup, the left column's posts and then the right's:
no browser lays out masonry natively yet (`display: grid-lanes` is not in
Chromium 149), and Chromium's `reading-flow` does not look inside a
`contents` box. The estimate is tuned to a column of about 550px; at the
narrowest two columns a session's pictures stack one per row and that
column can end a few hundred pixels lower, a gap at a column's end rather
than inside a card.
While a feed is read it waits in `StreamSkeleton`
(`features/activity/components/stream-skeleton.tsx`: the home's two feeds,
the route's placeholder and a profile's feed blocks), in the stream's own
frame from `stream-classes.ts`, so it takes two columns at the same 856px,
with a card for each post the section shows (4 reviews, 6 latest logs, a
block's count up to six), each the median share of a mixed feed's height
(`STREAM_SKELETON_CARD`: reviews 255px in one column and 276px in two, the
latest logs 313 and 356, a profile's every kind 290 and 315), which brings
the home's placeholder and a profile's activity within about 20px of the
loaded feed at 1440 and 1920.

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

**A list's statistics** (2026-10-20; the owner showed a friend's anime
ranking site, "estatísticas legais para enriquecer mais a nossa
tierlist"). Under a list's games and over its comments, at the comments'
36px, an "Estatísticas" section (`ListStatsSection`,
`features/lists/components/list-stats-section.tsx`) worked out from the
games on that list alone (`computeListStats`, `features/lists/list-stats.ts`,
pure and unit-tested). The score is the community's average, the "Nota da
comunidade" a game's page shows, never IGDB's (see
`catalog-and-community.md`), and a game nobody here has rated is counted
and said, never drawn at zero. In order:

- figures in the stat tile's anatomy (a label, a number at 20px, a line
  under it), laid out as "Os números" lays its own (two to a row on a
  phone, four from 768px, the first wide when one would be alone):
  the average community score, and only where they mean something, how
  often the tiers' order agrees with the scores (of every two rated games
  in different tiers, the share where the higher tier has the higher score,
  from six pairs), the game furthest from the crowd (its place by tier
  against its place by score, from six rated games, a gap of 0.4, and at
  least 10 points from the median of the games on the other side of it;
  the line under it says which way, "tier S, acima da comunidade"), the
  best-rated game (a list without tiers only), the oldest and the
  newest release;
- on a tierlist with three rated games or more, "Você vs. a comunidade"
  ("{name} vs. a comunidade" to anybody but the author), a dot plot
  (`TierScorePlot`, the one client part): a row per tier that holds a game,
  in the list's order, its plate as on the board, each rated game an 8px
  dot in the tier's colour with a 2px ring in the panel's colour, equal
  scores stacked on lines above and below the middle, the tier's median a
  2px mark in the text colour and its value at the row's end; one axis in
  tens, at least forty points wide, solid hairlines, its first and last
  ticks 10px inside the track (`plotPlace`), so a dot on either end is drawn
  whole rather than half on the plate or past the row (2026-10-21); a
  legend, a line on
  what was left out, and the same numbers as a table behind "Ver como
  tabela" (a native details). The tier's colour is the author's, so the
  tier's name is beside every row and colour is never the only cue. A dot
  is a link to the game with a spoken label, its tooltip (`Tooltip`, never
  a title) the cover, the score, how many rated it and the tier; the plot
  is one tab stop, the arrows walking a row and moving between rows to the
  nearest score. On a phone the plate and the median move to a line over
  each row, so the track has the panel's width, the name wrapping there
  rather than cut, and every other tick keeps its label;
- what the games are made of, in the bars "Os números" draws: genres,
  decades (oldest first), platforms, studios, series and themes, the
  count at the bar's end, one accent bar from one baseline (10px, a
  rounded end), past eight names the rest folded into "Outros" when that
  is two names or more (the games that have any of them, in grey), the
  bars drawn against the longest named one and "Outros" never past the
  full width, each name a link to the search filtered
  by it or the studio's page. A breakdown with one name, or none shared by
  two games, is left out.

A collection or a ranking gets the figures and the bars, which describe
any set of games; the plot needs tiers. The section streams in its own
Suspense after the games (`ListStatsSkeleton`, in the same frames from
`list-stats-classes.ts`), from a read the page's own server makes (the
catalogue's facts through `getGameFactsByIds` and the ratings endpoint, in
pages of 200), so the board paints as before, and lists of under three
games have none. It is not read while the list is edited: the server
leaves it out of a page drawn for editing, which every autosave asks for
again. Somebody who can edit gets `RefreshWhenViewing` in both drawings,
told how the server drew the page, so reading the list after an edit asks
for the page once, after the editor's last save has landed
(`whenListSaved`, `features/lists/list-saves.ts`), even when a save's
refresh drawn for editing lands after the switch. A visitor on an
`?edit=1` link is drawn the page for reading and keeps the section.
Leaving the editor sends a change its autosave had not sent yet, queued
behind any save on its way, and the board asks for the tiers again once it
has landed. The placeholder waits with the figures the page expects
(`expectedStatTiles`), the contrarian pick left out.

**A company's page** (2026-10-21; the owner: "deixar melhor ela pra matchar
mais o visual das outras paginas do site, e melhorar no mobile tbm,
tamanhos, graficos"). `/company/[slug]` is utilities, from
`features/catalog/company-page-classes.ts`, read by the page and its
placeholders (`publisher-skeleton.tsx`); `publisher.css` is gone, and the
`.publisher-*` selectors still named in `controls.css` and
`global-search.css` match nothing. The frame and the hero are the
workspaces' (`workspacePageClass`, `heroFrameClass`, `heroContentClass`,
`heroTitleClass`), as a journey's are: the art of a game the company
developed (never one it only published) under the same scrims, the logo on
a square tile at the cards' 12px (72px on a phone, 88px from 621px; the
light plate only behind a logo, the raised step without one, where a white
tile had been the brightest thing in the dark hero; a light mark cut out of
its background, a white wordmark on transparency, was nothing on that plate
and the page looked as if it had no logo, so since 2026-12-07 such a logo
stands on `--logo-plate-dark`, decided by `features/catalog/logo-ground.ts`
from its pixels: see-through around the mark and light on average, measured
once per IGDB image and kept a month in the catalogue cache, the share card
following), the name, one line of
facts opening on the status in `statusPillClass` (then country, founding
year, the parent company as a `text-link`) and the description's first
paragraph, and the frosted counters, beside the words from 1024px. It opens
20px under the header; the 300 to 400px banner it replaces put the name
554px down at 1440px. The
rail's "Ficha" went: its facts repeated the hero's line and its catalogue
counts the counters (the third time). The rail holds "No uloggd", the
genres and platforms as the list statistics' breakdown bars
(`CompanyBreakdown`: the name a link to that slice of the search, a 10px
bar in the accent, the count at its end), "Na web" (the websites and the
IGDB source as small neutral buttons) and "Ver tudo no catálogo"; it no
longer sticks, since its foot was out of reach on a short window. The
shelves come first, so the sections that stream in after them (Em breve,
the chart, trailers, events) never push them down. Each section lays out
by its column (`@container/company`), which the rail beside it changes: a
shelf is a sliding strip on a phone, its covers a share of the column so
three and a third always show (the profile's 104px at 390px; at a fixed
104px the next cover showed 2px at 470px, 2026-10-23), two and a half
under a 366px column, where a third would leave a cover under the 104px
a signed-in reader's card needs for its buttons, and one row of
132px covers wider, the rest behind "Ver todos"; announced games
slide on a phone (eight made 960px of page before any shelf); trailers
never leave one alone on a row. "Lançamentos por ano" is drawn in the list
statistics' chart style (`company-timeline.ts`, pure and unit-tested, and
`CompanyReleasePlot`): four figure tiles (the average's number and unit
joined by no-break spaces, so a phone's tile never leaves "ano" alone on a
line), then solid bars in the accent
(the 55% bars were about 2:1 against the panel) on a value axis of at most
three hairlines, the average a dashed line named in the legend, each
year's label under the middle of its own bar and thinned so none touch
(fewer on a phone: "1988" and "1990" had printed over each other); the
busiest year always has its label, and both ends do unless one is within
32px of it, where the busiest takes its room (2026-10-22: the tallest bar
of 2015 to 2027 stood over no year). The busiest year's count is over its
bar (every count in a
history of eight years or fewer), one tab stop walked with the arrows, a
tooltip per year, and the numbers as a table behind "Ver como tabela",
which is how a finger reads a count. The route's placeholder
(`CompanyPageSkeleton`) draws the hero, both shelves, Em breve and the
chart in the same classes, with a third counter for a reader signed in.

**Tier labels** (2026-10-20; the owner, comparing a friend's anime ranking
site: "algo tipo no tamanho dessa do meu amigo, claro que não tão grande,
mas elegante"). A tier is drawn from one set of class strings,
`features/tierlists/tier-board-classes.ts`, read by the board
(`TierlistBoard`), the editor's rows, their placeholder
(`TierlistSkeleton`), the statistics' dot plot and the list card's
miniature (`ListPreviewBoard`), so the five stay one family. Each row is a
panel at 12px with the tier's colour mixed into its fill (8%) and edge
(22%), low enough that the covers stay what the eye goes to in every
theme. It opens on a block in the tier's colour holding the name, bold,
over a pill with how many games the tier holds ("12 jogos", the word left
to screen readers under 375px). The colour is the author's, so it reaches
the classes as custom properties from `tierColorStyle` (`--tier`,
`--tier-ink`, `--tier-pill`); a row without one, the placeholder, is the
plain panel. The ink is black or white by whichever holds the higher
contrast ratio (`readableInk`): the old cut on brightness put white on
five of the twelve presets, the green and the blue at 2.85:1, and every
preset now takes black at 5.1:1 or more. The pill is the ink's opposite,
translucent, so it lifts the number rather than darkening its ground. The
name's size steps by its length and its longest word (`tierLabelStep`,
`tierNameClass`): a letter or two is a 28px display letter (30px from
621px), and longer names come down to the body's 13px on a phone and 14 to
15px wider, on as many lines as the row's 124px holds over the count (five,
four at 15px), so a name of the 30 characters a tier may have reads whole
without the row growing (2026-10-21: two lines cut "Larguei no meio do
caminho" after "meio do"), the tooltip still holding the whole name; it
used to shrink to 7.5px. The block is 76px on a phone (60px under 375px), which
keeps three covers to a line from 360px, 100px from 621px (six at 768px
beside the rail) and 120px from 1024px, one custom property
(`--tier-label`) that the board's two columns and the editor's three
share. The editor draws the board's row with its tools after the covers: a
column from 621px (stacked to 1023px, so five covers still fit at 768px),
and a strip under the covers on a phone. `[data-tierlist-board]`,
`[data-tier-name]`, `[data-tier-row]` and `[data-zone]` are the specs'
hooks; no stylesheet names them. The dot plot's plates are the label block
at the plot's scale, joined to a track tinted at the same 8%, 112px wide, so
a name of 30 characters reads whole on two lines at 11px inside the row's
28px. A list
card's board draws at most three rows, each the row in miniature with its
name sized by the row's own height (`cqh`). The reader sends up to twelve
covers a tier (`getTierlistPreviews`), more than the widest card's row
holds, so each row is one line of covers cut at the frame's edge, about 20
by 26px in a 266px card.

**Pyramids** (2026-10-30; the owner, after grids.fun). A pyramid is a tier
list of five rows, the k-th from the top holding k games
(`tier_shape` PYRAMID, migration 0142), drawn from the same class family:
`pyramidBoardClass`, `pyramidRowClass`, `pyramidLabelClass`,
`pyramidPlaceClass`, `pyramidCoverClass` and `pyramidEmptyClass` in
`tier-board-classes.ts`, read by the board (`TierlistBoard` with its
`shape`), the editor, the placeholder (`TierlistSkeleton shape`, which the
page's Suspense fallback is given from the list, so the five rows wait in
their places) and nothing else. Each row is the board's row (its tint, the
colour block with the name over "2/3", read out as "2 de 3 jogos") holding
exactly its places, and the rows are centred one under the other, so the
board reads as the shape. The colour block is one place wide, so the k-th
row is k + 1 places and the rows step out evenly on both sides; the
board's 76 to 120px block made the top row mostly label. A place is
measured against the board (`@container`): the bottom row is six places
plus 30px of edge, padding and gaps, so a place is a sixth of what is
left, 84px at most, the board's cover: 56 by 75px at 390px, 51px at
360px, 84 by 112px once the board is 534px wide. A place nobody filled is
a dashed outline in the tier's colour over a breath of it, so the shape
shows whole however few games the pyramid holds. In the editor the rows
stay where they are (no grip, sort, delete or "Nova tier"; a pencil in the
colour block edits the name and colour) and the whole row takes a drop,
its block included, since the top rows are narrow. Putting a game into a
full row pushes the row's last game down to the start of the next, row
after row, and a game pushed past the bottom goes back to the start of the
pool (`pyramid.ts`, pure and unit-tested): nothing is refused and nothing
is lost. While a game is held over a row, the cover it will go before is
ringed in the accent, the empty place it will fill is lit, and a full
row's last game fades. A save the database refuses (`pyramid_row_full`,
`pyramid_rows`) is said in the editor's error line. A card's miniature
(`ListPreviewPyramid`, `features/lists/components/list-preview-pyramid.tsx`)
is the five rows in the frame's twelve columns, each place two of them,
so the bottom row spans the frame and the five share its height; a cover
fills its place and is cropped to it (about 42 by 17px in a 266px card),
since a 3:4 cover in rows that short was 13px wide and left two thirds of
the frame bare. The card hands it its frame (`listPreviewFrameClass`),
since the card imports it.

Dragging in the editors (the tier list's covers and tiers, its pool and
the pyramid, a list's cards, a bingo card's cells) runs on one engine,
`components/shared/drag` (2026-12-05, after the owner's recording of the
tier list: the page crawled up while the pointer rested at the edge, the
ghost sat away from the pointer and over the header, and the drop landed
on the line above). Pointer events, so a mouse, a pen and a finger take
one path: a mouse or a pen drags after 5px, a finger after holding still
for 320ms, so a swipe over the covers scrolls the page; a hold let go
without moving opens the site's menu, as a long press did; on a grip made
only for dragging (a tier's, a list card's) a finger drags as it moves.
The ghost is a copy of the item in the body, on `--layer-float`, held at
the point it was grabbed. Targets come from rectangles measured at the
start and after a scroll, read once a frame (`drag-geometry.ts`,
unit-tested): in a wrapped row the line the pointer is on is found first,
then the place along it; the gap between two rows belongs to the nearer
one. Where it lands is a line (a ring for a swap) drawn over the page, so
nothing reflows while the pointer moves; the zone under it wears
`data-drop-over` and the item `data-drag-source` (a tier list cover closes
up, a tier or a card fades). Near an edge the page, or the scrolling box
under the pointer, scrolls instantly (`behavior: "instant"`: the page's
smooth `scroll-behavior` restarted a glide every frame), only towards
where the pointer has headed, easing in over 400ms, then faster the closer
and the longer. Let go away from every zone, or Esc, and it glides back.
The keyboard: Space or Enter lifts a focused item, the arrows move it (up
and down a line at a time, across zones), Space or Enter drops it, Esc
puts it back, each said through a live region in three languages. Reduced
motion drops the lift, the tilt and the glides.

The pool has a filter (2026-12-05, a friend of the owner's: "esconder
coisa que ta no backlog ou no pausados", and "deletar a existencia de algo
da pool ... tipo o chess.com"). "Filtrar", beside "Adicionar jogo", leaves
out shelves of the editor's library (Backlog, Pausados, Abandonados, Lista
de desejos, as the library's shelves mean them; `pool-filter.ts`), a
choice kept in the browser for every board. A library game's context menu
offers "Tirar da pool desta tierlist", which takes it out of this board's
pool for this editor and leaves the library alone (`tierlist_pool_hidden`,
0149); the same filter's last line shows those games again, dimmed and
grey, and a click puts one back.

An empty pyramid says so as a pyramid (2026-10-31; it said "Tierlist
vazia" under a chip reading "Pirâmide"): "Pirâmide vazia", "Nenhum jogo
na pirâmide ainda." ("Empty pyramid", "Pirámide vacía") with the chip's
`Pyramid` icon, from `TierlistEmpty`, which draws a board of rows'
"Tierlist vazia" too. The board's placeholder follows what the page
already knows before the board is read. The header's count
(`live_ids`, the games on the board, not the pool) says whether there are
any, so a board of either shape with none, read rather than edited, waits
as that empty state: the whole board stood in for it, and the comments
under an empty pyramid jumped 406px up at 1440px when it arrived. Opened
to be edited (`?edit=1`, as every new board is from the create form), the
placeholder is the editor's frame, as the bingo card's is
(`TierlistSkeleton editing`, also what the board shows while the editor
reads the pool): the bar over the board, the rows as the editor draws
them, and the pool. Its parts come from the editor's own strings in
`tier-board-classes.ts`: `tierEditRowClass`, `tierEditToolsClass`,
`tierEditLabelClass`, `tierLabelToolSizeClass`, and the legacy
`editor.css` names of the bar and the pool (`tierEditorBarClass`,
`tierSaveStateClass`, `tierPoolClass`, `tierPoolGamesClass`), named once
so a move to utilities changes the editor and its placeholder together.
The bar draws the hint's second line while its content box (the bar
less 30px of padding and border, which its container query measures) is
under 30.6rem, where a pyramid's hint in Portuguese (477.3px of text and
the 12px gap before the save state) takes two; the English and Spanish
hints fit one line from 465px and 454px, so between those and 490px the
placeholder draws a line the editor does not. A board of rows' hint is
one line at any width. A pyramid's colour blocks hold the pencil, the
name and the count unseen, so its rows are the editor's 100px at 390px
rather than the places' 89px (108px under a finger). A board of rows has
its tools and "Nova tier", its rows without covers when the count says
none. The pool has its header and one line of covers. That line is a
guess: the pool's real height is the owner's library's, which the page
cannot know before it is read, so a longer pool still pushes the comments
down when the editor arrives (117px at 1440px and 208px at 390px for a
13-game pool). The placeholder never carries `.tierlist-editor`, which
the specs wait for as the editor's arrival.

**A bingo card** (2026-10-30; the owner: a 5x5 card of games, every reader
marking their own). A list of kind BINGO has a page branch of its own (the
list's header, a `Grid3x3` chip reading "Bingo", the action row with
"Baixar", the owner's workspace, the comments' "Converse sobre este
bingo") and a feature of its own, `features/bingo`. The card is drawn from
`bingo-classes.ts`, read by the board (`BingoBoard`), the editor
(`BingoEditor`) and their placeholder (`BingoSkeleton`, the page's
Suspense fallback, the row over the card and 25 `skeleton-block` cells in
the same frame; on a card opened to be edited, as every new one is from
the create form, the editor's hint panel over it and the "Adicionar jogos"
row under it instead, so the card does not move when the editor arrives;
and on a card the list's items say holds no games, read rather than
edited, the empty state the card will draw, `BingoEmpty`, "Bingo vazio",
where the whole card stood in for it and the comments jumped 545px up at
1440px):
a panel at the cards' 12px, centred and never wider than
580px, holding five columns of cells at a cover's 3:4 (about 107 by 143px
on a desktop, 68 by 91px on a 390px phone). The free centre is the
accent's wash with the uloggd mark and "Livre" ("Free", "Libre"), always
marked; an empty cell is a quiet dashed outline. Every reader marks their
own card: each game is a `Toggle` (`aria-pressed`, named by the game and
its row and column), a mark being the accent over the cover with a check in
a disc that settles in as the press lands, and every cell of a completed
row, column or diagonal, the centre with it, is edged in gold inside the
cell (`inset-ring-gold-edge` on a layer over the cover, which would paint
over the cell's own shadow). The edge has a token of its own,
`--achievement-gold-edge` (`gold-edge`), since it is not text
(2026-10-31): the dark themes give it the text gold itself, and light,
whose text gold is darkened to #775e17 for 4.5:1 and read as bronze
around a cover under a mark's blue, gives it #b08a1e, 3.23:1 on the white
panel between the cells, over the 3:1 a graphic needs
(`colour-contrast.test.mts`). "BINGO!" is text on the page's surface and
keeps the text gold. Over the card, "12/24 marcados", "BINGO!" in a
gold pill once a line is complete and how many past one; a signed-in
reader has "Marcar os que joguei" (the games on the card they played, as
the list's played count reads their library: completed, on hold or
dropped), switched off while it would mark nothing more, and a visitor is
told their marks stay in the browser. On a phone that button or line sits
under the count's line, which is as tall as the pill, so "BINGO!" arriving
never pushes it to a second line and the card down under the finger that
marked it; from 621px it sits at the line's end. The lines and the count are the
downloaded picture's own (`bingo-lines.ts` on `board-image-model.ts`,
unit-tested), so the page and the picture never disagree. A signed-in
reader's marks are the account's (`viewer_marks` in the list's read, so
the server draws them), shown at once and sent whole a moment after the
last change (`PUT /lists/{id}/marks`, one at a time, the newest set sent
again when it moved on while one was out); a refusal keeps them on the
card and says so under the row with "Tentar de novo". A visitor's are in
local storage per card, read through `useSyncExternalStore`, whose server
answer is no marks, so only the stamps change once the page is in the
browser and nothing moves. The editor, for the owner and the people they
invited, keeps the board's cells: an empty cell opens the picker for that
cell, and "Adicionar jogos" under the card opens it to fill the first free
cells one after another (`BingoPicker`, the editor dialog: the editor's
library filtered as they type and the whole catalogue from two letters, a
game on the card shown as "Na cartela"). A game is chosen by pressing it,
pressed again or Esc to let it go; chosen, "Remover" and "Cancelar" take
the place of "Adicionar jogos" under the card, and the bar over it says
what a press does now, in three lines kept on a phone and two wider so the
card never moves when the words change. On a full card, where there is no
empty cell and "Adicionar jogos" is off, it says the card is full and what
is left (`bingoEditorHint`): the owner moves or removes a game, a
collaborator removes one they added, or is told none of them is theirs. Only the owner moves games, by
pressing a game and then another cell (onto a game the two swap) or by
dragging it there: a mouse or a pen as it moves, a finger after holding
the game for a moment (the shared drag engine's long press), so a swipe
over the card, which is most of a phone's screen, still scrolls the page.
A collaborator's view of the owner's picks is pictures. Each change is shown
at once and written behind, queued with the list's other writes
(`queueListSave`), and a refusal puts the card back and says why in the bar
("A cartela já tem 24 jogos."). The header's "Baixar" draws the card on
screen with the reader's marks (`bingo-snapshot.ts`): the card hands it
what it shows as it changes, since the header goes out before the card and
the marks change faster than they are saved. A list card's miniature
(`ListPreviewBingo`, `features/lists/components/list-preview-bingo.tsx`)
is the whole card in the frame, five columns across its width and five
rows down its height, each cover cropped to its place as the pyramid's
are, and the free centre's mark sized by its cell; square cells centred
in the frame hid the first and last rows, so a card with its first three
games looked empty. `[data-bingo-board]`, `[data-bingo-cell]`,
`[data-bingo-free]`, `[data-bingo-editor]`, `[data-bingo-marking]`,
`[data-bingo-count]` and `[data-bingo-win]` are the specs' hooks; no
stylesheet names them.

**The board's picture** (2026-10-30; the owner: a "Baixar" like TierMaker's
"Download Image", in uloggd's look). A tier list's action row has
"Baixar" ("Download", "Descargar") after "Compartilhar", for every reader
(`BoardDownload` and `TierlistDownload`, in
`features/lists/components/board-download.tsx`), in the share button's own
classes so the two stand alike. On a phone its word is left to screen
readers: beside the like, the share and a signed-in reader's report it
filled a 390px phone's row to within a few pixels and put it on two lines
at 375px, which the route's one-line placeholder does not draw. It opens a dialog on the skin
(`lg`) that draws the picture and shows it on the inset well, one height
whatever it holds (56% of the window, 34rem at most), the picture
contained and centred in it, so the dialog keeps its size when the
picture arrives, with "Baixar imagem"
(primary; a `Blob` link with `download`, revoked after 30s, as the
account export does) and, where the device can share a file
(`navigator.canShare({ files })`), "Enviar"; a spinner while it draws and
`LoadError` with "Tentar de novo" when it cannot. The picture is drawn in
the reader's browser on a 2D canvas (`features/lists/export`), with no
dependency and no server: it costs the replicas nothing, it can only draw
what the page let this reader see (drafts and private lists included),
and a bingo card carries the reader's own marks. The model it draws
(`BoardImageModel`, `board-image-model.ts`) is one of three shapes, tier
rows, a pyramid's centred rows with their empty places, and a bingo card's
five by five cells with the free centre (the mark and "Livre"), the
reader's marks stamped (the accent over the cover and a check) and the
completed lines edged in gold, with "BINGO!" and the count in the header.
Its geometry is pure and unit-tested (`board-image-layout.ts`): 1200 points
wide, the list's name in Inter 800 on up to two lines and "por Nome
@usuario" over the board, the uloggd mark and uloggd.com at the foot; the rows are
the board's at 1024px and up, a little larger (a 134pt colour block, ten
90 by 120 covers to a line, tinted 8% and edged 22% with the tier's colour,
the name stepped by its length as `tierNameClass` does, over its count).
The colours are the share cards' dark palette, fixed (`IMAGE_COLOR`, held
to `OG_COLOR` by a test), since the picture goes into other people's
chats and themes. The type is the page's own Inter (`--font-inter`, waited
for with `document.fonts.load`), and an emoji or another script in a
tier's name falls back to the system's fonts; an x between two digits is
kept from Inter's multiplication sign with zero-width non-joiners
(`keepAsTyped`), since a canvas cannot switch contextual alternates off.
Covers are fetched with CORS (IGDB answers `*`) six at a time, at the IGDB
size the tile is drawn in pixels (`igdbCoverAt`, the cards' rule); one that
fails or takes over 10s is its tile with the game's initial. The canvas is
drawn at twice the points, or less when that passes 16 million pixels
(`exportScale`), the most iOS Safari draws, so a board of a thousand games
still comes out.

**Pictures to post** (2026-12-06, for The Game Awards' week: an awards
edition and a year in games as an image people post on X, Instagram and
Reddit, each one carrying the site). What every downloaded picture shares
moved out of the lists into `components/shared/picture`: the palette and
the text rules (`picture-layout.ts`: `IMAGE_COLOR`, `wrapText`,
`keepAsTyped`, `igdbCoverAt`, the formats and `fitRows`), the canvas
(`picture-canvas.ts`: the typeface wait, covers six at a time with the
10s timeout, the pen, a cover, the mark and the foot) and
`PictureDownload`, the dialog. The board's picture is drawn with them
and comes out as before. "Baixar imagem" ("Download image", "Descargar
imagen") stands after "Compartilhar" on a published edition
(`AwardImageDownload`, its word left to screen readers on a phone, as the
board's "Baixar") and on a year that has anything in it
(`YearImageDownload`; the toolbar's share and picture share a row under
the year on a phone, half each, and sit at its end from 621px). Its dialog
is the board's, with a choice of format above the well: a post (1080 by
1350, 4:5) or a story (1080 by 1920, 9:16, with 250px kept clear top and
bottom for the story's own header and reply bar). Both are drawn at their
own pixels on the share cards' dark palette with the accent's light from
the top corner, and end on the mark, "uloggd.com" and the page's path in
the muted colour. An edition's (`features/awards/export`) opens on its
kind and year in a pill ("Previsões · 2026" in the accent,
"Meus vencedores · 2026" in gold), its name and "por Nome @usuario",
then each category numbered with its winner or prediction and cover
("Sem palpite" or "Sem vencedor" on a dashed tile when it has none): one
column of large rows while they all fit, then two columns, then two
smaller, and past that "+N categorias em uloggd.com/awards/<id>"
(`fitAwardCategories`). A year's (`features/profile/export`) is
"Retrospectiva", "2026 em jogos" and the person, the page's games,
finished and logged time (`playtimeHours`) in cards, the game of the year
edged in gold, and the finished shelf in whole rows (seven to a row in a
post, five in a story), its last place "+N" when the year finished more
(`fitFinishedTiles`). Each picture is drawn from the page's own data for
this reader, the year's words and figures written by the page itself, so
it can hold nothing the page did not show them.

**Duplicating a list** (2026-11-26; the owner: "adiciona a feature de ter
como duplicar lista no uloggd"). Every list's like and share row ends in a
"..." (`ListMoreActions`, `features/lists/components/list-more-actions.tsx`,
"Mais ações"), on all four kinds and for every reader, the owner
included, once per page. It holds "Duplicar" ("Duplicate", "Duplicar") and,
for somebody signed in who does not edit the list, "Denunciar lista": the
report button that stood in the row moved in here, as a shot's, a clip's,
a comment's and a profile's secondary actions sit behind the same dots.
The row had no room for a fourth button: a three-figure like count,
"Compartilhar", "Baixar" as its icon and "Denunciar" took 345.6px of the
348px a 360px phone has; the square trigger (32px, the like's height,
corners and `border-edge`, no larger touch size so the row stays level
with the like and its placeholder) takes about 64px less than the report
did, so a reader's row is shorter than before and the owner's gains the
one control. The route's placeholder draws like, share and the square for
every reader (`ListDetailSkeleton`). "Duplicar" opens a small confirmation
(`sm`, the block dialog's model) saying the copy is a private draft of
the reader's own, because each press makes a list; it posts the name as
"<nome> (cópia)" in the reader's language, cut by characters to 100
(`listCopyName`), keeps its button busy until the copy's editor
(`?edit=1`) takes over, and says a refusal inside the dialog
(`listDuplicateFailure`: the hourly list limit with the wait, a list gone
or no longer visible, anything else). Signed out it is a link to sign in
and back, as the like is. A copy of somebody else's list shows "Baseada
na lista de @fulano" under its author (`ListOriginLine`, 12px dim, the
author's handle in white, one truncating line), linking the original,
only while the API says the reader can still see it.

**The wallet** (2026-10-21; the owner: "melhorar a pagina da carteira
tambem /wallet e MUITO importante"). `/wallet/[username]` is utilities: the
body's frames are class strings in `features/wallet/wallet-classes.ts`,
read by the page and its placeholder (`WalletBodySkeleton` and
`HistoryBodySkeleton`, `wallet-skeletons.tsx`), and what the history and
the odds work out is `wallet-history.ts`, pure and unit-tested. Under the
workspace hero (its third counter is the draws so far, "Sorteios", public as
the ledger is, where the level was until the levels left, so the
placeholder keeps its three), the body takes the whole width as
the lists' does (the reviews' `reviews-workspace` column, 1600px at most,
stopped it 73px short of the hero at 1920px): the collection, the history
under it, and from 1024px a rail beside both (19rem, 21rem from 1280px, the
journey's); below that one column, in the order collection, next mineral,
history. The collection is six cards at 12px, three to a row until its
column is 768px wide (`@container`) and six from there, where six stacked
cards took 500px of a phone: the mineral on its halo (48px, 64px from
621px), the amount at 20px and then 24px, the name. A mineral not held yet
is a dashed slot with the neutral silhouette. Every mineral is drawn by
`MineralArt` (`mineral-art.tsx`), which in the light theme gives the picture
a thin edge in the text colour, since the pale diamond vanished on white and
on a grey tile. The rail's card is the next mineral ("Próximo minério",
2026-10-21): how far along, as a percentage ("50% do caminho") and a bar
drawn at that same figure, floored and never 100 before the draw
(`drawPercent`), then one sentence on what counts (the library, sessions,
reviews, lists, journeys, the gallery and comments); no points and no
level, though the bar still reads the standing for its maths. Then "Chance
em cada sorteio", each mineral's chance
from the database's weights drawn as the list statistics draw a breakdown
(an accent bar from one baseline against the likeliest, never under 3%, the
rows a subgrid so the bars line up in every language), the figure in the
reader's language (`formatOdds`: "8,0%", where `toFixed` wrote "8.0%");
the 11px chip on each card that said it is gone. The owner's history is
grouped by month in the reader's zone (`historyMonths`, through
`localFormatter`; it is read in the browser), each month a panel of rows of
one height on two lines: what happened and when, then where it came from
and what changed, in chips (`text-success` coming in, `text-dim` going out).
A draw's tile is tinted with its mineral's colour and its row names the
mineral, the second line saying "Sorteio" (it said "Ouro no nível 4"
until 2026-10-21); a transfer's row is the other account's link, whose
`after` covers the row (a 70px target where the name was 17px). The filter over it (Tudo, Sorteios, Transferências) is
toggle buttons, `aria-pressed` on the tab classes, since it filters one
list rather than switching panels; an empty filter says so in its own words,
and "Mostrar mais" is `buttonClass`. When the owner's visit claims a draw
still owed, the page is asked for again (`router.refresh()`), so the cards
and the counters include it (they had waited for a reload), and the
shell's mineral notice tells it. A signed-in
visitor's "Enviar minérios" is the hero's call to action (`SendMinerals`
with `variant="hero"`: the large primary button, the whole row on a phone),
and the route's placeholder draws it for a reader signed in. The send
dialog's body is utilities between the editors' two bars (the note a
`fieldClass`, the steppers `iconButtonClass` in a control's edge, the
answers `dialogFooterBarClass`), so the `.send-minerals-*` and dead
`.mineral-wallet` rules left `profile.css`, and `stylesheet-order.test.mts`
keeps either file from naming them again; `send-minerals-dialog` stays on
the popup as the specs' hook. The profile's trigger keeps the profile's
42px look, in utilities. The owner's profile claims a draw still owed too
(`ClaimMinerals`, the quiet fallback now that the database pays on write)
and hands what it paid to the shell's mineral notice rather than drawing a
notice of its own. The header's
wallet button, the wallet's only door, marks its page with `aria-current`
and draws it as the sidebar marks its item, from inside the link
(`WalletHeaderAnchor`), because `.header-wallet-link` is the header's
unlayered shared rule.

**Contato** (2026-10-21; the owner: "o Contact/Contato deveria ter uma
pagina"). `/contact` is a form to the team, sent signed in or not, in the
frame of the owner's two references: one standalone frame at 16px
(`contactFrameClass`, in `features/contact/contact-classes.ts`, read by the
page and its placeholder), the form on one side and a panel on the other
from 1024px, stacked with the form first below that, 1180px at most and
centred. The form's side opens with the in-app title (`pageHeadingClass`)
and its lead; the subject is six choice tiles (the choice card's tokens,
the icon over the name, two to a row on a phone and three from 621px, so
none is alone on a row), then the name (optional) and the e-mail side by
side from 621px, the message (a `fieldClass` textarea that grows from the
base style, with its count), one primary button the frame's width, and the
address for business under it, centred, its icon in the text's first line
so a phone's wrap keeps it beside its words (2026-10-22). "e-mail" never
breaks at its hyphen (`keepEmailWhole`, a span that does not wrap: none of
the typefaces the site loads has the non-breaking hyphen, U+2011). A hint or
an error sits outside its label,
so it describes the field without becoming its name. The form mirrors the
database's rules (`contact-message.ts`, unit-tested against the migration's
subjects and address pattern) and says what is wrong under each field from
the first attempt to send, the first such field taking the focus; after a
refusal it shows the field the database named (`fields_invalid`), the wait
in minutes or hours (`rate_limited`), or the address to write to instead.
Sent, it gives way to a thank-you that says where any reply will go, its
title taking the focus. The panel is the accent's wash, as the about page's
asides, with the about hero's feature tiles fading over its top from 1024px
(the placeholder draws them too: they wait for nothing), the ambient
decoration (`AmbientBackdrop`, see "Motion") in the panel's first item, a
box the layout sizes rather than a guess at the words' height: from
1024px all the panel has above its words, drawn from below the tiles'
fade, and up to 1024px, where there are no tiles, a band over the words
(2026-10-22), and, at its foot,
where a message goes and the two pages that already answer some questions
(the safety centre and the API documentation). The footer's Contato and the
about page's "Falar com a gente" lead here rather than to a `mailto:`; the
other pages' addresses (safety reports, appeals, branding, the legal texts)
keep theirs.

## Lists: scrolling or pages

Decided 2026-12-05 (the owner left it to us): a list either grows as the
reader scrolls or is cut into numbered pages, by what the reader does with
it, and every list of a kind behaves the same.

- **It grows as you scroll** when it is a chronological feed or something
  browsed by eye, where the position means nothing and people keep going:
  activity feeds, a profile's reviews, journal and runs, followers and
  following, notifications, the Galeria's shots and clips, drafts, GIF
  results. The address names no page (`?page=7` on a feed would land a
  shared link in the middle of nothing).
- **It has numbered pages** when people sort it, filter it, jump around in
  it, share where they are, or need to reach the footer under it: catalogue
  and entity search, the library and its series, the moderation queue and
  the audit log, settings lists, the lists index, and anything a search
  engine indexes by page. The page is in the address with the filters
  beside it, and any change but the page goes back to page 1.

**The growing list** is one hook and one footer,
`components/shared/infinite-list.tsx`: `useInfiniteList` takes the first page
(from the server or `useApi`), how to read the next (a cursor or a page
number, whichever the route takes) and how to name a row, and
`InfiniteListFooter` sits under the rows. One request at a time; each row
drawn once, so a page that overlaps the one before (rows arriving while
somebody scrolls) adds nothing twice; a new key (the filters) or a first
page read again starts over. The footer's observer asks for the next page
1200px before the end is in view, and again after each page while the end
is still near; it watches the window, or the scrolling box around the list
inside a popup. "Carregar mais" stays under the rows for a keyboard, for a
browser without the observer and for whoever gets there first, and keeps
its focus while the page loads. Placeholder rows in the list's own layout
(`skeleton`) stand where the page will arrive; a failure keeps every row
loaded and offers "Tentar de novo"; once more than one page was read, the
end says so ("Você chegou ao fim.", or `endNote`). The pages loaded and
the scroll position are kept in `sessionStorage` by address and list
(`infinite-list-memory.ts`) and given back only when the reader returns
with back or forward, never on a link or a reload; a popup passes
`keep: false`. Feeds that change while read page by cursor (activity,
connections, notifications); the runs, drafts, the Galeria and KLIPY page
by number, which can repeat a row (drawn once) but not lose one unless one
is deleted meanwhile.

**The numbered pager** is `components/shared/pagination.tsx` for a client
list (`onGo` puts the page in the address) and `page-links.tsx` for a
server list paged by `?page=`. One look: the pager's buttons are 40px,
`border-edge` on `bg-raised`, the current page `bg-brand-wash`. On a phone
the counter takes its own line and the row holds first and last as arrows
around the page and its two neighbours, 216px at most; from 621px the
counter, the words "Primeira" and "Última", two neighbours each side with
the gaps, and the jump box share one line. Turning the page scrolls to the
list's top: the nearest `data-pagination-scope` holds a
`data-pagination-start`, kept below the sticky header by its scroll margin.

| Page                                                                    | Before                                  | Now                                                  | Why                                                                                     |
| ----------------------------------------------------------------------- | --------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------- |
| A game's logs (`game/[slug]/logs`)                                      | "Carregar mais" (`LoadMoreActivity`)    | grows as you scroll                                  | a feed, newest first                                                                    |
| A profile's reviews, journal and activity blocks (`reviews/[username]`) | "Carregar mais" (`LoadMoreActivity`)    | grows as you scroll                                  | a feed; the profile's own files use `LoadMoreActivity` and follow it                    |
| A profile's runs (`ProfileJourneys`)                                    | "Carregar mais", pages by number        | grows as you scroll                                  | browsed, not looked up                                                                  |
| Followers and following (`u/[username]/connections`)                    | "Carregar mais", by date                | grows as you scroll; a search stays one answer of 60 | a list of people read top to bottom                                                     |
| Notifications (the bell)                                                | the newest 40, nothing older            | grows as you scroll, by cursor                       | a feed; the API gained `before` and `next_cursor`                                       |
| Galeria (`gallery/[username]`)                                          | numbered pages, `?page=` in the address | grows as you scroll; an old `?page=` is dropped      | pictures browsed by eye; the filters stay in the address                                |
| Drafts (`drafts`)                                                       | "Carregar mais", by number              | grows as you scroll                                  | a short personal feed, newest first                                                     |
| GIF picker (comments)                                                   | its own observer                        | the shared list in the picker's box, `keep: false`   | the same mechanics; a GIF on two pages is drawn once                                    |
| Comments and replies                                                    | the whole thread                        | the whole thread                                     | the API answers a tree, sorted and anchored (`#comment-…`); paging it would break links |
| Home feeds                                                              | a fixed shelf (18 posts)                | unchanged                                            | a sample with links to the full pages                                                   |
| Catalogue and entity search (`search`)                                  | numbered                                | numbered, the shared look                            | sorted, filtered, shared by address                                                     |
| Library and its series (`library/[username]`)                           | numbered                                | numbered, the shared look                            | large, sorted, filtered                                                                 |
| Library copies                                                          | "Carregar mais", by cursor              | unchanged                                            | numbered pages need an offset on `/library/copies`; a follow-up                         |
| Lists index (`lists/[username]`)                                        | "Carregar mais", by offset              | numbered, `?page=` read by the server too            | sorted, filtered, filed in folders                                                      |
| Moderation queue and audit log (`moderation`)                           | numbered, no jump box                   | numbered, the shared look                            | staff jump around and come back                                                         |
| A run's sessions (`journal/[id]`)                                       | server page links                       | server page links, the shared look                   | indexed by page; the address matters                                                    |
| Awards index (`awards`)                                                 | "Carregar mais", by number              | unchanged in this pass                               | sorted and filtered, so numbered; its owner moves it                                    |
| Settings: requests and blocked accounts                                 | "Carregar mais"                         | unchanged in this pass                               | a settings list, so numbered; its owner moves it                                        |

## Comment threads

Every conversation is drawn by one component, as a thread with lines
between avatars (decided 2026-10-25): `CommentThread`
(`features/comments/components/comment-thread.tsx`) under a review, a list
and a tier list, a shot and a clip, a session and a published edition of
awards, on the profile wall, and under a comment opened on its own page.
The sections around it (`ContentComments`, `ProfileComments`) keep their
frame, heading, composer (`CommentComposer`), notices and data; the state
and the writes are one hook (`useCommentThread`), which settles a write
once the thread read again shows it (the item's fetch or the wall's route
refresh), and the tree is plain logic (`comment-tree.ts`, unit-tested).
The two lists had drifted apart: the wall hid every comment's actions while
one was edited, drew an empty footer under a removed comment and drew a
like on the author's own comment that did nothing when pressed; under an
item the line began below a comment, attached to nobody. The look is
utilities from `comment-thread-classes.ts`, which the placeholders read
too.

**Liking your own** (decided 2026-10-26; the owner: "curtir tudo que for
seu é permitido sem restrição"). The like under a comment is a button for
every signed-in reader, its author included, as on every post, in every
thread, on the wall and on the comment page (`CommentLike`, `canLike` in
`useCommentThread`); only a signed-out reader sees a plain count. The
merged thread had drawn the author a plain count instead. The database
notifies nobody of a like on one's own comment and grants nothing for it
(`docs/architecture/database.md`).

- **Lines.** 2px in `line-strong`. A line hangs from the centre of a
  comment's avatar (it starts under the picture, which sits above it)
  while anything hangs under the comment: replies, the reply box, a reply
  being sent, a fold's or a continuation's row. Each joins it with an elbow
  rounded at 10px that ends 4px before the reply's avatar, at the avatar's
  middle, and the line goes on past a reply only to reach the next one. The
  lines are translucent, so an elbow beside a rail leaves its first 2px to
  the rail (`clip-path`) rather than drawing over it. Every measure is in
  rem, as the avatars are, so the lines stay on the avatars at every
  reading size. A removed comment and a parent the reader cannot see keep
  the avatar's place as an empty dashed circle, so the lines meet there
  too.
- **Steps.** A first comment's avatar is 32px; a reply's is 24px on a phone
  and 32px from 621px. A level steps in 28px under a first comment on a
  phone, 24px under a reply, and 32px from 621px, so on a 390px phone,
  inside the page's 12px gutters, the third level's words have 281px, and
  nothing scrolls sideways at 320px (the names are cut, `min-w-0`).
- **Levels.** Three are drawn in place (`INLINE_LEVELS`). A comment on the
  third that has replies ends in "Continuar conversa · N respostas", a link
  to its own page (`/{lang}/comment/<public id>`), N counting every live
  reply under it. Reply shows wherever the database takes one
  (`canReplyAt` with `COMMENT_LEVELS`, six levels on posts and on walls),
  and the reply box opens one step in, under the comment, saying
  "Respondendo a {nome}". What the reader has just posted is drawn wherever
  it lands, past a fold or below the third level.
- **Folds.** More than three replies show the first two and "Mostrar mais N
  respostas", which opens them in place; a fold the reader opened stays
  open.
- **Hidden parents.** A reply whose parent the reader cannot see (a blocked
  or suspended author) hangs under "Este comentário não está disponível."
  on the first level, rather than standing as a comment of its own.
- **Opening a comment.** Its time is a link to its page, the whole date in a
  `Tooltip` ("14:32 · 25 de out. de 2026"); the more menu has "Abrir
  comentário", and "Copiar link do comentário" copies the page's address. A link to
  `#comment-<id>` (older notifications and reports) opens the folds on its
  way and marks the comment with `data-highlight` (a tint that arrives with
  a flash, `comment-notification-highlight` in `formats.css`; the second
  mark, a `:target` outline, went). A comment below the third level, or on
  a wall not among the thirty conversations it loaded, sends the reader to
  its page with `router.replace` (`useCommentLanding`): the wall used to
  wait fifteen seconds for it and give up.
- **Actions** (decided 2026-10-26; the owner, on the opened comment's bar:
  "não faz sentido ter o botão responder ali se logo abaixo ja tem a caixa
  pra vc comentar, olha as incoerências e redundâncias"). One model on
  every surface, each action once per comment (`CommentActionsRow`): the
  like with its count, Responder where an answer is written in place, and
  the more menu (`profile-comment-more`, the row's bordered button, held
  while open) with everything else, from `useCommentMenu` in groups
  between separators: "Abrir comentário" (not where the row already goes
  there: on the comment's own page, and on an earlier comment of a page's
  chain, whose Responder opens its page as its time does) and "Copiar link
  do comentário" (stays open to say "Link copiado"; the right-click
  menu's name for it too, since over a comment that menu also offers
  "Copiar link" for the link under the pointer); Editar for its author and
  Excluir for its author or the item's owner; "Denunciar comentário" for
  another signed-in reader, with a wall's "Bloquear usuário" (`menuExtras`
  from `useCommentBlock`, `comment-block.tsx`, on the wall and on a wall
  comment's own page, the profile's question in `CommentBlockDialog`); and
  "Moderar" for staff on somebody else's comment (`useStaffRemovable`).
  Excluir, Bloquear and Moderar take the danger tone. A row that opens something runs once the menu has closed
  and given the focus back (`onOpenChangeComplete`), so the edit form or
  the dialog takes it. Excluir asks first, in the site's confirmation
  (`ConfirmDialog`), busy until the thread read again shows the comment
  gone; it used to be a bin that armed itself for four seconds. Moderar
  opens the staff removal as a dialog (`StaffRemoveDialog`, the popover's
  reason and saved reasons). `CommentThread` holds the three questions
  (delete, report, moderate) once for the conversation. The right-click
  menu offers the same rows: the menu's actions are also hidden buttons in
  the comment (`hidden`, `tabIndex={-1}`, `data-context-menu-only`), which
  `site-context-menu.tsx` takes although they are not drawn, named by
  their words, with the same danger tone. A refusal for the account's
  limit (`rate_limited`) says "Você comentou muitas vezes. Aguarde um
  pouco." (`reasonOf` names it by its code; a like's says "Você curtiu
  muitas vezes"). Responder shows its icon alone below 700px (the word for
  screen readers and the right-click menu, a `Tooltip` for the pointer),
  so a third-level reply's row holds on a 320px phone. The like is the
  heart alone until its first like, in a button one figure wider than the
  heart (`commentLikeWidthClass`, the heart in its middle): the first count
  used to push Responder and the more menu along by the figure and its
  gap.
- **The opened comment.** `CommentArticle` with `size="focus"` is drawn
  as Twitter draws an opened post (2026-10-26): a 48px avatar, the name
  with its verified mark over the handle, the words at 17px in the text
  colour at a reading measure (40rem, about seventy letters, since the
  column reaches the rail), the whole date, then the thread's row with no
  Responder (its box is right under it): the like and the more menu,
  side by side over a hairline that ends the comment
  (`commentFocusActionsClass`). No line of counts: the likes are on the
  like and the replies on the "Respostas" header; the line said them a
  second time and a first like pushed the row 44px down under the
  pointer. They were a bar spread across the comment in thirds,
  Responder, the like and "Copiar link", with another menu in the header.
  Its replies are a `CommentThread` whose levels count from it
  (`rootParent`, `baseDepth`).
- **The comment page** (`/{lang}/comment/<public id>`, `comment-page.tsx`
  under the route `app/[lang]/(platform)/comment/[id]`). The inbox
  (`comment_path`), push, the moderation console's "Abrir", the context
  menu's "Abrir comentário" and "Copiar link do comentário", a thread's
  time and "Continuar conversa" all open it. It reads
  `GET /api/v1/comments/{id}` as the reader (`getComment`, with their
  cookies): a comment or an item they may not see (private, followers only
  to a non-follower, a blocked or suspended author) is the 404 page, and so
  is a removed comment with no live reply left under it; one that has
  replies keeps its page, its tombstone over them. A uuid goes to the
  public id with a permanent redirect, only after that read, so it never
  says a hidden comment exists. The metadata is `noindex, follow` (the
  conversation is indexed on its item's page), comes only from a
  successful read, and uses generic words for a removed comment, a spoiler
  or a GIF alone. It is an item's page in the site's frame (2026-10-26;
  the owner found the bare 640px column "muito feio e mau feito", half of
  a 1280px window empty): the gutters and top of every page, the
  conversation in a panel (12px, `border-edge`, `bg-panel`, a review's
  and a session's card surface), the replies under it in a section of
  their own, and from 1024px a rail beside them at the journey's, the
  wallet's and a company's widths (19rem, 21rem from 1280px, at the
  content's right edge, the conversation taking the rest: a 48rem cap left
  a 1920px window's middle empty again; the opened comment's words keep
  their own measure instead, and a review's page caps nothing). The item's card
  (`CommentContextCard`, a single link and no back control, to the item's
  page at `#comment-<the first comment of the chain the reader sees>`) is
  first in the markup: first and compact on a phone (the picture, what the
  item is in the accent, its name and "por @ana"), the rail's card from
  1024px (a 64px cover, a shot's or a clip's frame across its top, the
  name on two lines, whose it is with their picture and the verified mark
  as a picture, and the facts that hold: spoilers, sensitive, who may
  comment when that is not everybody, "Você segue @ana"). In the panel:
  the earlier comments in one chain, not stepped in, folded past three to
  the first, "Mostrar N comentários anteriores" and the parent, under a
  placeholder when the chain stops at a comment the reader cannot see; the
  opened comment; the reply box, from 621px the reader's picture beside
  "Responder a @ana" (the handle in the accent) and the field (on a phone
  the field has the row, since a touch screen keeps 130px of it for its
  buttons; inside the panel it is 266px on a 320px phone, and its row of
  spoiler mark, counter and Responder takes 290px, 297px in Spanish, so
  below 19rem the button shows its icon alone at the row's end,
  `narrowSubmit`, rather than wrapping onto a line of its own at the
  left), or why there is none as
  the site's inset notice with its icon. The box follows `replyState`
  (`comment-permission.ts`), so a wall set to "nobody" stays closed to its
  owner here too, as the wall offers them no box. A wall's comment offers the
  wall's "Bloquear usuário" here as on the wall; once the opened comment's
  author or the wall's owner is blocked the page has nothing left to
  show, and the reader goes to the wall (`#profile-comments-title`), which
  reads itself without them; blocking anyone else reads the conversation
  again. The replies' header is
  the item threads' heading and count badge, "Respostas", with
  "Ordenar respostas" at its end once two conversations start under the
  comment: Twitter's menu (`CommentSortMenu`, `DropdownMenu` with its
  title and radio rows, the chosen one ticked in the accent), Relevantes
  (the default: the opened comment's author's own replies first, then
  likes plus twice the live replies in the branch, a tie to the newer),
  Recentes (newest first) and Mais curtidas (likes, a tie to the newer).
  Only the first level moves; each branch stays oldest first, and a reply
  the reader has just posted leads until the conversation is next loaded.
  The order ranks by the likes and branches as they stood when the page
  loaded or the order was chosen (`replyCounts`, the sort's `counts`), so
  the re-read after a write does not move a branch the reader just
  answered or a reply they liked. A change of order draws the thread anew
  (`key`) rather than sliding it, since a reader who keeps another order
  gets it only once the page is live (the server draws Relevantes).
  The rules are plain logic (`compareReplies` and `buildThread`'s `sort`
  in `comment-tree.ts`, `comment-sort.test.mts`), so an item's thread can
  take the control later; the choice is kept on the browser per reader
  (`localStorage`, read through `useSyncExternalStore`; a choice the
  browser refuses to keep lasts the page and is read before storage, the
  default otherwise). No replies is the inline `EmptyState`. The loading
  state (`comment-page-skeleton.tsx`) draws the same shapes, the rail's
  card from 1024px included, and never animates in.
- **What a comment carries.** `CommentArticle` takes `media` under the
  words, inside the spoiler cover with them, and the composer and the reply
  box take `tools` beside the spoiler mark and `attachment` under the field.
  The GIF button is not one of those `tools`: it sits beside the emoji
  button in the field's corner (`CompactField`'s own `tools`), and the GIF
  picked under the field, small, with "Remover GIF" over its corner
  (rich-text.md, "GIFs in comments").
- **A comment's GIF** (`CommentGifView`, `comment-gif.tsx`, in `media`): a
  box in the GIF's proportions at most 240px wide or tall on a phone and
  300px from 621px (160 by 120 attached in a form), `rounded-10` on
  `bg-inset`, so nothing moves while it loads. KLIPY's JPG still is drawn
  with no referrer, named "GIF: {title}"; over it the MP4, muted, looping
  and inline, fades in once it plays, and it plays only while a quarter of
  it is on screen, fetched the first time it is (`preload="none"` and no
  source before). Under less motion (the system's or the site's switch,
  `useStill`) it is the still with the clip's play mark, a button that
  plays and pauses it. A GIF KLIPY no longer has is a quiet box, "GIF
  indisponível". Behind the spoiler cover it has no box, so it waits there;
  a removed comment never draws one. `data-comment-gif` is the specs'
  hook, and `data-playing` says it is moving. KLIPY's watermark
  (`public/klipy/klipy-watermark.svg`, as KLIPY drew it, its own 0.65
  opacity) sits 6px from the box's bottom-left corner, 11px tall (smaller,
  never cut, on a GIF narrower than the word), over the still and the clip
  and under the play mark, `aria-hidden`; it is inside the box, so it waits
  behind the spoiler cover too, and the "GIF indisponível" box draws none.
- **Hooks.** `profile-comments`, `content-comments`,
  `profile-comment-composer`, `profile-comment-actions`,
  `profile-comment-more`, `profile-comment-reply-action`,
  `profile-comment-pending` and `comment-identity` stay on the markup for
  the specs (the staff removal's dialog is `data-staff-remove-dialog`),
  and no stylesheet may name them
  (`comment-thread-style.test.mts`): an unlayered rule would beat the
  utilities. A comment is `article[data-context-kind="comment"]` with the
  id `comment-<public id>`; the pair holding a thread's place while it
  loads carries `data-comment-loading` and never animates, as a page never
  fades in.

## When a stylesheet is still right

Keep CSS for what CSS does better, and say why in a comment:

- tokens, themes, reset and base (`src/styles`);
- keyframes and animations too intricate for a utility;
- third-party DOM: fumadocs, Base UI internals, the image cropper;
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
  trace, the compact field's spoiler band (at `/22`, below) and the
  moderation console's "Marcado como spoiler".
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
  Comments are the compact Markdown of `RichText` (bold, italic, code,
  lists, mentions): a spoiler there covers them the same way, line by line
  in one group, and HTML the author types is always text. A code block
  whose code holds a spoiler (bars in a tilde fence, as the phase 1 editor
  wrote a covered code block and the texts it saved keep, or in a fence left
  open) is drawn with its marks and no highlighting, in a comment as on a
  review; before 2026-10-24 the comment's block drew the covered words in
  the clear. The source editors put a spoiler's band exactly where the
  renderer covers one (`shared/text/markdown/source-reading.ts`, with the
  patterns of `spoiler-syntax.ts`).
- **The compact field's live formatting** (comments, captions, the bio, the
  thought, the journal and session notes; the owner's decision of
  2026-10-24, docs/architecture/rich-text.md, section 3; the long editor's,
  below, is the same a size up) is Discord's: the
  field holds the Markdown as typed and draws each construct over its own
  characters, by decorations whose utilities are in
  `components/shared/rich-text/source-looks.ts` (each carries its look as
  `data-look`, a line's as `data-looks`). The markers stay, in `text-dim`;
  bold is `font-semibold`, italic `italic`, struck `line-through`; inline
  code a `bg-line` monospace chip at `text-11` (the line tone rather than
  the page's inset: in the dark themes the inset well is the field's own
  fill, where the chip vanished) whose rounded ends and side
  padding sit on its backticks (ProseMirror draws one span per run of
  characters, so the backticks are the chip's ends); a spoiler's words on
  the warning band (`bg-warning/22`, the tone of the trace a revealed
  `SpoilerMark` leaves on the page at twice its strength, since at 10% the
  band was 1.12 to 1.2:1 against the field in the dark themes and read as
  no band; 1.4 to 1.55:1 now, the words on it 9:1 or more, in every theme)
  with its bars dimmed on it, as
  Discord shows a spoiler to its author (it was a black band,
  `bg-black/30` and `bg-black/10` in light, until 2026-10-24: black stays
  for the scrims over artwork, below); a mention semibold in
  `text-brand-bright`; a link's words in `text-brand-bright` underlined, its
  address dim. Whole lines take a look on their own element: a code block's
  lines one `bg-line` monospace band rounded at its two ends (no border, no
  vertical padding; a tab is four columns, preflight's width pinned with
  `[tab-size:4]` on the field and on the page's `pre`, since Tab indents
  inside code since 2026-10-24), a heading `text-13` bold, a quote a 3px
  `border-line-strong` edge in `text-dim`. A table would be monospace with
  its head row semibold, but no field's page keeps a table today (the
  note's drops its tags), so a note's table is only its pipes and its
  delimiter row dimmed. No look changes a line's height: a line in another
  size keeps the text's `leading-[calc(var(--text-12)*1.55)]`. Emoji are
  Twemoji under their transparent glyph, the transparency marked important
  since a look's colour on the same run would otherwise draw the glyph over
  the image.
- **The long editor's looks** (`FULL_LOOKS` in the same file: the review,
  the showcase and the Studio's text block, source editors since
  2026-10-24) are the compact field's a size up, for its 13px text in the
  interface's face (CodeMirror's showcase was monospace) on
  `leading-[calc(var(--text-13)*1.65)]`, the line height every look keeps:
  the inline code chip and the code band at `text-12`, a heading bold at
  16, 15, 14 and then 13px by its level, a quote as the compact field's.
  The showcase adds its own: a game's slugs a `bg-success/12` chip in
  `text-success`, apart from a mention's accent and a spoiler's band; a
  callout's lines a 3px edge in its type's tone (`border-info`,
  `border-success`, `border-warning`, `border-danger` or
  `border-line-strong`), as the page's box; a region (`<center>`,
  `<dark>`, `<pt>`...) a 2px dashed `border-line-strong` edge, neither
  centred nor hidden, since the field shows every region's words; a
  `<details>` a 3px `border-line` edge, its summary's words semibold; a
  ticked item's words `text-muted line-through`, as on the page. The
  edges never meet on one line: the reading gives a line its innermost
  box's look, and none inside a quote.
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

**The one exception: ambient motion.** Two kinds of loop run because a
page is shown: the decoration below, and the sign-in picture's pan after
it. Both are held to the same rules.

**The ambient decoration** (the owner's request of
2026-10-22, on the sign-in card's empty gradient: "vaziozão assim fica
feio"). Where the accent's gradient or wash stands alone, `AmbientBackdrop`
(`components/shared/ambient-backdrop.tsx`) draws thin waves flowing slowly
along themselves, a game pad's four face buttons as outlines (their glyphs
lighting in turn, slowly), and a few game icons, drifting in loops of 16
to 88 seconds. It moves from the page's first paint, which is
why it is named here, and it is allowed because it is not an entrance:

- every part is drawn in its place and at its own opacity in the first
  frame; each loop starts part way through (a negative delay), so nothing
  moves in step and nothing appears from nothing; no step goes under 40%
  of the part's opacity;
- only transform and opacity within that range move, in CSS alone
  (`ambient-*` keyframes in `styles/motion.css`), so the reduced-motion
  stop in `reset.css` (the site's switch and the system's setting) leaves
  each part where it is drawn, a still composition of its own;
- the compositor runs all of it and nothing is painted again while it
  moves: a glint travelling along a dash (`stroke-dashoffset`) repainted
  its line every frame for as long as the page was open, and was replaced
  by the waves (2026-10-22). A wave is two periods long and flows one
  period a loop (half its own length), so its loop has no seam;
- it is decoration only: `aria-hidden`, `pointer-events-none`, no text,
  behind the content of the box that holds it, and kept out from under
  form fields and body text;
- at rest (the still frame reduced motion leaves) no wave crosses a motif
  or a ring of the pad, and a motif is drawn only where it fits whole,
  through its whole loop: a ring cut by a panel's edge or the window's
  read as an accident (2026-10-22). No motif passes under a control or the
  mark through its loop either, and a wave's box clips it only across its
  course, so the box's sway never shows the wave's end (2026-10-23).

Its scenes: `page`, behind the sign-in card, its motifs placed from the
card's edge, each shown from the width where it fits whole in the gutter
(the pad from 1360px, the others from 1280px to 1730px) and hidden below
it (waves and three motifs under the card's foot on a phone, fainter over
the blurred picture); on a window under about 920px tall the pad rises so
its lowest ring keeps above 84% of the page, where the lower waves pass;
`panel`, the card's picture half when there is no picture (a band of waves
and four glyphs up to 1024px, above and below the word and all between the
mark and the way out, which is too tall on a touch screen for a drift over
or under it; from 1024px the large pad, waves and icons, under the scrim);
`dialog`, the first visit's welcome, over its scrim, around its column (a
wave between the mark and the three lines, and from 621px two down the
edges of its lower half) and clear of the close button, gone once the
game's picture has streamed in (`data-access-art` on the picture); its
corner pad, cut by the top and left edges on purpose, is sized in rem as
the top wave's box is placed, its lowest ring always above the wave;
`aside`, Contato's panel, in a box of the panel's own flow above its
words: the pad at the top right, half the room's height, the waves high on
the left and passing under it on the right. A game's
picture is never decorated: it is the panel's and the welcome's whole
point. The decoration's keyframes may be named by that component alone
(`no-page-entrance-animation.test.mts`), and `ambient-backdrop.test.mts`
holds the rest of the above. A new place for it is a new scene in the
component, never these keyframes on a page's frame, hero or cards.

**The sign-in picture's pan** (the owner's request of 2026-10-24: a
landscape picture covering the panel's tall box showed only its middle,
and some read badly cut there). `AccessArtFill`
(`features/auth/components/access-frame.tsx`), the sign-in panel's and
the welcome's picture, draws it whole at its box's height and pans it
from one edge to the other and back (`ambient-pan` in `styles/motion.css`,
60 seconds a way, ease-in-out, alternate), under the decoration's rules:

- transform only, measured against the picture's box (its `@container`),
  so the distance is whatever the picture is wider than the box, and
  nothing where the box is wider (the band up to 1024px), where the
  picture covers it as before;
- the loop starts half a way in (`-30s`), so the first frame is the
  picture centred where it is drawn and nothing moves into place; with no
  fill mode, the reduced-motion stop leaves it there, still and centred;
- only that picture moves: the blurred page behind the card stays still,
  and without a picture the gradient is as it was.

`ambient-pan` may be named by `AccessArtFill` alone
(`no-page-entrance-animation.test.mts`), and `access-frame.test.mts`
holds the rest.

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
tying again. The route stylesheets (awards, catalog, developers, legal) are
linked after both on every bundler, so a tie with them always
resolves the same way. Don't add a rule to `profile.css` for something a
global sheet already styles; put the difference in the markup.

Migrated interactive elements carry `data-ui`. The legacy global rules in
`src/styles/controls.css` (hover outlines, link colours, transitions) skip
anything with `data-ui`, so a migrated control owns its states. When nothing is
left without `data-ui`, that file goes.

The rich text surfaces are marked the same way for the legacy feature rules
(rich-text.md, section 7, "Phase 3, as built"): `CompactField`'s root and `EmojiInput`'s
carry `data-compact-field`, and `RichText`'s `div` carries `data-rich-text`. A
rule written for the plain input, textarea or paragraph they replace (a dialog
form's `label`, `input`, `textarea` and `footer`, the play bar's `input`, the
profile form's fields, the award settings, a list header's `p`, the review
page's aspect `strong`) ends its selector with
`:where(:not([data-compact-field], [data-compact-field] *))`, or the same with
`data-rich-text`. A pseudo-element has to end a selector, so there the guard
comes right before it (`input:where(...)::placeholder`). The rule skips the
marked element and everything inside it, so the field's and the text's
utilities win there. `:where()` keeps the selector's specificity, so the
cascade everywhere else is unchanged. Where only one declaration fights, it
moves to a guarded rule of its own: `.profile-bio` keeps its look on the `div`
and loses only `pre-line`. What a guarded rule drew for the plain text, the
markup now carries (rich-text.md, section 6, "Phase 3, the looks the markup
carries"). `rich-text-guards.test.mts` compiles the sheets with lightningcss
and checks every guard against the markup of the places it styles. On today's
markup a guarded rule reaches exactly what it reached before. On the places the
test draws with a field, an `EmojiInput` or a text, a guarded rule reaches
nothing inside them, and neither does any unguarded rule in those sheets. A
new place for one of them goes into the test's `PLACES`; until then nothing
checks it. When the last plain field a rule was written for has moved, delete
the rule rather than keep its guard.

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
the phone's drawer and a notice's moderation reason (`--overlay-scrim`, whose canvas
under it is the token `--overlay-scrim-root`, theme by theme), the cookie
and cover dialogs', the phone's search, and the verified badge's frame
and the tier list's dialogs, each tinting the root to the canvas under its
own darkness. Only the root's colour changes, so the page does not move. A
backdrop in a new colour adds its veil there. The long editor's full
screen veils it as the scrim does, and, opened from a dialog, with the
dialog's veil under the scrim (`"scrimOverSkin"`, worked out from the
scrim's `--overlay-scrim-ink` and `--overlay-scrim-keep`): the page shows
through both there, and one veil left a lighter band at the right edge
(2026-10-25). That rule starts at `:root`, which outweighs the skin's
`html`, so it holds whichever the stylesheet puts last. The player's frame
drops the gutter, so its backdrop needs none.

A dialog's popup (`Dialog.Content`) is written straight in its portal and
stays there while the dialog closes. Base UI takes the portal and its veil
away only once the popup's exit animation has run, and it reads that
animation off the popup, so a popup that leaves with the dialog's subject
(`{tier && <Panel />}`) leaves the veil over the page, taking every click
after it: the tier editor's did, from 2026-09-06 to 2026-10-21. What
depends on the subject goes inside the popup, the last one kept through the
close in state (`TierEditDialog`, `AccountsDialog`), and a portal drawn by a
component of its own is rendered in its root whatever happens.
`dialog-popup-mounted.test.mts` reads every dialog for both.

On the skin (2026-10-16): Settings', the moderation console's and the portal's
dialogs, sharing and a list's members, the comment wall's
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

The site has no levels since 2026-10-21 (the owner: "remove o sistema de
niveis, nao vamos mais ter isso, vamos investir nos minerios"). Activities
still score points behind the scenes and each threshold still draws one
mineral, in the database; the public API keeps its level fields,
deprecated, until v2 (`public-api.md`). On the site, the badge beside a
name (on the profile, in every byline, in comments, cards, the search and
the account menu), the XP breakdown it opened and the dialog on reaching a
level are gone, with their rules and the per-page level requests
(`no-levels.test.mts` keeps the words and the pieces out, in the three
languages). A byline is the name and then the verified mark. The mark is
one em of the text it sits in, so it goes inside the name's element or
after it in a row that carries the name's size (a comment's
`comment-identity`, `.review-page-byline`, `.list-detail-author`, a
journey's byline): beside a comment's 11px name it had been an em of the
page's 16px. Its box, wider than the mark for the pointer and the hover,
gives the extra width back with a negative margin (identity.css), so a row
spaces the mark as it spaces a name (2026-10-26; the owner: "tem umas
partes que o selo de verificado ta grande dms"). What still
reads the standing is the wallet's next mineral, for its maths only:
`levelPosition` (`features/profile/profile-level.ts`) takes the exact
total, the lines' tenths summed (`exactXp`), worked in whole tenths (the
thresholds are whole points), and the card shows a percentage of the way
(`drawPercent`) and its bar (`bg-line-strong` and `bg-brand-bright`, in
`next-draw.tsx`), never a point or a level. Inside the account menu the
verified badge takes `onOpen`: the menu is controlled, closes, and opens
`VerifiedDialog` beside itself, with `finalFocus` on the account button and
the backdrop forced, since on a phone the menu is inside the drawer's
dialog.

The XP card became the mineral notice the same day
(`features/wallet/components/mineral-notices.tsx`). Whatever writes
something that scores (a game added, a session, a review, a list, a
journey, a gallery item, a comment, an import) calls
`requestMineralCheck()` (`features/wallet/mineral-check.ts`, the
`uloggd:mineral-check` event on `window`). The notice reads the reader's
own draws (`GET /minerals`) once, again after each check, and tells what
was not there before (`unseenDraws`): "Novo minério: Ouro", or "3 novos
minérios" with each kind and how many (`drawSummary`), the rarest on the
history's tinted tile, and "Abrir carteira" (left out on the wallet
itself). A claim that paid something (`ClaimMinerals` on the owner's
profile, the wallet's own) hands its answer over (`announceMinerals`)
instead, since a read made after it would count those draws as seen; a
claim answered before the notice is listening waits in `mineral-check.ts`
and is told once its first read lands. What was read and told is kept by
`createMineralTracker()` in that module (nothing told on load, one notice
per batch, never twice), which the unit tests drive as behaviour.
Removals ask nothing: the database pays after an insert only and never
takes a draw back. It is utilities in the corner the XP card had (24px
from the edges and 360px wide from 621px, as the upload tray; 12px over the
tray while it is up; 90px up on a phone), on the toast layer, portalled to
the body, inside a live region that stays in the page so it is heard. With
a play session open it sits 12px over the closed bar at every width, at
its full width (the room beside the bar from 901px is too narrow for its
words), and is not drawn over the opened bar on a phone; a notice hidden
there keeps waiting until it can be seen. It stays 7.6s, held while
pointed at or focused, and a draw found while it is up joins it. "Avisos
de minério" in the appearance settings silences it (`mineralNotices`; a
stored `xpNotices: false` carries over) and clears a notice on screen,
never the earning. The `.xp-feedback` rules left `navigation.css`.

A dialog still off the skin stacks on the same layer as the skin, or one
that opens from inside an editor opens behind it: the image check's dialog
(`.verified-dialog`, the verified badge's frame) kept 110 and 111 when the editors moved to the dialog layer, and
the editor, inert under a modal nobody could see, took no click. That frame
takes `z-(--layer-dialog-backdrop)` and `z-(--layer-dialog)` as utilities on
each dialog, and its stylesheet rule holds no z-index, which would beat them.
Of two dialogs on one layer, the one opened later is drawn on top.

The modals still drawn by their own stylesheets (the phone's menu, the
phone's search, the cover picker, the cookie settings; the notifications
were one until they became the bell's dropdown, below)
are on the sheet layer, `--layer-sheet-backdrop` and `--layer-sheet`,
between the toasts and the dialogs. They were at 60 to 91, under the toast
layer, so the gallery's upload tray, the XP card (the mineral notice now)
and the cookie notice were drawn over the open phone menu, outside it for a screen reader and still
taking clicks. Over the toasts, as every modal is; under the dialogs,
because a dialog opens over some of them (the accounts sheet from the menu's
account row) and its veil has to cover them (`shell-overlaps.test.mts`).

**Popups (2026-10-20).** A select's list, a menu and a popover stay inside
the window and scroll what does not fit. Base UI measures the room between
the trigger and the window's edge for every placement and sets it on the
positioner as `--available-height`; `components/ui/popup-bounds.ts` turns
it into a limit: `popupPositionerClass` on the positioner
(`max-h-(--available-height)` in a column) and `popupScrollClass` on the
popup (`overflow-y-auto`, `overscroll-contain`, `scroll-py-1.25` and the
site's thin scrollbar). The select, menu and popover wrappers apply both,
so a new popup is bounded without asking: the limit is on the positioner,
which no caller styles, and a caller's own cap (`max-h-[min(60dvh,360px)]`)
still applies under it. A popup's classes (behind any variant or `!`, and
in a constant of its file it names) never hide or spill its overflow, lift
its cap or give it a minimum height, and no stylesheet rule on a class it
carries hides or spills its overflow or sets `max-height: none`, a
`min-height` or a `height`, since an unlayered rule beats the utilities
(`popup-bounds.test.mts`); a feature that takes Base UI's parts directly
bounds its list itself (the context menu, Settings' search). A select
opens beside its trigger (`position="popper"`, the wrapper's
default): Base UI's own default laid it over the trigger for a mouse and
beside it for a finger. Before this, the report dialog's reasons and the
copy dialog's stores ran past the bottom of the window.

**Notifications (2026-10-25,** the owner: "deveria ser um dropdown e não
um modal, fica mt estranho"**).** The bell opens the inbox as a dropdown
under it, as the create menu beside it opens, not as a dialog in the
middle of the window under a veil. It is a non-modal popover
(`components/ui/popover.tsx`) on the popovers' layer, its end on the
bell's end, in the menus' panel (`menuPanelClass`, flush) 400px wide, or
the window less 12px a side, which on a phone makes it span the window
under the top bar as the create menu does; no taller than the room under
the bell (`popup-bounds.ts`) or 680px. The page keeps its scroll and its
clicks; a press outside, Escape and a notice followed close it, and focus
goes back to the bell, which keeps its hover while the panel is open
(`[data-popup-open]` in the header controls' shared rule). The panel takes
the focus itself on opening, so its name is read and the first Tab reaches
"Marcar todas como lidas" rather than starting on it. Its header row is
the title (the popover's name), "Marcar todas como lidas" and the
preferences as an icon toggle named in its tooltip (the row has no room
for a third label beside the title on a phone), pressed while they show,
so the panel has no close button, no subtitle and no "Voltar". On a 320
to 360px phone the title never shrinks and "Marcar todas como lidas"
breaks onto two lines instead, since a cut title or label would not read.
The list under it scrolls in `popupScrollClass`. The rows, faces and states are
utilities in `notification-center.tsx`, the rows edge to edge as before,
and `notification-item` stays on a row as the specs' hook. A moderation
notice opens its reason in a dialog beside the panel, which closes, as the
account menu opens its own dialog, focus returning to the bell after it.
`layout.css` keeps only the bell's shared rule and that dialog's; the old
modal's rules (its veil, its phone sheet, its header and toolbar) and the
rows' left it (`notification-dropdown.test.mts`).

**Selects (2026-10-21,** the owner: "deveria ser tudo a mesma cor"**).**
Every select is one skin, the primitive's (`components/ui/select.tsx`): the
list is the menu's panel (`bg-overlay`, white in light, the control
border, 10px corners, the menu's shadow, at least its trigger's width), a
row is the menu's row with its icon at 14px and its name cut rather than
wrapped, the highlight the menu's `bg-hover`, and the chosen row is marked
only by the accent tick at its end and its name in `text-fg`, never by a
fill. `Select.Option` draws a row whole (icon, name, what follows it such
as a count, tick) and `Select.ValueIcon` puts the chosen option's icon in
the trigger; every trigger is `selectTriggerClass` at its row's size, with
`data-ui`. A caller gives a list its width or its cap, never a fill, a
colour, a type size or a padding, and no stylesheet draws a list or a row:
`composer.css`'s grey `editor-select-*` list (with a dark tick, since its
`[data-checked]` rule never matched Base UI's `data-selected`), the
library's `library-sort-*` and the awards' grid rows are gone. Icons: each
option of a fixed set carries its own icon that says what it is (the ways
to rate: `Star`, `Signal`, `Hash`, `Target`, `ThumbsUp`), shown in its row
and, for the chosen one, in the trigger; options that come from data
(games, platforms, journeys, copies, folders, staff, releases, stores)
carry none, and their trigger keeps the setting's icon if it has one; a
list of plain quantities (a count, an age, a speed, a zoom) is read by its
numbers and carries none either. No select repeats one icon on every row
(`select-skin.test.mts`).

**Layers (2026-10-20,** the owner: "sempre que abrir um modal ... sempre
tem que ficar em um nivel acima do outro"**).** Everything Base UI portals
(a dialog and its veil, a menu, a select's list, a popover, a tooltip, the
context menu) is on one layer: `--layer-dialog-backdrop`, `--layer-dialog`,
`--layer-popover`, `--layer-tooltip` and `--layer-context-menu` hold one
value, and the one opened later is drawn on top. On one layer the order on
screen is the order in the page, and a portal is added at the end of its
container when it mounts: the body, or the portal of the popup it is
rendered inside, after that popup (a select in a dialog). A dialog opened
from a menu item is drawn beside the menu and goes to the end of the body, after the menu either
way, and its veil covers it. A dialog therefore draws its veil before its
popup. The names stay, for what each thing is, but their values must not
differ again (`popup-layers.test.mts`): a fixed order had put the popovers
over the dialogs so that a select in a dialog would open over it, and a
dialog opened from the account menu (the level dialog, while there were
levels) then left the menu bright beside it. Two things are later in the
page without having opened later: a select whose value has changed keeps its portal where it first mounted (Base UI
force-mounts it to hold its labels and never lets go), and a layer drawn
with React's `createPortal` is not a Base UI portal. What opens inside such
a layer still goes to the Base UI portal around it, or to the body, and
would open under it: the layer gives its node to those popups as their
`container`, or draws itself inside that Base UI portal, as the long
editor's full screen does (`fullScreenHost` in `full-editor.tsx`, where
it was in CodeMirror's `markdown-editor.tsx` until phase 6), which also
reaches the popups it cannot name, a game card's in the preview. Its
menus and tooltips had opened under it in the review editor and the
studio's sheet. Under the popups' layer sit the sheets drawn by their own
stylesheets (a dialog opened from one covers it) and, under them, the
notices (the toasts, the upload tray, the mineral notice), which dim under any
modal's veil with the page: a notice nobody asked for does not cover a
dialog somebody opened, and on a phone a dialog is a sheet whose answers
are where the notices are. Over it, `--layer-float` holds what nothing
opens from and that has to stay over the popups while it lasts: the
studio's drag line and ghost, its notice over its own sheet, and the
context menu's notice, the answer to an action just taken from it, perhaps
in a dialog. Then the splash and the takeover. No page names a z-index of
990 or more as a number, or computes one (`calc()` on a layer).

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
Conexões, the developer portal's home, apps and app pages and the search
page open with `PageHeader`, and their
`loading.tsx` draw `PageHeaderSkeleton` or the same lines (the portal's
`portalTitle` and `portalLead` are `pageHeadingClass` and `pageLeadClass`). The portal's page area is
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
whose app is not the reader's is `AppNotFound`
in `app-screen.tsx`, the page variant drawn with its own h1, since its
title is the page's. `CommentAvatar`, the list collaborators and the
console's parties draw `Avatar`; `PartyAvatar`, `PersonAvatar`,
`.profile-comment-avatar` and `.list-person-avatar` are gone. The search
on the 404 for an address no route has (2026-10-18) is the shared search box
(44px, the field outline, the clear link and `SearchSubmit` inside it), as on
the Galeria and the lists; its own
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
cannot drift. From `lg` the queue is two panes as tall as the window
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
(`staffRemoveClass({ compact, icon })`, the icon a card's 24px shield in the
card's row since 2026-10-22, see "Reporting and moderating from a card");
`.staff-remove-action` and `data-armed` remain only as hooks for the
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

The sign-in pages without the shell (owner's decisions of 2026-10-21,
"literalmente só ele", as Bluesky does): sign in (with creating an account,
a forgotten password and the e-mail to confirm, all on `/login`), a new
password, the code step and the username live in the `(access)` route group,
whose layout draws no sidebar, header, footer, floating "+" or play bar.
The URLs, metadata and redirects did not change; the callback and sign-out
route handlers stay in `(platform)/auth`, since a handler draws no frame.
The layout draws one frame around every step and keeps it between them
(`accessPageClass`, `accessCardClass`, `accessColumnClass` in `auth-ui.ts`;
`AccessBackdrop` and `AccessPanel` in `access-frame.tsx`): a card at 16px
hanging from a fixed offset (so an error grows it downwards, as the code
step's did), on the game's picture blurred and washed in the canvas; inside
it the picture's panel, an 80px band over the form up to 1024px and the left
half from there, with the mark, the game's name and a scrim, and the form's
column, at most 26rem, which the skeletons' container queries measure. So
`authCardClass` is now a step's content with no edge of its own, the routes'
`loading.tsx` draw the column only, and the code step left its centred card
and 24px title for the steps' left-aligned 30px one (its one-line title
threshold, about 17.875rem, is worked out from the 24px measure, not
measured again). The picture is one of the popular shelf's games with a
picture (`getAccessArt`, one per request), streamed behind Suspense
boundaries whose fallback is the accent's gradient, which is also what the
end-to-end fixtures, with no artwork, show. The gradient never stands bare
(2026-10-22): the panel, the page behind the card and the welcome carry the
ambient decoration over it (`AmbientBackdrop`, see "Motion"), and a picture
takes the panel and the welcome back to itself. The fields are 16px under a
finger (`pointer-coarse:text-16`), where iPhone Safari zooms into anything
smaller. The site has no back buttons, and the owner has made two
exceptions. The first is here: these pages have no other way out, so the
login page and the new password page carry "Voltar ao site"
(`AccessExitLink`, top right of the panel), a plain link to `/${lang}`,
never a step back through history; the code step and the username keep
their "Sair" instead, since the proxy sends an account owing either back to
them. The second (2026-10-26) is the GIF picker's "Voltar às categorias", a
step inside the picker from a category, "Em alta" or a search back to its
tiles (`GifViewBar`, `docs/architecture/rich-text.md`), not a page's way
back. A first visit's
welcome (`WelcomeDialog`, `features/auth/welcome.ts`) is the shell's: on the
dialog skin with the same picture, for somebody signed out, once per browser
(`uloggd:welcome-seen` in localStorage, sessionStorage or the page load
where storage is refused), never for a browser that has signed in or a
crawler. It waits until two pages have been read (2026-10-28,
`WELCOME_AFTER_PAGES`; a shared link is read before anything stands in
front of it) and opens on the third, 1.2s after that page shows. A page is
a pathname other than the last one, loaded or reached by a link
(`usePathname`), so a reload, a query or a hash is not another; the count
(`uloggd:welcome-pages`, `{ count, last }`) is kept where the seen mark is,
so an earlier visit's pages count too, and only while the welcome can still
open. Somebody writing in a field, or in another dialog or menu (an open
Base UI popup, `data-open`), when the moment comes is left to it, and the
next page tries again. Nothing holds the cookie notice on the pages before;
on the page it opens on the notice waits while it is open
(`holdCookieNotice`) and comes up as it closes: held from the decision on
when the page was loaded (the notice is not up yet then), and, when a link
led there with the notice up since an earlier page, kept in place until the
welcome opens and gone before its veil fades in. Focus starts on the dialog
itself (its popup, `initialFocus`), not on a button (2026-10-22): it opens by
itself, before any input, and a button focused then is drawn ringed, which
made "Explorar o site" look heavier than "Criar conta"; a screen reader reads
the dialog's name as it lands and Tab goes on to the buttons. The browser
specs keep it off unless a spec sets `uloggd:welcome-e2e` to "1"
(`welcome-dialog.spec.ts`).

Developer portal: one calm surface. The page sits on `bg-panel`, framed by
the header and the sidebar on `bg-canvas` (no glass), each ruled off by a
hairline, so a group on the page (`portalCard`) is an outline on the page's
own colour, never a panel floating on a darker ground; inputs are wells
(`bg-inset`) and secondary buttons are filled (`bg-raised`). The frame runs
edge to edge, so it drops the site's scrollbar gutter. The strings live in
`features/developers/components/portal/portal-ui.ts` (`portalCard`,
`portalTitle` and `portalLead`, which are the site's page title and lead,
`portalSectionTitle` and the buttons).
Each page and its route's `loading.tsx` share one placeholder
(`PortalHomeSkeleton`, `AppsGridSkeleton` and `AppPageSkeleton`), and the route's sidebar placeholder opens the section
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
  moments, the home's highlights and the profile's gallery block draw
  (the play mark through `ClipHoverPreview`, below). A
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
  all. Every poster of a clip does this, not only the Galeria's (2026-10-22;
  the owner: "todo lugar que aparecer video ao passar o mouse tem que ir a
  previa, igual faz na pagina de galeria"): the feed's card, the home's
  community gallery, the profile's gallery block, a run's moments and a
  session's, and the session page's "Durante a sessão" (there only when the
  session is marked neither spoiler nor sensitive, since its events carry
  no marks of their own). One piece draws it, `ClipHoverPreview`
  (`features/screenshots/components/clip-preview.tsx`), put inside the
  frame in place of the bare play mark, after the picture and before the
  length pill; it listens on the frame (the link or the button around it)
  rather than being handed its events, so a frame drawn on the server
  previews as the gallery's client tile does. Where the poster is
  contained rather than cropped (the feed), its video is too
  (`object-contain`). The upload tray's picked clips, still files on the
  computer with no poster but their own frame, use `LocalClipPreview`: it
  keeps its blob address, plays the cut from its start under the pointer
  and goes back to the poster's frame when the pointer leaves.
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
a session's page (`.diary-entry-*`), the server `.page-links` and the
connection placeholders. The journey page (2026-10-20) is utilities
(`features/journal/journey-page-classes.ts` and its components); its
counters keep one line and one height: under 768px the time takes a third
or its value's width, whichever is wider, the other two sharing the rest,
and four across start at 768px (2026-10-21: "17h 20min" wrapped at 390px,
and in four across from 621px it wrapped too); its old
`.journal-page*`, `.journal-route-map*`, `.journal-session*`,
`.journal-timeline*`, `.journey-fact*`, `.journal-page-log` and
`.skeleton-journal-*` rules and `ContentDetailSkeleton`'s `journal` kind are
gone. `.page-links` leaves the space above it to the caller's `className`,
and each link sits at its own end of the row.

The game page's rail (2026-10-23; the owner: "nas classificações
indicativas ter mais detalhes, ser clicável e abrir um modal com infos",
and of the time to beat, "talvez usando gráficos"). Its panels open on one
header, `GameRailHeader` (`features/games/components/game-rail-header.tsx`,
its classes in `game-ui.ts`): the icon centred on the title. Duração's
clock had been pinned to the top of its pair while Classificação's shield
sat in the middle of it; the small label over each title ("Classificação",
"Duração") only said the title again in other words and went on
2026-10-26. Each age rating is a button (the badge, what it means at a
glance, then the board, the rating and the region) opening a dialog on the
skin (`GameAgeRatings`) with every rating of the game, one tab each, walked
with the arrows: the badge large,
the board's full name and region, what the rating means in a sentence or
two, IGDB's content descriptors and synopsis in the board's own words when
the catalogue has them (field policy 5, `catalog-and-community.md`), and
the board's site. Focus starts on the open rating's tab and returns to the
button that opened it (`tests/e2e/game-rail.spec.ts` walks it on E2E Game
04, at 320px too). The rail lists three; with more, a quiet "Ver as N
classificações" opens the dialog on the fourth. Which three is
`orderAgeRatings`: the boards a reader of the page's language knows first
(ClassInd, ESRB, PEGI in pt-BR; ESRB, PEGI, ClassInd in English; PEGI,
ESRB, ClassInd in Spanish), matched on the board's short name, then IGDB's
order. What a rating means is
uloggd's text (`features/age/age-rating-meanings.ts`), for every rating
`age-ratings.ts` has a badge for, in the three languages
(`age-rating-meanings.test.mts` holds both); the page passes the client
only its own game's. "Tempo para zerar" (`GameTimeToBeat`) is drawn as the
breakdown bars are: a row per time IGDB has, on one scale (the longest the
full width, none under 3%), 8px accent bars from one baseline with a 4px
end, the time at each row's end in the text colour, the rows a subgrid so
the bars start on one line in every language, and no animation. A time
keeps its minutes under ten hours (`playtime`, "2h 15min") and is whole
hours from ten (`playtimeHours`, rounded, "32h"), since IGDB's are
averages. The line under it says the times are IGDB's and how many people
sent them; a game without any shows the inline empty state where three
dashes were. The `.game-age-*` and `.game-time-panel*` rules are gone, and
the similar games' own 18px padding with them, so the rail's panels share
the frame's 20px (16px on a phone).

Next: the rest of the layout (header, footer, page frame), then feature by
feature: global search,
lists and tierlists, profile, journal, library, game and catalogue,
reviews, awards.
