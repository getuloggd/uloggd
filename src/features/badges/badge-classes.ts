/**
 * The columns of the badges page and of its placeholder: one row of art,
 * name, rule and date per badge, one column on a phone, two from 768px and
 * three from 1024px. A plain module, so the placeholder (a Server
 * Component) and the page (a Client Component) read the same classes.
 */
export const badgeRowsClass =
  "m-0 grid list-none grid-cols-1 gap-2 p-0 md:grid-cols-2 lg:grid-cols-3";

/** One row: the art, then the name, the rule and the date or progress. */
export const badgeRowClass =
  "flex w-full min-w-0 items-center gap-3.5 rounded-12 border border-line bg-panel p-3 text-left";
