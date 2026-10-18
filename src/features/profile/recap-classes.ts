/**
 * The recaps' row of figures (the stats page and a year), as class strings.
 *
 * Each grid is drawn twice: by the page, and by its placeholder while the
 * page is on its way (`ProfileSubpageSkeleton`). Read from one place, the two
 * cannot drift apart. `year-stat-grid` stays on both as the specs' hook; no
 * stylesheet names it, since an unlayered rule there would beat these.
 *
 * Two to a row on a phone, as the cards' labels need half a phone's width.
 */
const figuresBase = "year-stat-grid grid grid-cols-2 gap-2.75";

/**
 * A year's figures: as many as the year had something in, so from 621px as
 * many to a row as fit at 148px each.
 */
export const recapFiguresClass = `${figuresBase} mb-6 sm:grid-cols-[repeat(auto-fill,minmax(148px,1fr))]`;

/**
 * The stats page's eight: four to a row from 768px, two rows of four. As
 * many as fit put seven on a row at 1440px and left the eighth alone under
 * them.
 */
export const recapEightFiguresClass = `${figuresBase} mb-6 md:grid-cols-4`;

/**
 * The runs' figures, inside their panel: at the panel's distance under its
 * heading, and nothing under the last row but the panel's own padding.
 */
export const recapPanelFiguresClass = `${figuresBase} mt-4.5 sm:grid-cols-[repeat(auto-fill,minmax(148px,1fr))]`;
