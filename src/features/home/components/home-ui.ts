import {
  sectionLinkClass,
  sectionRowClass,
} from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";

/**
 * Home's sections are titled the way every page's are (`sectionTitleClass`
 * in a `sectionRowClass` row, components/shared/page-sections). What is
 * Home's own is the room under a row and how far its links reach. They had
 * two heading systems between them, at 16px/600 and 18px/630, with their
 * phone sizes in other features' stylesheets.
 */

/** The row over a shelf, with the room between it and the shelf. */
export const homeSectionRowClass = cn(sectionRowClass, "mb-4 sm:mb-4.5");

/**
 * "Ver todas" and the other ways into the whole, at the end of a row. The
 * target is a control's height (32px, 40px under a finger) and reaches past
 * the row above and below it, so a row that ends in links is as tall as its
 * title, like a row that does not: the popular lists and the screenshots sit
 * side by side and start on one line, and the route's placeholder, which
 * draws the title's line, holds the row's height.
 */
export const homeSectionLinkClass = cn(sectionLinkClass, "-my-2");

/** The line under a shelf's title that says what is on it. */
export const homeSectionLeadClass = "m-0 mt-1 text-11 text-pretty text-muted";
