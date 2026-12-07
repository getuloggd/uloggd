import { heroLeadClass } from "@/components/shared/workspace-hero";
import { cn } from "@/shared/utils/utils";
import type { LogoGround } from "./logo-ground";

/**
 * A company's page, as class strings, read by the page and by its
 * placeholders (`publisher-skeleton.tsx`), so the two cannot drift apart.
 * The frame, the hero's frame and its content are the workspaces' own
 * (`workspace-hero.tsx`), as the journey's are: the art of a game the company
 * developed where a workspace has its owner's banner, the same gutters, top,
 * title and counters. The panels, figures and bars are the list
 * statistics' (`list-stats-classes.ts`).
 */

/**
 * The logo beside the words, then the facts and the description. On a phone
 * the logo sits beside the name, and the facts and the description take the
 * whole row under them, where the column beside a 72px logo is too narrow
 * for a sentence; from 621px they follow the name in its column, the 88px
 * logo spanning the name's row and the facts'.
 */
export const companyIdentityClass =
  "grid min-w-0 grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3.5 sm:grid-cols-[5.5rem_minmax(0,1fr)] sm:items-start sm:gap-x-5";

/**
 * The logo's tile, square at the column's width, a card's 12px corners.
 * Logos come on white far more often than not, so a logo keeps the light
 * plate in every theme (`--logo-plate`), unless it is a light mark cut out
 * of its background, which stands on the dark one (`logo-ground.ts`);
 * without a logo the building icon sits on the raised step, as a journey's
 * missing cover does, rather than on a white tile that was the brightest
 * thing in the dark hero.
 */
export function companyLogoClass(ground: LogoGround | null) {
  return cn(
    "relative grid aspect-square w-full place-items-center overflow-hidden rounded-12 border border-control shadow-[0_12px_28px_var(--shadow-raised)] sm:row-span-2",
    ground === null
      ? "bg-raised text-muted"
      : cn(
          "p-2 sm:p-2.5",
          ground === "dark" ? "bg-(--logo-plate-dark)" : "bg-(--logo-plate)",
        ),
  );
}

/**
 * The company's state (in the status pill), country, founding year and
 * parent company: the facts, once, here.
 */
export const companyMetaClass =
  "col-span-full m-0 mt-3 flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1 text-12 leading-5 text-dim sm:col-span-1 sm:col-start-2 sm:mt-2";

/** One fact on that line; a long parent name is cut rather than wrapped. */
export const companyMetaItemClass =
  "inline-flex max-w-full min-w-0 items-center gap-1.5 [&>svg]:flex-none [&>svg]:text-muted";

/**
 * The first paragraph of IGDB's description, the hero's sentence, its line
 * breaks kept.
 */
export const companyLeadClass = cn(
  heroLeadClass,
  "col-span-full mt-3 whitespace-pre-line sm:col-start-2",
);

/**
 * The counters' labels wrap on a phone rather than run past the strip's
 * edge ("Na sua biblioteca" in a third of a 320px row); the number stays at
 * the foot of each, level with the others.
 */
export const companyStatClass = "flex flex-col justify-between";
export const companyStatLabelClass =
  "max-sm:items-start max-sm:whitespace-normal";

/**
 * The page under the hero: the catalogue, and from 1024px the rail beside it
 * at the journey's widths. Without a rail the catalogue takes the row.
 *
 * Every grid here names its column as `minmax(0, 1fr)`. A grid with no
 * template has one `auto` column, and an `auto` column is at least as wide as
 * its widest item's content: a shelf's sliding strip of ten covers that do not
 * wrap laid the catalogue out 1130px wide in a 366px phone column, "Ver
 * todos", two of the figures and most of the chart off screen and the strip
 * itself too wide to scroll.
 */
export function companyLayoutClass(rail: boolean) {
  return cn(
    "grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-8",
    rail &&
      "lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_21rem]",
  );
}

