"use client";

import { AnimatePresence } from "motion/react";
import { useMemo, useState, type ReactNode } from "react";
import { ReportDialog } from "@/components/shared/report-dialog";
import { buildThread, type ThreadSort } from "@/features/comments/comment-tree";
import type { CommentRow } from "@/features/comments/comment-types";
import { useCommentLanding } from "./comment-anchor";
import {
  CommentBranch,
  type BranchContext,
  type CommentMenuExtras,
} from "./comment-branch";
import { PendingComment } from "./comment-parts";
import type { CommentController } from "./use-comment-thread";

const NO_IDS: ReadonlySet<string> = new Set();

/**
 * One conversation drawn as a thread: every item's (reviews, lists, tier
 * lists, shots, clips, sessions, awards), the profile wall's, and the
 * replies under a comment opened on its own page. The sections around it
 * keep their frame, heading, composer and data; this draws the comments,
 * from flat rows (`buildThread`), with the lines, the folds and the levels
 * in `comment-thread-classes.ts`.
 *
 * Drawn inside a list frame (`commentListClass`), which separates the
 * conversations on the first level.
 */
export function CommentThread({
  controller,
  rows,
  rootParent = null,
  baseDepth = 0,
  canReply,
  order = "newest-first",
  sort,
  complete = true,
  menuExtras,
  empty,
}: {
  controller: CommentController;
  rows: readonly CommentRow[];
  /**
   * The comment the first level answers: none on an item or a wall, the
   * opened comment on its page.
   */
  rootParent?: string | null;
  /** The database level of the first level's comments (0 under nothing). */
  baseDepth?: number;
  /** Whether the reader may reply at all; the levels are checked too. */
  canReply: boolean;
  /** The first level's order; replies are always oldest first. */
  order?: "newest-first" | "oldest-first";
  /**
   * The reader's order for the first level, in place of `order` (the
   * comment page's "Ordenar respostas", with the measures it was taken
   * with); an item's thread has none.
   */
  sort?: ThreadSort;
  /**
   * Whether the rows hold the whole conversation. A wall loads its thirty
   * newest, so a link to an older comment goes to that comment's page.
   */
  complete?: boolean;
  menuExtras?: CommentMenuExtras;
  /** Shown when there is nothing to draw. */
  empty?: ReactNode;
}) {
  const { lang } = controller;
  // Folds the reader opened. They stay open: a group closing by itself
  // after a reply would lose the reader's place.
  const [opened, setOpened] = useState<ReadonlySet<string>>(NO_IDS);
  const linked = useCommentLanding({ rows, rootParent, complete, lang });
  const open = useMemo(
    () => (linked.length ? new Set([...opened, ...linked]) : opened),
    [opened, linked],
  );
  const pinned = useMemo(() => new Set(controller.posted), [controller.posted]);
  const sortBy = sort?.by;
  const sortAuthor = sort?.author ?? null;
  const sortCounts = sort?.counts;
  const tree = useMemo(
    () =>
      buildThread(rows, {
        rootParent,
        order,
        sort: sortBy
          ? { by: sortBy, author: sortAuthor, counts: sortCounts }
          : undefined,
        open,
        pinned,
      }),
    [rows, rootParent, order, sortBy, sortAuthor, sortCounts, open, pinned],
  );
  // Under a reader's order a reply just sent leads the first level, so the
  // one being posted is drawn there too.
  const postsOnTop = order === "newest-first" || Boolean(sortBy);
  const ctx: BranchContext = {
    controller,
    canReply,
    baseDepth,
    menuExtras,
    onOpen: (id) => setOpened((current) => new Set(current).add(id)),
  };
  // A comment being posted on the first level, where it will land.
  const posting = controller.pending === "create" && (
    <PendingComment lang={lang} />
  );
  const reporting = controller.reporting;
  return (
    <>
      {postsOnTop && posting}
      {/* Exit animations need the conversations wrapped, since React
          removes a deleted comment before any transition on it could run. */}
      <AnimatePresence initial={false}>
        {tree.map((node) => (
          <CommentBranch key={node.id} node={node} ctx={ctx} />
        ))}
      </AnimatePresence>
      {!postsOnTop && posting}
      {!tree.length && !posting && empty}
      <ReportDialog
        open={Boolean(reporting)}
        onOpenChange={(next) => {
          if (!next) controller.setReporting(null);
        }}
        subject={
          reporting
            ? {
                kind:
                  controller.source.on === "profile"
                    ? "PROFILE_COMMENT"
                    : "CONTENT_COMMENT",
                id: reporting.id,
                username: reporting.username,
              }
            : null
        }
        lang={lang}
      />
    </>
  );
}
