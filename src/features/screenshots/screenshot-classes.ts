import { getMediaUrl } from "@/features/media/media-url";
import { slugTitle } from "@/shared/utils/slug-title";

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
 * One tile: the picture, then what it is of, then when and how it was
 * received. A column as tall as its row, so the last line (`mt-auto`) sits
 * on one line across a row whether or not a tile has a description.
 */
export const shotTileClass = "relative flex min-w-0 flex-col gap-1.75";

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

/** The picture's frame. Below 1100px its bottom edge is the card's top. */
export const shotPostClass =
  "min-w-0 overflow-hidden rounded-t-14 border border-b-0 border-control bg-raised min-[1100px]:rounded-14 min-[1100px]:border-b";

/** The card: who posted it, the game, the words, the reactions. */
export const shotBodyClass =
  "grid min-w-0 content-start gap-3.5 rounded-b-14 border border-t-0 border-control bg-raised p-3.5 sm:p-4.5 min-[1100px]:rounded-14 min-[1100px]:border-t";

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
