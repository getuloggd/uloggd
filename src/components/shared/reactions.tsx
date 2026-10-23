import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { COMMENTS_ANCHOR } from "@/features/comments/comment-anchors";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { LikeButton, type LikeTarget } from "./like-button";
import {
  REACTION_ICON,
  reactionClass,
  reactionsClass,
  type ReactionSize,
} from "./reaction-classes";
import {
  commentLabel,
  commentWords,
  type ReactionSubject,
} from "./reaction-labels";

/**
 * Where a thread starts on an item's page (`ContentComments`). Landing there
 * after the page has streamed in is `CommentAnchor`'s job.
 */
export { COMMENTS_ANCHOR };

/**
 * The site's comment button, the like's partner (`reaction-classes.ts`): the
 * bubble and the count. It leads to the item's conversation, its page at
 * the thread (`href` is the page, the anchor is added), or, given
 * `onClick`, opens the thread where the surface already has it (say whether
 * it is open with `expanded`). A post's shows "Comentar" until somebody has
 * replied and the count after; a card's shows the count, zero included, as
 * its facts always did.
 *
 * No state of its own and no `"use client"`, so a server card draws it as a
 * link and a client surface may hand it a press.
 */
export function CommentButton({
  href,
  onClick,
  expanded,
  count,
  subject,
  lang,
  size = "post",
  className,
}: {
  /** The item's page; empty for the page the reader is on. */
  href?: string;
  onClick?: () => void;
  expanded?: boolean;
  count: number;
  subject?: ReactionSubject;
  lang: UiLang;
  size?: ReactionSize;
  className?: string;
}) {
  const look = reactionClass({ size, kind: "comment", className });
  const label = commentLabel(subject, count, lang, size === "post");
  const content = (
    <>
      <MessageCircle size={REACTION_ICON[size]} aria-hidden />
      <span>
        {size === "post"
          ? commentWords(count, lang)
          : count.toLocaleString(lang)}
      </span>
    </>
  );
  if (onClick)
    return (
      <button
        type="button"
        className={look}
        data-ui
        data-reaction="comment"
        aria-label={label}
        aria-expanded={expanded}
        onClick={onClick}
      >
        {content}
      </button>
    );
  return (
    <Link
      prefetch={false}
      href={`${href ?? ""}#${COMMENTS_ANCHOR}`}
      className={look}
      data-ui
      data-reaction="comment"
      aria-label={label}
    >
      {content}
    </Link>
  );
}

/**
 * The like and the comment side by side, for a card's facts row
 * (`cardFactsRowClass`) or anywhere the pair stands alone. `comments` is
 * left out where the thing has no page to reply on yet.
 */
export function Reactions({
  like,
  comments,
  subject,
  lang,
  size = "card",
  className,
}: {
  like: {
    on: LikeTarget;
    id: string;
    count: number;
    liked: boolean;
    canLike?: boolean;
  };
  comments?: { href: string; count: number } | null;
  subject: ReactionSubject;
  lang: UiLang;
  size?: ReactionSize;
  className?: string;
}) {
  return (
    <span className={cn(reactionsClass(size), className)}>
      <LikeButton
        contentType={like.on}
        contentId={like.id}
        count={like.count}
        liked={like.liked}
        canLike={like.canLike}
        lang={lang}
        size={size}
        subject={subject}
      />
      {comments && (
        <CommentButton
          href={comments.href}
          count={comments.count}
          subject={subject}
          lang={lang}
          size={size}
        />
      )}
    </span>
  );
}
