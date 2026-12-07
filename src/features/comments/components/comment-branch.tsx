"use client";

import {
  Check,
  CornerDownRight,
  Flag,
  Link2,
  LoaderCircle,
  MessageSquareText,
  MoreHorizontal,
  Pencil,
  Send,
  ShieldX,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { Fragment, useRef, type ReactNode } from "react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { getMediaUrl } from "@/features/media/media-url";
import { useStaffRemovable } from "@/features/moderation/components/staff-remove";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import { commentHref } from "@/features/comments/comment-paths";
import { canReplyAt, type ThreadNode } from "@/features/comments/comment-tree";
import type { CommentRow } from "@/features/comments/comment-types";
import { INLINE_LEVELS } from "@/features/comments/comments";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  CommentActionTip,
  commentActionClass,
  commentActionWordClass,
  CommentArticle,
  CommentInlineForm,
  CommentLike,
  PendingComment,
  UnavailableComment,
} from "./comment-parts";
import { CommentGifView } from "./comment-gif";
import {
  commentElbowClass,
  commentFocusActionsClass,
  commentJoinedClass,
  commentRailClass,
  commentRepliesClass,
  commentReplyBoxClass,
  commentRowActionClass,
  commentRowClass,
} from "./comment-thread-classes";
import type { CommentController } from "./use-comment-thread";

/** What every branch of one thread shares. */
export type BranchContext = {
  controller: CommentController;
  /** Whether the reader may comment here at all (the item's and author's scopes). */
  canReply: boolean;
  /** The database level of the thread's first comments: 0, or under an opened comment. */
  baseDepth: number;
  menuExtras?: CommentMenuExtras;
  /** Opens the folded replies under a comment. */
  onOpen: (id: string) => void;
};

/** A comment's name as the thread shows it. */
export const commentName = (comment: CommentRow) =>
  comment.display_name || `@${comment.username}`;

/** Edited, as opposed to saved once: the two times a second or more apart. */
export const commentEdited = (comment: CommentRow) =>
  !comment.deleted_at &&
  new Date(comment.updated_at).getTime() -
    new Date(comment.created_at).getTime() >
    1000;

/**
 * "Mostrar mais N respostas", singular and plural written out.
 */
function foldedWords(count: number, lang: UiLang) {
  const n = count.toLocaleString(lang);
  return count === 1
    ? tri(
        lang,
        "Mostrar mais 1 resposta",
        "Show 1 more reply",
        "Mostrar 1 respuesta más",
      )
    : tri(
        lang,
        `Mostrar mais ${n} respostas`,
        `Show ${n} more replies`,
        `Mostrar ${n} respuestas más`,
      );
}

/** "Continuar conversa · N respostas", singular and plural written out. */
function continuedWords(count: number, lang: UiLang) {
  const n = count.toLocaleString(lang);
  return count === 1
    ? tri(
        lang,
        "Continuar conversa · 1 resposta",
        "Continue this thread · 1 reply",
        "Continuar conversación · 1 respuesta",
      )
    : tri(
        lang,
        `Continuar conversa · ${n} respostas`,
        `Continue this thread · ${n} replies`,
        `Continuar conversación · ${n} respuestas`,
      );
}

/**
 * The line into one thing in a reply list: the elbow, and the rail on to
 * the next one unless it is the last.
 */
function Joint({ join, last }: { join: "comment" | "row"; last: boolean }) {
  return (
    <>
      {!last && <span aria-hidden className={commentRailClass} />}
      <span aria-hidden className={commentElbowClass(join, last)} />
    </>
  );
}

/**
 * One row of a comment's more menu. The menu and the right-click menu are
 * drawn from the same rows (`useCommentMenu`), so a comment offers the same
 * actions, with the same names, wherever it is drawn and however it is
 * asked.
 */
export type CommentMenuAction = {
  key: string;
  label: string;
  icon: ReactNode;
  /** Something that goes: the menus' danger tone. */
  danger?: boolean;
  /**
   * The right-click menu's name for it (`data-context-action`); none for
   * what that menu offers on its own ("Abrir comentário", "Copiar link do
   * comentário").
   */
  context?: "edit" | "delete" | "report" | "block" | "moderate";
  /** A page to open rather than something to do. */
  href?: string;
  /** Left open after it, to show what it did (the copied link). */
  keepOpen?: boolean;
  onSelect?: () => void;
};

