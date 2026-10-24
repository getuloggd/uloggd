import { cardLineGapClass } from "@/components/shared/card-caption";
import { getMediaUrl } from "@/features/media/media-url";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";

/**
 * The capture gallery's and the capture page's frames, as class strings.
 *
 * Each is drawn twice: by the page, and by its placeholder while the page is
 * on its way (`ShotsBodySkeleton`, `ContentDetailSkeleton`). Read from one
 * place, the two cannot drift apart, which is what the placeholders' own
 * copies of a stylesheet's numbers did. A plain module, so the server's
 * skeletons and the browser's gallery can both import it.
 */

/**
 * Two columns on a phone, three from a tablet, four from a laptop, and then
 * as many as fit at about 17rem each, so a very wide window gets more
 * pictures rather than bigger ones.
 */
export const shotGridClass =
  "grid grid-cols-2 gap-x-2.5 gap-y-4 md:grid-cols-3 md:gap-x-3.5 md:gap-y-5 xl:grid-cols-4 2xl:grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]";

/**
 * One tile: the picture, then the caption every card about a picture wears
 * (`components/shared/card-caption.tsx`), its lines 4px apart and 11px under
 * the picture (`cardPictureSpaceClass` on the frame): the game, the facts
 * with the like and the comment buttons at their end, then the words. The
 * game is one line, so the facts start on one line across a row whatever
 * the words under them.
 */
export const shotTileClass = cn(
  "relative flex min-w-0 flex-col",
  cardLineGapClass,
);

/**
 * A description drawn by `RichText` (caption) inside a few clamped lines:
 * its paragraphs one under the other, without the blank line `RichText`
 * keeps between blocks or its spacers, and its lists as blocks rather than
 * grids, so the clamp counts lines of words. With the blank line, two
 * paragraphs under a tile's "two lines at most" were three lines tall, the
 * middle one empty; a grid is one box to a clamp, which cannot cut inside it.
 */
export const shotNoteFlowClass =
  "[&>:not(br):not(:first-child)]:mt-0 [&>br]:hidden [&_ul]:block [&_ol]:block";

/**
 * Every picture in one 16:9 shape, cropped: the shape most game captures
 * already are, and the one the profile's capture block and a game's media
 * use, so the three grids of captures on the site read as one.
 */
export const shotFrameClass =
  "relative block aspect-video overflow-hidden rounded-10 border border-edge bg-page";

/**
 * The capture's page: the picture with its card beside it from 1100px, the
 * conversation across the bottom; below 1100px one column, where the card
 * is the bottom of the picture's frame, joined without a seam.
 */
export const shotLayoutClass =
  "grid max-w-220 min-[1100px]:max-w-360 min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(340px,420px)] min-[1100px]:items-start min-[1100px]:gap-5";

/**
 * The picture's frame, on the card surface a review's, a session's and an
 * award's pages use: the panel at 12px with the surface's edge. Below 1100px
 * its bottom edge is the card's top.
 */
export const shotPostClass =
  "min-w-0 overflow-hidden rounded-t-12 border border-b-0 border-edge bg-panel min-[1100px]:rounded-12 min-[1100px]:border-b";

/** The card: who posted it, the game, the words, the reactions. */
export const shotBodyClass =
  "grid min-w-0 content-start gap-3.5 rounded-b-12 border border-t-0 border-edge bg-panel p-3.5 sm:p-4.5 min-[1100px]:rounded-12 min-[1100px]:border-t";

/**
 * The game in the card: its cover beside its name, a row inside the card
 * (raised, at 9px, as Settings' rows are), and the cover at a control's 8px.
 */
export const shotGameClass =
  "grid grid-cols-[52px_minmax(0,1fr)] items-center gap-3 rounded-9 border border-edge bg-raised p-2.25";

export const shotGameCoverClass =
  "relative grid aspect-3/4 place-items-center overflow-hidden rounded-8 bg-page text-muted";

/**
 * The picture a grid or a card draws: the capture's small WebP when it has
 * one, the whole picture otherwise. When the small one cannot be loaded
 * (a capture whose thumbnail went missing), `fallback` is the whole picture,
 * for `SafeImage` to swap to. The capture's own page and the full-screen
 * viewer draw the whole picture.
 */
export function shotThumbnail(
  image: string | null | undefined,
  thumbnail: string | null | undefined,
) {
  const full = getMediaUrl(image) || null;
  const small = getMediaUrl(thumbnail) || null;
  return {
    src: small ?? full,
    fallback: small && full ? full : undefined,
  };
}

/**
 * A game in the gallery's filter: its catalogue name (from its slug when the
 * catalogue no longer knows it) and how many of the gallery's captures the
 * reader can see of it, written in the reader's language for the menu's
 * count badge (`FilterOption.count`). The count stays out of the name, which
 * is what the trigger shows once the game is chosen. The name and the count
 * arrive optional because the gallery asks from the browser, and while the
 * replicas are replaced one at a time an older one answers with the game's id
 * and slug alone: the option is named from the slug, without a count, rather
 * than the gallery failing.
 */
export function shotGameOption(
  game: { game_slug: string; name?: string | null; count?: number | null },
  lang: string,
): { label: string; count?: string } {
  const label = game.name ?? slugTitle(game.game_slug);
  return game.count == null
    ? { label }
    : { label, count: game.count.toLocaleString(lang) };
}
