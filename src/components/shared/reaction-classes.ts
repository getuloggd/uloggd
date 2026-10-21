import { cn } from "@/shared/utils/utils";

/**
 * The like and the comment buttons, one look wherever something can be
 * liked or replied to (decided 2026-10-20, the owner: "fazer botões pra dar
 * like e comentar em qualquer lugar, igual é os de review"). The review
 * card's row had them as bordered buttons, the heart and its count, and a
 * bubble with "Comentar"; the list, award and gallery cards drew the same
 * two facts as small counts that could not be pressed, so liking a list
 * meant opening it first.
 *
 * Two sizes, one shape and one set of colours:
 *
 * - `post`, 32px at 11px type and 8px corners, in the row under a post (a
 *   review, a session, a shot in the feed) and on an item's own page, beside
 *   the share button, at its height and edge;
 * - `card`, 24px at the facts' 10.5px and 6px corners, the same proportions,
 *   at the end of a card's facts (`cardFactsRowClass`): 24px is the smallest
 *   target WCAG 2.5.8 accepts, and the facts' line grows by 8px for it rather
 *   than the card gaining a row.
 *
 * At rest each is an outline in the quiet card edge with the dim text. A like
 * takes the liked colour's edge, wash and text under the pointer and while
 * the reader's own (`data-liked`), with its heart filled; a comment takes the
 * neutral hover. A card's sits over the card's link layer
 * (`.list-preview-link::after` covers a list or award card), so it is
 * pressed rather than the card.
 *
 * A plain module, so a server card and the browser's draw the same classes,
 * and a placeholder can read the card size's height.
 */

export type ReactionSize = "post" | "card";
export type ReactionKind = "like" | "comment";

/** The card size's height, in rem: the facts' line with reactions in it. */
export const REACTION_CARD_REM = 1.5;

/** The icon in each size, in px: the review row's 14, the card's 12. */
export const REACTION_ICON = { post: 14, card: 12 } as const;

const SIZES: Record<ReactionSize, string> = {
  post: "min-h-8 gap-1.5 rounded-8 px-2.5 text-11",
  // The facts' type (card-caption.tsx), 10.5px.
  card: "relative z-2 h-6 gap-1 rounded-6 px-1.75 text-[0.65625rem]",
};

const KINDS: Record<ReactionKind, string> = {
  like: "hover:border-liked-border hover:bg-liked-soft hover:text-liked data-liked:border-liked-border data-liked:bg-liked-soft data-liked:text-liked",
  comment: "hover:border-dim hover:bg-hover hover:text-fg",
};

export function reactionClass({
  size = "post",
  kind,
  className,
}: {
  size?: ReactionSize;
  kind: ReactionKind;
  className?: string;
}) {
  return cn(
    "inline-flex flex-none cursor-pointer items-center justify-center border border-edge bg-transparent font-semibold whitespace-nowrap text-dim tabular-nums no-underline",
    "transition-[background-color,border-color,color,scale] duration-(--motion-quick) active:scale-[0.97]",
    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
    SIZES[size],
    KINDS[kind],
    className,
  );
}

/** The like and the comment side by side: 4px apart on a card, 8px under a post. */
export function reactionsClass(size: ReactionSize = "post") {
  return cn("flex flex-none items-center", size === "card" ? "gap-1" : "gap-2");
}

/** One of a card's two buttons, waiting: its height, corners and a count's width. */
export const reactionCardSkeletonClass = "skeleton-block h-6 w-9.5 rounded-6";
