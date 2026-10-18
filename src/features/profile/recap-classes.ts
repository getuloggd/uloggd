import { cn } from "@/shared/utils/utils";

/**
 * The recaps' rows of figures (the stats page and a year), as class strings.
 *
 * Each row is drawn twice: by the page, and by its placeholder while the
 * page is on its way (`ProfileSubpageSkeleton`). Read from one place, the two
 * cannot drift apart. `year-stat-grid` and `year-stat` stay as the specs'
 * hooks; no stylesheet lays them out, since an unlayered rule there would
 * beat these.
 *
 * One layout for every row of them: two to a row on a phone, as the cards'
 * labels need half a phone's width, and four from 768px, as the stats page's
 * eight always were. A year's count changes with what the year had in it,
 * and a grid of fixed columns left its last figure alone on a row (seven and
 * four, 141px each, at 1440px beside the stats page's four; "Mês mais ativo"
 * alone on a phone). The figures wrap and grow, so a last row of two or
 * three fills the width, and `recapFigureClass` draws the first figure wide
 * where the count would leave a single one at the end.
 */
// The gap is 0.6875rem, which `recapFigureClass` takes out of each basis.
const figuresBase = "year-stat-grid flex flex-wrap gap-2.75";

/** A year's figures: as many as the year had something in. */
export const recapFiguresClass = `${figuresBase} mb-6`;

/** The stats page's eight: two rows of four from 768px. */
export const recapEightFiguresClass = `${figuresBase} mb-6`;

/**
 * The runs' figures, inside their panel: at the panel's distance under its
 * heading, and nothing under the last row but the panel's own padding.
 */
export const recapPanelFiguresClass = `${figuresBase} mt-4.5`;

/**
 * One figure of `count` in such a row. Its basis is a half of the row (a
 * quarter from 768px) less the gaps and a pixel, so exactly two (four) share
 * a row whatever the rounding, and it grows by that pixel, or to fill a last
 * row of two or three. Where the count would leave the last figure alone on
 * its row (an odd count on a phone, one over a multiple of four from 768px),
 * the first is the row's lead instead: the whole width on a phone, two
 * places and the gap between them from 768px, which brings the rest out
 * even and keeps the columns under it.
 */
export function recapFigureClass(index: number, count: number) {
  const lead = index === 0 && count > 1;
  return cn(
    "year-stat min-w-0 grow basis-[calc((100%_-_0.6875rem)/2_-_1px)] md:basis-[calc((100%_-_3*0.6875rem)/4_-_1px)]",
    lead && count % 2 === 1 && "basis-full",
    lead &&
      count % 4 === 1 &&
      "md:basis-[calc((100%_-_3*0.6875rem)/2_+_0.6875rem_-_1px)]",
  );
}
