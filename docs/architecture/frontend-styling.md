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

## Tokens

The tokens in `src/styles/tokens.css` are exposed to Tailwind by an
`@theme inline` block, so every utility reads the CSS variable and every theme
(light, gray, dark, onyx, the custom one) keeps working:

| Utility                                                                         | Reads                                |
| ------------------------------------------------------------------------------- | ------------------------------------ |
| `bg-page` `bg-canvas` `bg-panel` `bg-raised` `bg-inset` `bg-hover` `bg-overlay` | the surfaces                         |
| `text-fg` `text-dim` `text-muted`                                               | primary, secondary and tertiary text |
| `border-line` `border-line-strong` `border-edge` `border-control`               | dividers and edges                   |
| `bg-brand` `text-brand-bright` `bg-brand-wash` `text-brand-tonal`               | the accent                           |
| `text-danger` `text-gold` `text-success` `text-warning` ...                     | semantic colours                     |
| `text-playing` `bg-playing-soft` `border-liked-border` ...                      | game states                          |
| `text-9` ... `text-30`                                                          | font size in px, **size only**       |
| `rounded-4` ... `rounded-16`                                                    | radius in px                         |

Tailwind's stock palette is switched off (`text-gray-400` does not exist), so a
colour that ignores the themes cannot slip in. `white` and `black` remain for
text and scrims over artwork, which keep their colour in every theme.

Type uses the pixel scale (`text-11`, `text-13`), never `text-xs`/`text-sm`:
those also set a line-height, which the interface never does, so they change
line spacing as a side effect. Anything else the theme has no name for is
written as a variable: `bg-(--overlay-panel-sticky)`, `z-(--layer-popover)`,
`duration-(--motion-quick)`, `shadow-(--shadow-raised)`.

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

Next: the rest of the layout (header, footer, page frame), then feature by
feature: global search,
lists and tierlists, profile, settings, journal, library, game and catalogue,
reviews, awards, screenshots, auth, moderation.
