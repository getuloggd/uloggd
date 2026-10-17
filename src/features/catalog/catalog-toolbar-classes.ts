/**
 * Where the catalogue's toolbar puts "Filtros", the toggles and the order, as
 * class strings. The toolbar (`catalog-search-workspace.tsx`) and the route's
 * placeholder (`search/loading.tsx`) both read them, so the placeholder's row
 * breaks where the real one does.
 *
 * A phone has "Filtros" and the order on one row and the toggles under them,
 * scrolling sideways. Wider, it is one row, the toggles between the two, but
 * only once the toggles fit there. The three anybody has fit from 621px. The
 * six a signed-in reader has need about 830px beside "Filtros" and the order
 * in Portuguese and 865 in Spanish, and at 1440px, beside the rail, the
 * results are 881px wide: the one row went on at 621px regardless, so their
 * scroll fade covered "Não jogados" at every desktop width. They keep the
 * phone's two rows until the results (the `toolbar` container) are 55rem
 * wide. In rem, so a larger reading size, which widens the toggles, moves
 * the break with them.
 */

/** On the toolbar's parent: what the signed-in break is measured against. */
export const catalogToolbarFrameClass = "@container/toolbar";

const SIGNED_OUT = {
  row: "sm:grid-cols-[auto_minmax(0,1fr)_auto]",
  toggles: "sm:col-span-1 sm:col-start-2 sm:row-start-1",
  sort: "sm:col-start-3",
};

const SIGNED_IN = {
  row: "@min-[55rem]/toolbar:grid-cols-[auto_minmax(0,1fr)_auto]",
  toggles:
    "@min-[55rem]/toolbar:col-span-1 @min-[55rem]/toolbar:col-start-2 @min-[55rem]/toolbar:row-start-1",
  sort: "@min-[55rem]/toolbar:col-start-3",
};

/**
 * The grid of the toolbar (`row`), and where the toggles and the order go on
 * it. On a phone the order fills the row beside "Filtros"; from 621px it
 * keeps its own width at the row's end, which is where it stays while the
 * six toggles still have a row of their own.
 */
export function catalogToolbarClasses(signedIn: boolean) {
  const layout = signedIn ? SIGNED_IN : SIGNED_OUT;
  return {
    row: `grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-2.5 ${layout.row}`,
    toggles: `col-span-2 row-start-2 ${layout.toggles}`,
    sort: `col-start-2 row-start-1 sm:justify-self-end ${layout.sort}`,
  };
}