/**
 * The catalogue's column. A container, so its shelves, cards and figures
 * lay out by the room they have, which the rail beside them changes, rather
 * than by the window. Its sections are as wide as the column, never as wide
 * as their content, so a shelf slides inside it.
 */
export const companyMainClass =
  "@container/company grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-9";

/**
 * The rail: one column on a phone, two from 768px while it sits under the
 * catalogue, one beside it from 1024px. It scrolls with the page: stuck to
 * the top, its foot stayed out of reach on a short window.
 */
export const companyRailClass =
  "grid min-w-0 grid-cols-1 content-start items-start gap-3 empty:hidden md:grid-cols-2 lg:grid-cols-1";

/** A card in the rail, at the journey's rail cards' 12px and padding. */
export const companyRailCardClass =
  "min-w-0 rounded-12 border border-edge bg-panel p-3.5 sm:p-4";

/** A rail card's title, the list statistics' breakdown title. */
export const companyRailTitleClass =
  "m-0 flex min-w-0 items-center gap-2 text-15 font-[630] tracking-[-0.02em] text-fg [&>svg]:flex-none [&>svg]:text-muted";

/** The line under a rail card's title. */
export const companyRailNoteClass = "m-0 mt-0.5 text-11 text-muted";

/**
 * A row of a breakdown: the name, the bar from one baseline, the count at
 * its end (`BreakdownPanel` in the list statistics).
 */
export const companyBreakdownRowClass =
  "grid min-w-0 grid-cols-[minmax(5.25rem,8rem)_minmax(0,1fr)_auto] items-center gap-2.5";

/** A figure's panel: the list statistics' (12px, the edge, the panel). */
export const companyPanelClass =
  "m-0 min-w-0 rounded-12 border border-edge bg-panel p-3.5 sm:p-5";

/**
 * The four figures over the chart, in the stat tile's anatomy (a label, a
 * number at 20px, a line under it): two to a row, four once the column is
 * 640px wide.
 */
export const companyFactsClass =
  "m-0 grid min-w-0 grid-cols-2 gap-2.75 @min-[40rem]/company:grid-cols-4";
export const companyFactClass =
  "grid min-w-0 content-start gap-1.25 rounded-12 border border-edge bg-panel px-4.25 py-3.75";

/** The chart's plot: room for a count over the tallest bar, then the bars. */
export const companyPlotClass = "relative h-32 pt-4 sm:h-40";

/**
 * A strip that slides sideways in a column under 480px (a phone), hung on
 * the gutters so its cards run to the screen's edge and the next one shows
 * part of itself, saying there is more. 4px inside it above and below, given
 * back by its margins, keep a focus ring from being cut by the scroller.
 */
const SLIDER =
  "-mx-3 -my-1 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-3 py-1 [scrollbar-width:none] scroll-px-3 [&>*]:flex-none [&>*]:snap-start";
const SLIDER_OFF =
  "@min-[30rem]/company:m-0 @min-[30rem]/company:grid @min-[30rem]/company:overflow-visible @min-[30rem]/company:p-0";

/**
 * A shelf of covers: on a phone a sliding strip of covers sized by the
 * column, so part of the next one always shows, saying the row goes on.
 * The strip shows the column and its two 0.75rem gutters, its covers
 * start 0.75rem in, 0.625rem apart: 3 covers, 3 gaps and a third of a
 * cover fill it when a cover is 0.3 of the column less 1.125rem (the
 * profile's 104px at 390px, 138px just under the grid's 480px). Under a
 * 366px column that would go below 104px, the width a signed-in reader's
 * card needs for its three buttons, so there 2 covers and a half show,
 * 0.4 of the column less 0.5rem (115px at 320px). At a fixed 104px the
 * next cover showed 2px at 470px. Wider, one row of as many 132px covers (the profile's own size)
 * as the column holds, the rest behind "Ver todos". Five columns capped at
 * 144px left 513px empty beside the covers at 1920px, and on a phone the
 * fourth cover started past the screen's edge with nothing showing that
 * the row went on. The ranges are the grid's own: n columns of 132px and
 * their 12px gaps need n * 144 - 12 pixels.
 */
