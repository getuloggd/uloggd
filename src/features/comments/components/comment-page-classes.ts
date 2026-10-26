import { buttonClass } from "@/components/ui/button";
import { cn } from "@/shared/utils/utils";

/**
 * The look of a comment's own page (`/{lang}/comment/<public id>`), read by
 * the page, its client part and its placeholder (`CommentPageSkeleton`), so
 * the placeholder is the page's shape. A plain module, so the server's page
 * and the route's skeleton can both import it.
 *
 * An item's page in the site's frame: the gutters and the top every page
 * opens at, the conversation in a panel at the cards' 12px (a review's and a
 * session's card surface), its replies under it in a section of their own,
 * as an item's comments sit under the item, and from 1024px a rail beside
 * them with the item's card, at the journey's, the wallet's and a company's
 * widths. On a phone everything is one column, the item's card first.
 *
 * In the panel, from the top: the earlier comments in a chain (not stepped
 * in, a line from each avatar to the next), the opened comment, Twitter's
 * way (a 48px avatar, its words at 17px, the whole date, the counts and the
 * actions between hairlines), and the reply box with the reader's avatar
 * beside it. The replies are drawn by `CommentThread`, with the thread's
 * own lines (`comment-thread-classes.ts`).
 */

/** The page: the gutters and the top every page opens at. */
export const commentPageClass =
  "w-full min-w-0 px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8 lg:pb-18";

/**
 * The conversation and, from 1024px, the rail beside it (19rem, 21rem from
 * 1280px), the rail at the content's right edge and the conversation taking
 * the rest, as a wallet's, a company's and a journey's are. A reading width
 * on the conversation left a wide window's middle empty, the very complaint
 * this page was redone for. The item's card comes first in the markup:
 * first on a phone, in the rail from 1024px.
 */
export const commentLayoutClass =
  "grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_21rem]";

/** The conversation's column: the first, beside the rail, from 1024px. */
export const commentMainClass =
  "grid min-w-0 content-start lg:col-start-1 lg:row-start-1";

/**
 * The item's card, and its placeholder's frame: a row on a phone (the
 * picture, then what the item is, its name and whose it is), and from
 * 1024px the rail's card, the picture beside the words, then whose it is
 * and its facts across the card.
 */
export const commentContextFrameClass =
  "flex min-w-0 items-center gap-3 rounded-12 border border-edge bg-panel p-3 lg:col-start-2 lg:row-start-1 lg:grid lg:grid-cols-[auto_minmax(0,1fr)] lg:items-start lg:gap-x-3.5 lg:gap-y-3.5 lg:p-4";

/** A card led by a shot's or a clip's frame: the frame across its top. */
export const commentContextWideClass = "lg:grid-cols-[minmax(0,1fr)]";

/** The card is one link to the item, the in-app cards' hover and ring. */
export const commentContextCardClass = cn(
  commentContextFrameClass,
  "no-underline transition-[border-color,background-color] duration-(--motion-quick) hover:border-control-hover hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
);

/** A game's cover on the card, 3:4 at 40px wide, 64px in the rail. */
export const commentContextCoverClass =
  "relative grid aspect-3/4 w-10 flex-none place-items-center overflow-hidden rounded-8 bg-inset text-muted lg:w-16";

/**
 * A shot's or a clip's frame on the card, 16:9 at 40px high, and in the
 * rail the card's width.
 */
export const commentContextFrameThumbClass =
  "relative aspect-video h-10 flex-none overflow-hidden rounded-8 bg-inset lg:h-auto lg:w-full lg:rounded-10";

/**
 * The card's words: what the item is (in the accent, as a shot's card says
 * what it is of), its name, and on a phone whose it is.
 */
export const commentContextTextClass = "grid min-w-0 flex-1 gap-0.5 lg:gap-1";
export const commentContextEyebrowClass =
  "truncate text-11 font-semibold text-brand-bright";
export const commentContextTitleClass =
  "truncate text-13 font-semibold text-fg lg:line-clamp-2 lg:text-15 lg:leading-snug lg:font-[630] lg:whitespace-normal lg:wrap-break-word";
export const commentContextBylineClass =
  "truncate text-11 text-muted lg:hidden";

/** In the rail: whose the item is, with their picture and mark, under a rule. */
export const commentContextAuthorClass =
  "col-span-full flex min-w-0 items-center gap-2 border-t border-line pt-3.5 max-lg:hidden";

/** In the rail: the item's facts on one wrapping line, each with its icon. */
export const commentContextFactsClass =
  "col-span-full m-0 flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1.5 text-11 text-muted max-lg:hidden [&_svg]:flex-none";

