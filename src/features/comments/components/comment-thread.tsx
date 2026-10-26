"use client";

import { Trash2 } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useMemo, useState, type ReactNode } from "react";
import { ReportDialog } from "@/components/shared/report-dialog";
import { ConfirmDialog } from "@/features/library/components/confirm-dialog";
import { StaffRemoveDialog } from "@/features/moderation/components/staff-remove";
import { buildThread, type ThreadSort } from "@/features/comments/comment-tree";
import type { CommentRow } from "@/features/comments/comment-types";
import { tri, uiText } from "@/shared/i18n/ui-text";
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
 * conversations on the first level. It holds the questions a comment's
 * more menu and the right-click menu open, once for the whole
 * conversation (on the comment page, for the opened comment and the chain
 * above it too): deleting it, reporting it and, for staff, taking it down.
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
  const t = uiText(lang);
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
  const { deleting, reporting, moderating } = controller;
  const commentKind =
    controller.source.on === "profile" ? "PROFILE_COMMENT" : "CONTENT_COMMENT";
  const deleteKey = deleting ? `delete-${deleting.id}` : null;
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
                kind: commentKind,
                id: reporting.id,
                username: reporting.username,
              }
            : null
        }
        lang={lang}
      />
      {/* Busy until the thread read again shows the comment gone, as the
          spinner on the old bin was; a refusal is said here and the
          question stays to try again. */}
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(next) => {
          if (!next) controller.cancelDelete();
        }}
        lang={lang}
        icon={<Trash2 size={20} />}
        title={tri(
          lang,
          "Excluir este comentário?",
          "Delete this comment?",
          "¿Eliminar este comentario?",
        )}
        description={tri(
          lang,
          "Isso não pode ser desfeito. Se alguém já respondeu, as respostas continuam na conversa.",
          "This cannot be undone. If someone has replied, the replies stay in the conversation.",
          "Esto no se puede deshacer. Si alguien ya respondió, las respuestas siguen en la conversación.",
        )}
        confirmLabel={controller.pending === deleteKey ? t.deleting : t.delete}
        busy={controller.pending === deleteKey}
        error={
          deleteKey && controller.errorTarget === deleteKey
            ? controller.error
            : null
        }
        onConfirm={() => void controller.remove()}
      />
      <StaffRemoveDialog
        open={Boolean(moderating)}
        onOpenChange={(next) => {
          if (!next) controller.setModerating(null);
        }}
        kind={commentKind}
        id={moderating?.id ?? null}
        lang={lang}
        // An item's thread is fetched here, so refreshing the route alone
        // would leave a removed comment sitting where it was.
        onRemoved={() => void controller.refresh()}
      />
    </>
  );
}
