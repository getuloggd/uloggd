import { cn } from "@/shared/utils/utils";

/**
 * The look of a comment thread, read by the thread, its two sections, the
 * comment page and their placeholders, so a placeholder is the thread's
 * shape. A plain module, so a server component can read it too.
 *
 * The lines (docs/architecture/frontend-styling.md, "Comment threads"): a
 * 2px line hangs from the centre of a comment's avatar while it has
 * anything under it, and each reply joins it with a rounded elbow that ends
 * 4px before the reply's avatar, at the avatar's middle. The line goes on
 * past a reply only to reach the next one. Every measure is in rem, as the
 * avatars are, so the lines stay on the avatars at every reading size; only
 * the lines' width is in px.
 *
 * | | reply avatar | step in per level |
 * | --- | --- | --- |
 * | phone | 24px | 28px under a first comment, 24px under a reply |
 * | from 621px | 32px | 32px |
 */

/**
 * A first comment's avatar, every width, or a reply's (24px on a phone);
 * `lg` is the comment opened on its own page alone, at 48px.
 */
export type CommentAvatarSize = "md" | "reply" | "lg";

/** The avatar's box, for the picture, a vacant circle and a placeholder. */
export const commentAvatarBoxClass: Record<CommentAvatarSize, string> = {
  md: "size-8",
  reply: "size-6 sm:size-8",
  lg: "size-12",
};

/** A line as tall as the avatar beside it: a removed comment's words. */
export const commentAvatarRowClass: Record<CommentAvatarSize, string> = {
  md: "min-h-8",
  reply: "min-h-6 sm:min-h-8",
  lg: "min-h-12",
};

/**
 * A comment's frame: the avatar's column and the words. The padding and the
 * column are what the lines are measured from. Under the opened comment's
 * (`lg`) header row its words, date and actions span both columns.
 */
export const commentFrameClass: Record<CommentAvatarSize, string> = {
  md: "relative grid max-w-full grid-cols-[2rem_minmax(0,1fr)] gap-x-2.25 py-4",
  reply:
    "relative grid max-w-full grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2.25 py-3 sm:grid-cols-[2rem_minmax(0,1fr)]",
  lg: "relative grid max-w-full grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-3 gap-y-3 pt-2",
};

/**
 * The line under a comment's avatar, from its centre (hidden under the
 * picture, which sits above it) to the comment's foot, where its replies
 * begin.
 */
export const commentTrunkClass: Record<"md" | "reply", string> = {
  md: "pointer-events-none absolute bottom-0 left-[calc(1rem-1px)] top-8 w-[2px] bg-line-strong",
  reply:
    "pointer-events-none absolute bottom-0 left-[calc(0.75rem-1px)] top-6 w-[2px] bg-line-strong sm:left-[calc(1rem-1px)] sm:top-7",
};

/**
 * The replies under a comment, one step in: the line falls from the
 * answered avatar's centre at the step's start.
 */
export function commentRepliesClass(level: number) {
  return cn("min-w-0", level === 0 ? "pl-7 sm:pl-8" : "pl-6 sm:pl-8");
}

/** Where the line runs, from a reply's own edge. */
const LINE_X = "left-[calc(-0.75rem-1px)] sm:left-[calc(-1rem-1px)]";

/** What sits in a reply list: a reply, the reply box, a row of its own. */
export const commentJoinedClass = "relative min-w-0";

/** The line passing a reply on its way to the next one. */
export const commentRailClass = cn(
  "pointer-events-none absolute top-0 bottom-0 w-[2px] bg-line-strong",
  LINE_X,
);

/**
 * The elbow into a reply, ending at the middle of its avatar (`comment`) or
 * of a row the thread draws (`row`: "Mostrar mais", "Continuar conversa",
 * the reply box's label). Beside a rail it leaves its first 2px to the rail:
 * the lines are translucent, and the two drawn over each other would show a
 * darker joint.
 */
export function commentElbowClass(join: "comment" | "row", last: boolean) {
  return cn(
    "pointer-events-none absolute top-0 rounded-bl-10 border-b-2 border-l-2 border-line-strong",
    LINE_X,
    "w-[calc(0.5rem+1px)] sm:w-[calc(0.75rem+1px)]",
    join === "comment"
      ? "h-[calc(1.5rem+1px)] sm:h-[calc(1.75rem+1px)]"
      : "h-[calc(1.125rem+1px)]",
    !last && "[clip-path:inset(0_0_0_2px)]",
  );
}

/** A row the thread draws among replies, as tall as its elbow expects. */
export const commentRowClass = "flex h-9 min-w-0 items-center";

/** The link or button in such a row. */
export const commentRowActionClass =
  "min-w-0 truncate rounded-4 text-11 font-semibold text-brand-bright no-underline hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

/**
 * The opened comment's actions (`CommentActionsRow` with `size="focus"`):
 * the thread's row, the like and the more menu side by side under the
 * date, and a hairline under them that ends the comment over its reply
 * box. They were a bar spread across the comment in thirds, under a line
 * of counts that a first like pushed it down by (owner, 2026-10-26: "esses
 * botões afastado aí que não ta muito legal").
 */
export const commentFocusActionsClass = "mt-3 border-b border-line pb-3.5";

/** The reply box, one step in, its label's middle where the elbow ends. */
export const commentReplyBoxClass = "pt-2 pb-3";

/** A comment nobody can see or that was removed: an empty circle for its avatar. */
export function commentVacantAvatarClass(size: CommentAvatarSize) {
  return cn(
    "relative z-1 flex-none rounded-full border border-dashed border-line-strong bg-inset",
    commentAvatarBoxClass[size],
  );
}

/* The section around a thread (`ContentComments`, `ProfileComments`). */

/** A rule above the conversation and room under it; each section adds its margin. */
export const commentSectionClass = "border-t border-line pt-7 max-sm:pt-6";

export const commentHeaderClass =
  "flex items-start justify-between gap-4 border-b border-line pb-4.5";

export const commentHeadingClass =
  "flex scroll-mt-24 items-center gap-1.75 text-15 font-[640] text-fg";

export const commentLeadClass = "mt-1 text-11 text-muted";

/** How many comments, in a small inset badge beside the heading. */
export const commentCountClass =
  "grid h-7 min-w-7 flex-none place-items-center rounded-7 bg-inset px-1.5 text-11 font-[650] text-dim tabular-nums";

export const commentComposerClass = "grid gap-2 border-b border-line py-4";

/** Why there is no composer, or what went wrong, under the heading. */
export const commentNoticeClass =
  "m-0 border-b border-line py-3.25 text-11 text-muted";

export const commentErrorClass = cn(commentNoticeClass, "text-danger");

/**
 * The thread's comments; a rule between two conversations on its first
 * level, none above a comment being posted.
 */
export const commentListClass =
  "grid min-w-0 [&>[data-thread-root]+[data-thread-root]]:border-t [&>[data-thread-root]+[data-thread-root]]:border-line";

export const commentEmptyClass =
  "flex items-center justify-center gap-2 px-4.5 py-6.5 text-11 text-muted";