/** Extra rows for a comment's more menu (the wall's "Bloquear usuário"). */
export type CommentMenuExtras = (comment: CommentRow) => CommentMenuAction[];

/**
 * Everything that can be done to a comment besides liking and answering
 * it, in groups the menu divides: reaching it ("Abrir comentário", and
 * "Copiar link do comentário"); what its author may do, and the item's
 * owner may delete; what another reader may do (report it, and on a wall
 * block its author); and staff's removal. Each action is here once, so it
 * is drawn once per comment (owner, 2026-10-26: "olha as incoerências e
 * redundâncias"). "Abrir comentário" is left out where the row already
 * goes there: on the comment's own page, and on an earlier comment of a
 * page's chain, whose Responder opens its page (`opensPage`), as its time
 * does.
 */
function useCommentMenu(
  controller: CommentController,
  comment: CommentRow,
  opensPage: boolean,
  menuExtras?: CommentMenuExtras,
): CommentMenuAction[][] {
  const { lang, viewerId, source } = controller;
  const t = uiText(lang);
  const isAuthor = Boolean(viewerId) && viewerId === comment.author_id;
  const canDelete =
    isAuthor || (Boolean(viewerId) && viewerId === source.ownerId);
  const staff = useStaffRemovable(comment.author_id);
  const copied = controller.copied === comment.id;

  const reach: CommentMenuAction[] = [];
  if (!opensPage)
    reach.push({
      key: "open",
      label: tri(lang, "Abrir comentário", "Open comment", "Abrir comentario"),
      icon: <MessageSquareText size={14} />,
      href: commentHref(lang, comment.public_id),
    });
  reach.push({
    key: "copy",
    // The right-click menu's words for it (`site-context-menu.tsx`), one
    // name in both: over a comment that menu also offers "Copiar link" for
    // the link under the pointer (at least the author's name), so the
    // comment's own is named as the comment's.
    label: copied
      ? t.linkCopied
      : tri(
          lang,
          "Copiar link do comentário",
          "Copy comment link",
          "Copiar enlace del comentario",
        ),
    icon: copied ? <Check size={14} /> : <Link2 size={14} />,
    keepOpen: true,
    onSelect: () => void controller.copyLink(comment),
  });

  const own: CommentMenuAction[] = [];
  if (isAuthor)
    own.push({
      key: "edit",
      label: t.edit,
      icon: <Pencil size={14} />,
      context: "edit",
      onSelect: () => controller.startEdit(comment),
    });
  if (canDelete)
    own.push({
      key: "delete",
      label: t.delete,
      icon: <Trash2 size={14} />,
      danger: true,
      context: "delete",
      onSelect: () => controller.askDelete(comment),
    });

  const others: CommentMenuAction[] = [];
  if (viewerId && !isAuthor)
    others.push({
      key: "report",
      label: tri(
        lang,
        "Denunciar comentário",
        "Report comment",
        "Denunciar comentario",
      ),
      icon: <Flag size={14} />,
      context: "report",
      onSelect: () => controller.setReporting(comment),
    });
  others.push(...(menuExtras?.(comment) ?? []));

  const moderation: CommentMenuAction[] = staff
    ? [
        {
          key: "moderate",
          label: tri(lang, "Moderar", "Moderate", "Moderar"),
          icon: <ShieldX size={14} />,
          danger: true,
          context: "moderate",
          onSelect: () => controller.setModerating(comment),
        },
      ]
    : [];

  return [reach, own, others, moderation].filter((group) => group.length);
}

/**
 * A comment's more menu, at the end of its row of actions on every
 * surface: the groups of `useCommentMenu` between separators, the
 * destructive rows in the danger tone. A row that opens something (the
 * edit form, a question) runs once the menu has closed and given the
 * focus back, so the form or the dialog takes it from there; "Copiar link
 * do comentário" stays open to say it copied.
 */
