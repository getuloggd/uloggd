import {
  primaryActionClass,
  secondaryActionClass,
  sectionLinkClass,
  sectionRowClass,
} from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";

/**
 * The band's two links ("Encontrar um jogo" and the library) and the row
 * they sit in, which the route's placeholder draws too. They are the page's
 * call to action and its partner, at the size every hero's are
 * (`primaryActionClass` and `secondaryActionClass`, 44px), the search in the
 * accent; at a toolbar's 40px the band's main link was the one hero action
 * smaller than the rest. From 621px they sit at the band's end, each as wide
 * as its label, and wrap before a label would; on a phone each takes the
 * band's width, one under the other, as a page's actions do there
 * ("Publicar na galeria"), so the band is as tall in every language. They had
 * rules of their own: two equal columns on a phone, where "Montar minha
 * biblioteca" broke onto two left-aligned lines beside a one-line
 * "Encontrar um jogo".
 */
export const homeIntroActionsClass =
  "grid min-w-0 gap-2 sm:flex sm:flex-initial sm:flex-wrap sm:items-center sm:justify-end";
export const homeIntroPrimaryClass = primaryActionClass;
export const homeIntroSecondaryClass = secondaryActionClass;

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
 * title, like a row that does not: the popular lists and the gallery sit
 * side by side and start on one line, and the route's placeholder, which
 * draws the title's line, holds the row's height.
 */
export const homeSectionLinkClass = cn(sectionLinkClass, "-my-2");

/** The line under a shelf's title that says what is on it. */
export const homeSectionLeadClass = "m-0 mt-1 text-11 text-pretty text-muted";

/**
 * How many posts "Últimos registros da comunidade" shows (`CommunityFeed`),
 * and how many cards it and the route's placeholder wait in.
 */
export const HOME_UPDATES = 6;
