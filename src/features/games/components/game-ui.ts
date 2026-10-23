import {
  sectionLinkClass,
  sectionRowClass,
} from "@/components/shared/page-sections";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { cn } from "@/shared/utils/utils";

/**
 * The game page's sections are titled the way every page's are
 * (`sectionTitleClass` in a `sectionRowClass` row,
 * components/shared/page-sections). They had three heading systems between
 * them: 16px/620 over the overview's panels, 18px/640 over the other tabs'
 * sections and 17px/620 over the community. What stays the page's own is the
 * room under each row.
 */

/**
 * The row over a panel: the overview's (Sobre o jogo, Mídia, Detalhes,
 * Idiomas) and the community's.
 */
export const gamePanelRowClass = cn(sectionRowClass, "mb-3.5");

/**
 * The row over a section of the other tabs: Vídeos, Galeria, Notícias e
 * eventos, Links, Jogos relacionados.
 */
export const gameSectionRowClass = cn(sectionRowClass, "mb-4.5");

/** How many a section holds, at the end of its row. */
export const gameSectionCountClass =
  "flex-none text-11 font-[550] text-muted tabular-nums";

/**
 * "Ver tudo" at the end of a row. The target is a control's height (32px,
 * 40px under a finger) and reaches past the row above and below it, so the
 * row stays its title's line, which is what the route's placeholder draws.
 */
export const gameSectionLinkClass = cn(sectionLinkClass, "-my-2");

/**
 * The page's sides, every page's gutters (`pageColumnClass`): 12px on a
 * phone, 24px from 621px, 32px from 1024px, on the stage and on the tabs
 * under it, so the cover and the panels start on one line. The stage had
 * 24px (20px under 1101px, 14px on a phone) and the tabs 16px (10px on a
 * phone).
 */
export const gameGutterClass = "px-3 sm:px-6 lg:px-8";

/**
 * A rail panel's header (Classificação, Duração): its icon, then a small
 * label in capitals over the title. The icon is centred on the two lines
 * together, on every panel: Duração's clock was pinned to the top of the
 * pair (`align-items: flex-start` and a 2px nudge) while Classificação's
 * shield sat in the middle of it, so the two headers side by side did not
 * line up (the owner, 2026-10-23).
 */
export const gameRailHeaderClass =
  "flex min-w-0 items-center gap-2.5 [&>svg]:flex-none [&>svg]:text-dim";

export const gameRailEyebrowClass = cn(eyebrowClass, "block leading-normal");

export const gameRailTitleClass =
  "m-0 mt-0.5 text-14 leading-tight font-[620] tracking-[-0.02em] text-fg";

/** The line under a rail panel's content: where its figures come from. */
export const gameRailNoteClass = "m-0 mt-3.5 text-11 leading-normal text-muted";
