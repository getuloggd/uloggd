import {
  isCommentScope,
  type CommentScope,
} from "@/features/privacy/comment-scope";
import { canReplyAt } from "./comment-tree";
import type { COMMENT_LEVELS } from "./comments";

/**
 * Who may answer a comment, as the interface asks it before drawing a reply
 * box: the rule each item's page wrote for itself (`review/[id]/page.tsx`,
 * `lists/[id]/page.tsx`, `entry/[id]/page.tsx`, `screenshot-post.tsx`,
 * `award-detail.tsx`, the wall's `CommentsBlock`), written once for the
 * comment page. The database still decides on every post
 * (`create_content_comment`, `create_profile_comment`); this only keeps the
 * page from offering a box the post would then refuse.
 *
 * - A post (a review, a list or tier list, a shot or clip, a session, an
 *   award) answers to two settings, its author's and its own, and both
 *   apply; an award has none of its own (`itemScope` null). Its author may
 *   always comment on it.
 * - A wall answers to its owner's setting alone, and "nobody" closes it for
 *   the owner as well, as the wall itself does (the database would take the
 *   owner's reply, but the wall offers none).
 * - Below the last of `COMMENT_LEVELS` the database takes no reply, so with
 *   a `depth` (the comment's level, 0 for one answered by none) the box
 *   closes there too.
 */
export type ReplyRule = {
  viewerId: string | null;
  /** Whose item it is: the post's author, or the wall's owner. */
  ownerId: string;
  /** The author's setting (`content_comment_scope`, or the wall's). */
  authorScope: string | null | undefined;
  /** The post's own setting; null for an award and a wall. */
  itemScope: string | null | undefined;
  /** Whether the reader follows the item's owner. */
  follows: boolean;
  /** The answered comment's level; left out, only the settings are read. */
  depth?: number;
  kind: keyof typeof COMMENT_LEVELS;
};

/**
 * Why the box is closed, or `open`: signed out, a setting of "nobody", a
 * setting of followers the reader is not one of, or the conversation's last
 * level. A closed box says which (the comment page's notices).
 */
export type ReplyState =
  "open" | "signed-out" | "nobody" | "followers" | "depth";

/** A setting the reader cannot name is read as the default, everyone. */
const scopeOf = (value: string | null | undefined): CommentScope =>
  isCommentScope(value) ? value : "EVERYONE";

export function replyState(rule: ReplyRule): ReplyState {
  if (!rule.viewerId) return "signed-out";
  const owner = rule.viewerId === rule.ownerId;
  const scopes =
    rule.kind === "profile"
      ? [scopeOf(rule.authorScope)]
      : [scopeOf(rule.authorScope), scopeOf(rule.itemScope)];
  // The stricter setting speaks first, as the item pages' notices do.
  if (scopes.includes("NOBODY") && (rule.kind === "profile" || !owner))
    return "nobody";
  if (scopes.includes("FOLLOWERS") && !owner && !rule.follows)
    return "followers";
  if (rule.depth !== undefined && !canReplyAt(rule.kind, rule.depth))
    return "depth";
  return "open";
}

export function canReply(rule: ReplyRule) {
  return replyState(rule) === "open";
}
