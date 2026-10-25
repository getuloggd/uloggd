// A plain module, so the shelves' client components and their loading
// states, whichever graph they are drawn in, read the same strings (an
// export of a "use client" file is a reference on the server, not the
// string).

/**
 * The filters of a shelf (the lists', the awards' and the library's), drawn
 * the way the captures' are: one bordered panel under the tabs, the search
 * and the selects inside it. The lists had them bare above their tabs, the
 * awards bare with no search, and the library in a panel of its own, 6px
 * and 8px in at 10px corners.
 *
 * Below 1024px the search takes a row and the selects the row under it,
 * each a row of its own on a phone (`max-sm:basis-full`), as the captures'
 * do; from 1024px the selects follow the search on its row while they fit,
 * centred on it (the search is 44px, a select 40px), and wrap together
 * under it when they do not. From 621px they had shared the search's row
 * whenever they fitted, which at 768px left the library's search 120px for
 * its words ("Buscar por títu"). One gap, 8px, between every control, the
 * search's row and the selects' alike (it was 10px and then 7px).
 */
export const collectionToolbarClass =
  "grid gap-2 rounded-12 border border-edge bg-panel p-2.25 sm:p-3 lg:flex lg:flex-wrap lg:items-center";

/**
 * The search's box in that panel: the captures' field, 44px, with a
 * field's focus edge while its field has focus. The 4px around the button
 * make it `SearchSubmit`'s own 34px, as in every other search box
 * (Arcade's, Conexões', the 404's).
 */
export const collectionSearchClass =
  "flex min-h-11 min-w-0 items-center gap-2 rounded-9 border border-field bg-(--field-fill) py-1 pr-1 pl-3 text-muted transition-colors duration-(--motion-quick) hover:not-focus-within:border-field-hover focus-within:border-brand-bright has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-1 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand-bright lg:min-w-60 lg:flex-[1_1_260px]";

/** The selects after the search, and the button that clears them. */
export const collectionFiltersClass =
  "flex min-w-0 flex-wrap items-center gap-2 lg:flex-[0_1_auto]";