export const companyShelfClass = cn(
  SLIDER,
  "[&>*]:w-[calc((100%-1.125rem)*0.3)] @max-[22.875rem]/company:[&>*]:w-[calc((100%-0.5rem)*0.4)] @min-[30rem]/company:gap-3 @min-[30rem]/company:[&>*]:w-auto",
  "@min-[30rem]/company:grid-cols-3 @min-[30rem]/company:@max-[35.25rem]/company:[&>:nth-child(n+4)]:hidden",
  "@min-[35.25rem]/company:grid-cols-4 @min-[35.25rem]/company:@max-[44.25rem]/company:[&>:nth-child(n+5)]:hidden",
  "@min-[44.25rem]/company:grid-cols-5 @min-[44.25rem]/company:@max-[53.25rem]/company:[&>:nth-child(n+6)]:hidden",
  "@min-[53.25rem]/company:grid-cols-6 @min-[53.25rem]/company:@max-[62.25rem]/company:[&>:nth-child(n+7)]:hidden",
  "@min-[62.25rem]/company:grid-cols-7 @min-[62.25rem]/company:@max-[71.25rem]/company:[&>:nth-child(n+8)]:hidden",
  "@min-[71.25rem]/company:grid-cols-8 @min-[71.25rem]/company:@max-[80.25rem]/company:[&>:nth-child(n+9)]:hidden",
  "@min-[80.25rem]/company:grid-cols-9 @min-[80.25rem]/company:@max-[89.25rem]/company:[&>:nth-child(n+10)]:hidden",
  "@min-[89.25rem]/company:grid-cols-10",
  SLIDER_OFF,
);

/**
 * Announced games: a sliding strip on a phone (eight of them made 960px of
 * page before any shelf), and wider, cards at least 240px that share the
 * row, so a few never leave its end empty. A game alone is no wider than a
 * card of the rail beside it (21rem): stretched across the row, it was a
 * 735px frame at 1440px with its cover and words in the left 170px.
 */
export const companyUpcomingClass = cn(
  "m-0 list-none",
  SLIDER,
  "[&>*]:w-[min(17rem,82%)] @min-[30rem]/company:gap-2.5 @min-[30rem]/company:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] @min-[30rem]/company:[&>*]:w-auto",
  "[&>:only-child]:max-w-84",
  SLIDER_OFF,
);

/** An announced game: its cover, its name, the date and the wait. */
export const companyUpcomingCardClass =
  "grid h-full min-w-0 grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-3 rounded-12 border border-edge bg-panel p-2.5";

/**
 * The trailers, never one left alone on a row: one column on a phone; two
 * from 480px, the first across both when there are three; three across from
 * 960px and four from 1152px, where they fit side by side. A trailer alone
 * stays at a video's reading width.
 */
export function companyTrailersClass(count: number) {
  return cn(
    "grid min-w-0 gap-x-3 gap-y-4",
    count === 1 && "max-w-[40rem]",
    count >= 2 && "@min-[30rem]/company:grid-cols-2",
    count === 3 &&
      "@min-[30rem]/company:[&>:first-child]:col-span-2 @min-[60rem]/company:grid-cols-3 @min-[60rem]/company:[&>:first-child]:col-span-1",
    count >= 4 && "@min-[72rem]/company:grid-cols-4",
  );
}

/** A trailer's frame, 16:9 at the card's corners. */
export const companyTrailerFrameClass =
  "relative aspect-video overflow-hidden rounded-12 border border-edge bg-inset";

/** The events, rows in one panel. */
export const companyEventsClass =
  "m-0 grid list-none overflow-hidden rounded-12 border border-edge bg-panel p-0";
export const companyEventClass =
  "grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 px-3.5 py-3 not-first:border-t not-first:border-line sm:px-4";