function CommentMoreMenu({
  lang,
  groups,
}: {
  lang: UiLang;
  groups: CommentMenuAction[][];
}) {
  const queued = useRef<(() => void) | null>(null);
  const moreLabel = tri(
    lang,
    "Mais ações do comentário",
    "More comment actions",
    "Más acciones del comentario",
  );
  return (
    <DropdownMenu.Root
      onOpenChangeComplete={(open) => {
        const run = queued.current;
        queued.current = null;
        if (!open && run) window.requestAnimationFrame(run);
      }}
    >
      <Tooltip label={moreLabel}>
        <DropdownMenu.Trigger asChild>
          <button
            className={cn(
              "profile-comment-more",
              // Held in its hover look while its menu is open.
              commentActionClass(
                "comment",
                "min-w-8 px-0 data-popup-open:border-dim data-popup-open:bg-hover data-popup-open:text-fg",
              ),
            )}
            data-ui
            type="button"
            aria-label={moreLabel}
          >
            <MoreHorizontal size={15} aria-hidden />
          </button>
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content sideOffset={6} align="end">
          {groups.map((group, index) => (
            <Fragment key={group[0].key}>
              {index > 0 && <DropdownMenu.Separator />}
              {group.map((action) =>
                action.href ? (
                  <DropdownMenu.Item key={action.key} asChild>
                    <Link href={action.href}>
                      {action.icon}
                      {action.label}
                    </Link>
                  </DropdownMenu.Item>
                ) : (
                  <DropdownMenu.Item
                    key={action.key}
                    tone={action.danger ? "danger" : undefined}
                    closeOnClick={!action.keepOpen}
                    onSelect={() => {
                      if (action.keepOpen) action.onSelect?.();
                      else queued.current = action.onSelect ?? null;
                    }}
                  >
                    {action.icon}
                    {action.label}
                  </DropdownMenu.Item>
                ),
              )}
            </Fragment>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * The more menu's actions for the right-click menu, which offers the
 * buttons in a comment named by `data-context-action`. Hidden, so out of
 * the tab order and of what a screen reader reads (the more menu is how
 * the page offers them); the right-click menu takes them by
 * `data-context-menu-only` and names them by their words, so its rows are
 * the more menu's: "Editar", "Excluir", "Denunciar comentário",
 * "Bloquear usuário", "Moderar".
 */
function CommentContextActions({ groups }: { groups: CommentMenuAction[][] }) {
  const actions = groups
    .flat()
    .filter((action) => action.context && action.onSelect);
  if (!actions.length) return null;
  return (
    <span hidden data-context-menu-only="">
      {actions.map((action) => (
        <button
          key={action.key}
          type="button"
          tabIndex={-1}
          data-context-action={action.context}
          data-ui
          onClick={action.onSelect}
        >
          {action.label}
        </button>
      ))}
    </span>
  );
}

/**
 * The row of actions under a comment, the same on every surface: the like
 * with its count, Responder where an answer can be written in place, and
 * the more menu with everything else. Under the comment opened on its own
 * page (`focus`) there is no Responder, since its reply box is right under
 * it, and the row ends the comment with a hairline over that box. In the
 * chain above it `onReply` opens the earlier comment's own page, where its
 * box is, so its menu leaves "Abrir comentário" out when Responder is
 * drawn: Responder and its time already go there.
 */
export function CommentActionsRow({
  controller,
  comment,
  depth,
  canReply,
  size = "thread",
  menuExtras,
  onReply,
}: {
  controller: CommentController;
  comment: CommentRow;
  /** The comment's database level, 0 for one answered by none. */
  depth: number;
  /** Whether the reader may reply here at all; the level is checked too. */
  canReply: boolean;
  size?: "thread" | "focus";
  menuExtras?: CommentMenuExtras;
  onReply?: () => void;
}) {
  const { lang } = controller;
  const t = uiText(lang);
  const focus = size === "focus";
  const like = controller.likeOf(comment);
  const showReply = !focus && canReply && canReplyAt(controller.kind, depth);
  const groups = useCommentMenu(
    controller,
    comment,
    focus || (showReply && Boolean(onReply)),
    menuExtras,
  );
  return (
    <footer
      className={cn(
        "profile-comment-actions flex flex-wrap items-center gap-2",
        focus ? commentFocusActionsClass : "mt-2.5",
      )}
    >
      <CommentLike
        lang={lang}
        count={like.count}
        liked={like.liked}
        canLike={controller.canLike}
        pending={like.pending}
        onToggle={() => void controller.toggleLike(comment)}
      />
      {showReply && (
        <CommentActionTip label={t.reply}>
          <button
            className={cn(
              "profile-comment-reply-action",
              commentActionClass("comment"),
            )}
            data-context-action="reply"
            data-ui
            type="button"
            aria-expanded={
              onReply ? undefined : controller.replyTo === comment.id
            }
            onClick={() =>
              onReply ? onReply() : controller.startReply(comment)
            }
          >
            <CornerDownRight size={13} aria-hidden />
            <span className={commentActionWordClass}>{t.reply}</span>
          </button>
        </CommentActionTip>
      )}
      <CommentMoreMenu lang={lang} groups={groups} />
      <CommentContextActions groups={groups} />
    </footer>
  );
}

/**
 * The reply box under the comment it answers, one step in, saying whom it
 * answers.
 */
function ReplyBox({
  controller,
  comment,
}: {
  controller: CommentController;
  comment: CommentRow;
}) {
  const { lang, pending } = controller;
  const t = uiText(lang);
  const name = commentName(comment);
  const key = `reply-${comment.id}`;
  return (
    <CommentInlineForm
      label={tri(
        lang,
        `Respondendo a ${name}`,
        `Replying to ${name}`,
        `Respondiendo a ${name}`,
      )}
      value={controller.replyBody}
      lang={lang}
      pending={Boolean(pending)}
      submitLabel={t.reply}
      submitIcon={
        pending === key ? (
          <LoaderCircle className="animate-spin" size={13} aria-hidden />
        ) : (
          <Send size={13} />
        )
      }
      placeholder={tri(
        lang,
        "Escreva sua resposta…",
        "Write your reply…",
        "Escribe tu respuesta…",
      )}
      onChange={(value) => {
        controller.setReplyBody(value);
        controller.clearTargetedError(key);
      }}
      onCancel={controller.cancelReply}
      onSubmit={(text) => void controller.submitReply(text)}
      error={
        controller.errorTarget === key
          ? (controller.error ?? undefined)
          : undefined
      }
      spoiler={{
        checked: controller.replySpoilers,
        onCheckedChange: controller.setReplySpoilers,
      }}
      gif={controller.gifField("reply")}
    />
  );
}

/**
 * One comment and what hangs under it: its reply box, its replies (folded
 * past the first ones), the way on to its page below the levels drawn in
 * place, and a reply being posted. `joint` when it is itself a reply, for
 * the line into it.
 */
export function CommentBranch({
  node,
  ctx,
  joint,
}: {
  node: ThreadNode;
  ctx: BranchContext;
  joint?: { last: boolean };
}) {
  const { controller } = ctx;
  const { lang } = controller;
  const t = uiText(lang);
  const comment = node.row;
  const reply = node.level > 0;
  // Under a placeholder for a hidden comment this counts from the
  // placeholder, not from the top of the conversation, which the reader
  // cannot see; a reply past the limit is then refused by the database,
  // and its message says the conversation is full.
  const depth = ctx.baseDepth + node.level;
  // What hangs under the comment, in order, each joined to its line.
  const items: Array<
    | { key: string; reply: ThreadNode }
    | { key: string; join: "comment" | "row"; body: ReactNode }
  > = [];

  if (comment && controller.replyTo === comment.id)
    items.push({
      key: "reply-box",
      join: "row",
      body: (
        <div className={commentReplyBoxClass}>
          <ReplyBox controller={controller} comment={comment} />
        </div>
      ),
    });
  const fold = {
    key: "folded",
    join: "row" as const,
    body: (
      <div className={commentRowClass}>
        <button
          type="button"
          data-ui
          className={commentRowActionClass}
          aria-expanded={false}
          onClick={() => ctx.onOpen(node.id)}
        >
          {foldedWords(node.folded, lang)}
        </button>
      </div>
    ),
  };
  node.replies.forEach((child, position) => {
    if (node.folded && position === node.foldAt) items.push(fold);
    items.push({ key: child.id, reply: child });
  });
  if (node.folded && node.foldAt >= node.replies.length) items.push(fold);
  if (comment && node.continued > 0)
    items.push({
      key: "continued",
      join: "row",
      body: (
        <div className={commentRowClass}>
          <Link
            href={commentHref(lang, comment.public_id)}
            data-ui
            className={commentRowActionClass}
          >
            {continuedWords(node.continued, lang)}
          </Link>
        </div>
      ),
    });
  if (comment && controller.pending === `reply-${comment.id}`)
    items.push({
      key: "pending",
      join: "comment",
      body: <PendingComment lang={lang} avatarSize="reply" />,
    });

  const editing = comment && controller.editing === comment.id;
  const deleted = Boolean(comment?.deleted_at);
  return (
    <div
      className={commentJoinedClass}
      data-thread-root={reply ? undefined : ""}
    >
      {joint && <Joint join="comment" last={joint.last} />}
      {comment ? (
        <CommentArticle
          id={comment.public_id}
          deleted={deleted}
          removedByStaff={comment.removed_by_staff}
          spoiler={comment.contains_spoilers}
          lang={lang}
          username={comment.username}
          name={commentName(comment)}
          avatarUrl={getMediaUrl(comment.avatar_url)}
          avatarFrame={comment.avatar_frame}
          avatarSize={reply ? "reply" : "md"}
          createdAt={comment.created_at}
          edited={commentEdited(comment)}
          openHref={commentHref(lang, comment.public_id)}
          trunk={items.length > 0}
          badge={
            comment.verified && (
              <VerifiedBadge lang={lang} profileId={comment.author_id} />
            )
          }
          body={comment.body}
          // Its GIF under the words, behind the spoiler cover with them;
          // a removed comment has none.
          media={
            comment.gif ? (
              <CommentGifView gif={comment.gif} lang={lang} />
            ) : undefined
          }
          editor={
            editing ? (
              <CommentInlineForm
                className="mt-2.25"
                hiddenLabel={tri(
                  lang,
                  "Editar comentário",
                  "Edit comment",
                  "Editar comentario",
                )}
                value={controller.editBody}
                lang={lang}
                pending={Boolean(controller.pending)}
                submitLabel={t.save}
                submitIcon={
                  controller.pending === `edit-${comment.id}` ? (
                    <LoaderCircle
                      className="animate-spin"
                      size={13}
                      aria-hidden
                    />
                  ) : null
                }
                onChange={(value) => {
                  controller.setEditBody(value);
                  controller.clearTargetedError(`edit-${comment.id}`);
                }}
                onCancel={controller.cancelEdit}
                onSubmit={(text) => void controller.saveEdit(text)}
                error={
                  controller.errorTarget === `edit-${comment.id}`
                    ? (controller.error ?? undefined)
                    : undefined
                }
                spoiler={{
                  checked: controller.editSpoilers.to,
                  staff: controller.editSpoilers.staff,
                  onCheckedChange: (to) =>
                    controller.setEditSpoilers((current) => ({
                      ...current,
                      to,
                    })),
                }}
                gif={controller.gifField("edit")}
              />
            ) : null
          }
          // Only the comment being edited loses its row; a removed one has
          // none, rather than an empty footer.
          actions={
            !deleted && !editing ? (
              <CommentActionsRow
                controller={controller}
                comment={comment}
                depth={depth}
                // Below the levels drawn in place (a reply the reader just
                // posted) the conversation goes on from the comment's page.
                canReply={ctx.canReply && node.level < INLINE_LEVELS}
                menuExtras={ctx.menuExtras}
              />
            ) : null
          }
        />
      ) : (
        <UnavailableComment lang={lang} trunk={items.length > 0} />
      )}
      {items.length > 0 && (
        <div className={commentRepliesClass(node.level)}>
          {items.map((item, position) => {
            const last = position === items.length - 1;
            return "reply" in item ? (
              <CommentBranch
                key={item.key}
                node={item.reply}
                ctx={ctx}
                joint={{ last }}
              />
            ) : (
              <div key={item.key} className={commentJoinedClass}>
                <Joint join={item.join} last={last} />
                {item.body}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