/**
 * The conversation's panel, the card surface of a review's and a session's
 * pages: the earlier comments, the opened one and the reply box.
 */
export const commentPanelClass =
  "min-w-0 rounded-12 border border-edge bg-panel px-3.5 pt-1.5 pb-2 sm:px-5 sm:pt-2.5 sm:pb-3";

/**
 * Where the chain's line runs: the middle of the opened comment's 48px
 * avatar. The earlier comments' 32px avatars are centred on it (`pl-2`), so
 * one straight line joins them all.
 */
const CHAIN_X = "left-[calc(1.5rem-1px)]";

/** An earlier comment, or the placeholder for a hidden one above them. */
export const commentEarlierClass = "relative min-w-0 pl-2";

/**
 * The line arriving at an avatar from the one above, down to the avatar's
 * middle, where the picture (drawn over it) hides the rest: an earlier
 * comment's 32px avatar is 16px under its comment's top, the opened
 * comment's 48px one 8px under, so both middles are 32px down.
 */
export const commentIncomingClass = cn(
  "pointer-events-none absolute top-0 h-8 w-[2px] bg-line-strong",
  CHAIN_X,
);

/**
 * The row in the chain that opens the comments folded out of it, the line
 * passing by, the words where the earlier comments' words start.
 */
export const commentChainRowClass =
  "relative flex min-h-9 min-w-0 items-center pl-[3.0625rem]";

export const commentChainRailClass = cn(
  "pointer-events-none absolute top-0 bottom-0 w-[2px] bg-line-strong",
  CHAIN_X,
);

/**
 * Under the opened comment's date, between hairlines, as Twitter draws
 * them: its counts (when it has any), then its actions.
 */
export const commentFocusBarsClass =
  "mt-4 divide-y divide-line border-y border-line";

/** "3 respostas · 12 curtidas", the numbers in the text colour. */
export const commentCountsClass =
  "m-0 flex flex-wrap items-center gap-x-1.5 py-3 text-13 text-muted";

/**
 * The reply box under the opened comment: from 621px the reader's avatar
 * beside the field, as Twitter's is, its 40px column then the form. On a
 * phone the form has the row to itself: a touch screen keeps 130px of the
 * field for its format, GIF and emoji buttons (`CompactField`), and beside
 * an avatar a 320px screen left about eleven letters a line to type in.
 */
export const commentReplyRowClass =
  "grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-3 pt-4 pb-1 sm:grid-cols-[2.5rem_minmax(0,1fr)]";

/** The reader's avatar in it, from 621px. */
export const commentReplyAvatarClass = "max-sm:hidden";

/** The form beside it, without the composer's own rule and padding. */
export const commentReplyFormClass = "border-b-0 py-0";

/**
 * Why there is no reply box: the site's inset notice (a birth date's, an
 * Arcade override's), its icon on the first line of words.
 */
export const commentClosedClass =
  "my-3 flex min-w-0 items-start gap-2.5 rounded-10 border border-line bg-inset p-3 text-12 leading-relaxed text-pretty text-muted [&>svg]:mt-0.75 [&>svg]:flex-none";

/** Something that went wrong, between the panel and the replies. */
export const commentPageErrorClass = "m-0 mt-3 text-12 text-danger";

/**
 * The replies, a section under the panel as an item's comments sit under
 * the item, at the room the item pages leave over theirs.
 */
export const commentRepliesSectionClass = "mt-8 min-w-0 max-sm:mt-6";

/**
 * Its header: "Respostas" and the count, the item threads' heading and
 * badge, and at its end the order of the replies. As tall as the order's
 * button whether or not there is one.
 */
export const commentRepliesHeaderClass =
  "flex min-h-8 min-w-0 items-center justify-between gap-3 border-b border-line pb-3.5";

/** The empty state's room under the header. */
export const commentRepliesEmptyClass = "mt-4";

/**
 * The order of the replies: the quiet small button (it only adjusts the
 * view), the order's name inside it, open while its menu is.
 */
export const commentSortTriggerClass = buttonClass({
  tone: "quiet",
  size: "sm",
  className:
    "min-w-0 px-2 data-popup-open:bg-hover data-popup-open:text-fg [&>svg:last-child]:transition-transform [&>svg:last-child]:duration-(--motion-quick) data-popup-open:[&>svg:last-child]:rotate-180",
});

/**
 * The menu's title, as Twitter's "Ordenar respostas" heads its menu: the
 * menu's label (`DropdownMenu.Label`) at a title's size and colour rather
 * than in small capitals.
 */
export const commentSortTitleClass =
  "pt-2 pb-2 text-13 font-[650] tracking-[-0.01em] text-fg normal-case";
