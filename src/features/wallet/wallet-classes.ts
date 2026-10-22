import { cn } from "@/shared/utils/utils";

/**
 * The wallet's body, as class strings, read by the page and by its
 * placeholder (`WalletBodySkeleton`), so the two cannot drift apart. A plain
 * module, so the server page, the client body and the route's
 * `loading.tsx` all read it.
 */

/**
 * The collection first, the history under it, and the next draw beside
 * both from 1024px (19rem, then 21rem from 1280px, the journey's rail). On a
 * phone and a tablet one column in the order they are read: the balances,
 * the next draw, the history. The rail spans both rows and the second row
 * takes whatever it is taller by, so the history always starts right under
 * the collection.
 */
export const walletLayoutClass =
  "grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[minmax(0,1fr)_19rem] lg:grid-rows-[auto_1fr] xl:grid-cols-[minmax(0,1fr)_21rem]";

/** The collection's place in that grid. */
export const walletCollectionSlotClass =
  "@container grid min-w-0 gap-3.5 lg:col-start-1 lg:row-start-1";

/** The rail's place: beside the collection and the history from 1024px. */
export const walletRailSlotClass =
  "grid min-w-0 gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1";

/** The history's place: under the collection. */
export const walletHistorySlotClass =
  "grid min-w-0 gap-3.5 lg:col-start-1 lg:row-start-2";

/** A section's head: its title (`sectionTitleClass`) over one muted line. */
export const walletSectionHeadClass = "grid min-w-0 gap-1";
export const walletSectionLeadClass =
  "m-0 text-12 leading-normal text-pretty text-muted";

/**
 * The six minerals: three to a row while the column is under 768px (two
 * rows, about 290px on a phone, where six stacked cards took 500), all six
 * in a row from there. By the column's width, not the window's, since the
 * rail takes part of the row from 1024px.
 */
export const mineralGridClass =
  "m-0 grid list-none grid-cols-3 gap-2 p-0 sm:gap-3 @3xl:grid-cols-6";

/**
 * One mineral: its picture, how many, its name. A mineral not held yet is a
 * dashed slot, the same size, so the collection reads as six places to
 * fill.
 */
export function mineralCardClass(missing = false) {
  return cn(
    "grid min-w-0 justify-items-center gap-2 rounded-12 border px-2 pt-4 pb-3 text-center sm:gap-2.5 sm:px-3 sm:pt-5 sm:pb-4",
    missing ? "border-dashed border-line-strong" : "border-edge bg-panel",
  );
}

/** The picture: 48px on a phone, 64px from 621px. */
export const mineralCardArtClass = "size-12 sm:size-16";

/** How many: 20px on a phone, 24px from 621px, on a line as tall as that. */
export const mineralCardAmountClass =
  "text-20 leading-none font-[650] tracking-[-0.03em] tabular-nums sm:text-24";

/** The name, 12px on the page's 1.5 line, cut rather than wrapped. */
export const mineralCardNameClass =
  "max-w-full truncate text-12 leading-normal font-semibold";

/** A card in the rail, at the cards' 12px (the journey's rail card). */
export const walletRailCardClass =
  "min-w-0 rounded-12 border border-edge bg-panel p-3.5 sm:p-4";

/** The rail card's title, the list statistics' panel title. */
export const walletRailTitleClass =
  "m-0 text-15 leading-normal font-[630] tracking-[-0.02em] text-fg";

/**
 * The chances: a row per mineral, its picture, its name, the bar and the
 * figure, in columns the rows share (a subgrid), so every bar starts on one
 * baseline whatever the name's length in each language.
 */
export const oddsListClass =
  "m-0 grid list-none grid-cols-[1.25rem_auto_minmax(0,1fr)_auto] gap-x-2.5 gap-y-2 p-0";
export const oddsRowClass = "col-span-4 grid grid-cols-subgrid items-center";

/** A history month: its name, then its rows in one panel. */
export const historyMonthClass = "grid min-w-0 gap-2";
export const historyMonthTitleClass =
  "m-0 px-0.5 text-12 leading-normal font-semibold text-dim";
export const historyPanelClass =
  "m-0 list-none overflow-hidden rounded-12 border border-edge bg-panel p-0";

/**
 * One row of the history, two lines at every width so a draw and a
 * transfer are one height: what happened and when on the first, where it
 * came from and what changed on the second. The tile spans both.
 */
export const historyRowClass =
  "relative grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-3.5 py-3 not-first:border-t not-first:border-line sm:px-4";

/** The tile at the start of a row: 40px, a control's 10px corners. */
export const historyTileClass =
  "col-start-1 row-span-2 row-start-1 grid size-10 place-items-center rounded-10 border";

/** The first line's words and time, on one 20px line at either size. */
export const historyTitleClass =
  "col-start-2 row-start-1 min-w-0 truncate text-13 leading-5 font-semibold text-fg sm:text-14";
export const historyTimeClass =
  "col-start-3 row-start-1 justify-self-end text-11 leading-5 whitespace-nowrap text-muted sm:text-12";

/**
 * The second line, under the words and the time together: where it came
 * from on the left, cut first, and what changed on the right, wrapping
 * past two thirds of the line. Its own row rather than the time's column,
 * so a transfer of several minerals never narrows the title above it. As
 * tall as a chip, so every row is one height.
 */
export const historySubClass =
  "col-span-2 col-start-2 row-start-2 flex min-h-6 min-w-0 items-center justify-between gap-3 text-12 text-muted";
export const historyChipsClass =
  "flex max-w-[66%] flex-none flex-wrap justify-end gap-1";

/** A mineral that changed hands: its picture, then +1 or −1. */
export const historyChipClass =
  "relative z-1 inline-flex h-6 items-center gap-1 rounded-full bg-inset pr-2 pl-1 text-12 font-semibold tabular-nums";
