import { cn } from "@/shared/utils/utils";

/**
 * The look of a comment's own page (`/{lang}/comment/<public id>`), read by
 * the page, its client part and its placeholder (`CommentPageSkeleton`), so
 * the placeholder is the page's shape. A plain module, so the server's page
 * and the route's skeleton can both import it.
 *
 * One 640px column at the site's gutters: on a phone everything is one
 * column at the full width. From the top: the item's card, the earlier
 * comments in a chain (not stepped in, a line from each avatar to the
 * next), the opened comment, the reply box and the replies, which
 * `CommentThread` draws with the thread's own lines
 * (`comment-thread-classes.ts`).
 */

/** The page: the gutters and the top every page opens at. */
export const commentPageClass =
  "w-full min-w-0 px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8 lg:pb-18";

/** The column the page sits in, at the gutter like every page. */
export const commentColumnClass = "grid min-w-0 max-w-160";

/** The item's card, and its placeholder's frame. */
export const commentContextFrameClass =
  "flex min-w-0 items-center gap-3 rounded-12 border border-line bg-panel p-3";

/** The card is one link to the item, the in-app cards' hover and ring. */
export const commentContextCardClass = cn(
  commentContextFrameClass,
  "no-underline transition-[border-color,background-color] duration-(--motion-quick) hover:border-control-hover hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
);

/** A game's cover on the card, 3:4 at 40px wide. */
export const commentContextCoverClass =
  "relative grid aspect-3/4 w-10 flex-none place-items-center overflow-hidden rounded-8 bg-inset text-muted";

/** A shot's or a clip's frame on the card, 16:9 at 40px high. */
export const commentContextFrameThumbClass =
  "relative aspect-video h-10 flex-none overflow-hidden rounded-8 bg-inset";

/** The card's words: what the item is, its name, whose it is. */
export const commentContextTextClass = "grid min-w-0 flex-1 gap-0.5";
export const commentContextEyebrowClass = "truncate text-11 text-muted";
export const commentContextTitleClass =
  "truncate text-13 font-semibold text-fg";
export const commentContextBylineClass = "truncate text-11 text-muted";

/** Room between the card and the conversation. */
export const commentConversationClass = "mt-2 grid min-w-0";

/**
 * Where the chain's line runs: the middle of the opened comment's 40px
 * avatar. The earlier comments' 32px avatars are centred on it (`pl-1`), so
 * one straight line joins them all.
 */
const CHAIN_X = "left-[calc(1.25rem-1px)]";

/** An earlier comment, or the placeholder for a hidden one above them. */
export const commentEarlierClass = "relative min-w-0 pl-1";

/**
 * The line arriving at an avatar from the one above, down to the avatar's
 * middle, where the picture (drawn over it) hides the rest: a 32px avatar
 * 16px under its comment's top, the opened comment's 40px one 8px under.
 */
export function commentIncomingClass(size: "md" | "lg") {
  return cn(
    "pointer-events-none absolute top-0 w-[2px] bg-line-strong",
    CHAIN_X,
    size === "md" ? "h-8" : "h-7",
  );
}

/**
 * The row in the chain that opens the comments folded out of it, the line
 * passing by, the words where the earlier comments' words start.
 */
export const commentChainRowClass =
  "relative flex min-h-9 min-w-0 items-center pl-[2.8125rem]";

export const commentChainRailClass = cn(
  "pointer-events-none absolute top-0 bottom-0 w-[2px] bg-line-strong",
  CHAIN_X,
);

/** "3 respostas · 12 curtidas", between two rules, under the date. */
export const commentCountsClass =
  "mt-3 mb-0 flex flex-wrap items-center gap-x-1.5 border-y border-line py-2.5 text-12 text-muted";

/** The reply box (or why there is none) under the opened comment. */
export const commentReplyAreaClass = "mt-2 min-w-0 border-t";
