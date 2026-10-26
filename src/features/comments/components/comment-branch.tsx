"use client";

import {
  Check,
  CornerDownRight,
  MessageSquareText,
  Flag,
  Link2,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Send,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { iconButtonClass } from "@/components/ui/button";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { getMediaUrl } from "@/features/media/media-url";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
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
  commentToolsClass,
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

/** Extra rows for a comment's more menu (the wall's "Bloquear usuário"). */
export type CommentMenuExtras = (comment: CommentRow) => ReactNode;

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
 * A comment's more menu. In a thread it ends the row of actions: "Abrir
 * comentário", "Copiar link", "Denunciar comentário" for a reader who did
 * not write it, and the surface's own rows (`menuExtras`). On the comment's
 * own page (`focus`) it sits at the end of the opened comment's header, as
 * Twitter's does, where opening the comment would open the page it is on
 * and its link is in the bar; it holds what is left, and is not drawn when
 * nothing is.
 */
export function CommentMoreMenu({
  controller,
  comment,
  size = "thread",
  menuExtras,
}: {
  controller: CommentController;
  comment: CommentRow;
  size?: "thread" | "focus";
  menuExtras?: CommentMenuExtras;
}) {
  const { lang, viewerId } = controller;
  const t = uiText(lang);
  const focus = size === "focus";
  const canReport = Boolean(viewerId) && viewerId !== comment.author_id;
  const moreLabel = tri(
    lang,
    "Mais ações do comentário",
    "More comment actions",
    "Más acciones del comentario",
  );
  const extras = menuExtras?.(comment);
  if (focus && !canReport && !extras) return null;
  // In a thread, the row's bordered button; in the opened comment's header,
  // the quiet icon button an item page's header menu is (a shot's).
  const moreClass = focus
    ? iconButtonClass({
        className: "data-popup-open:bg-hover data-popup-open:text-fg",
      })
    : commentActionClass("comment", "min-w-8 px-0");
  return (
    <DropdownMenu.Root>
      <Tooltip label={moreLabel}>
        <DropdownMenu.Trigger asChild>
          <button
            className={cn("profile-comment-more", moreClass)}
            data-context-action="more"
            data-ui
            type="button"
            aria-label={moreLabel}
          >
            <MoreHorizontal size={focus ? 18 : 15} aria-hidden />
          </button>
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content sideOffset={6} align="end">
          {!focus && (
            <DropdownMenu.Item asChild>
              <Link href={commentHref(lang, comment.public_id)}>
                <MessageSquareText size={14} />
                {tri(
                  lang,
                  "Abrir comentário",
                  "Open comment",
                  "Abrir comentario",
                )}
              </Link>
            </DropdownMenu.Item>
          )}
          {!focus && (
            <DropdownMenu.Item
              onSelect={() => void controller.copyLink(comment)}
            >
              {controller.copied === comment.id ? (
                <Check size={14} />
              ) : (
                <Link2 size={14} />
              )}
              {controller.copied === comment.id ? t.linkCopied : t.copyLink}
            </DropdownMenu.Item>
          )}
          {canReport && (
            <DropdownMenu.Item
              onSelect={() => controller.setReporting(comment)}
            >
              <Flag size={14} />
              {tri(
                lang,
                "Denunciar comentário",
                "Report comment",
                "Denunciar comentario",
              )}
            </DropdownMenu.Item>
          )}
          {extras}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * The row of actions under a comment: like, Responder, the author's and
 * staff's controls after a divider, and the more menu. Drawn in a thread
 * and under the comment opened on its own page; `onReply` replaces the
 * reply box there, where the page has its own.
 *
 * Under the opened comment (`focus`) it is Twitter's bar: Responder, the
 * like with its count, "Copiar link", then the author's and staff's
 * controls, spread evenly with no divider (`commentFocusActionsClass`).
 * Its more menu is in the comment's header there (`CommentMoreMenu`).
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
  const { lang, viewerId, source, pending } = controller;
  const t = uiText(lang);
  const isAuthor = viewerId === comment.author_id;
  const canDelete = isAuthor || viewerId === source.ownerId;
  const like = controller.likeOf(comment);
  const deleteArmed = controller.armedDelete === comment.id;
  const deleteWord =
    pending === `delete-${comment.id}`
      ? t.deleting
      : deleteArmed
        ? tri(lang, "Excluir mesmo?", "Really delete?", "¿Eliminar de verdad?")
        : t.delete;
  const copied = controller.copied === comment.id;
  const likeButton = (
    <CommentLike
      lang={lang}
      count={like.count}
      liked={like.liked}
      canLike={controller.canLike}
      pending={like.pending}
      onToggle={() => void controller.toggleLike(comment)}
    />
  );
  const replyButton = canReply && canReplyAt(controller.kind, depth) && (
    <CommentActionTip label={t.reply}>
      <button
        className={cn(
          "profile-comment-reply-action",
          commentActionClass("comment"),
        )}
        data-context-action="reply"
        data-ui
        type="button"
        aria-expanded={onReply ? undefined : controller.replyTo === comment.id}
        onClick={() => (onReply ? onReply() : controller.startReply(comment))}
      >
        <CornerDownRight size={13} aria-hidden />
        <span className={commentActionWordClass}>{t.reply}</span>
      </button>
    </CommentActionTip>
  );
  const tools = (
    <>
      {isAuthor && (
        <CommentActionTip label={t.edit}>
          <button
            type="button"
            className={commentActionClass("comment")}
            data-context-action="edit"
            data-ui
            onClick={() => controller.startEdit(comment)}
          >
            <Pencil size={13} aria-hidden />
            <span className={commentActionWordClass}>{t.edit}</span>
          </button>
        </CommentActionTip>
      )}
      <StaffRemove
        kind={source.on === "profile" ? "PROFILE_COMMENT" : "CONTENT_COMMENT"}
        id={comment.id}
        lang={lang}
        authorId={comment.author_id}
        // An item's thread is fetched here, so refreshing the route alone
        // leaves a removed comment sitting where it was.
        onRemoved={() => void controller.refresh()}
        compact
      />
      {canDelete && (
        <CommentActionTip label={deleteWord}>
          <button
            type="button"
            className={commentActionClass("comment")}
            disabled={Boolean(pending)}
            data-armed={deleteArmed || undefined}
            data-context-action="delete"
            data-ui
            onClick={() => void controller.remove(comment)}
          >
            {pending === `delete-${comment.id}` ? (
              <LoaderCircle className="animate-spin" size={13} aria-hidden />
            ) : (
              <Trash2 size={13} aria-hidden />
            )}
            {/* Armed, the question is on screen at every width: a red bin
                alone would not say that a second press deletes. */}
            <span className={deleteArmed ? undefined : commentActionWordClass}>
              {deleteWord}
            </span>
          </button>
        </CommentActionTip>
      )}
    </>
  );
  if (size === "focus")
    return (
      <footer
        className={cn("profile-comment-actions", commentFocusActionsClass)}
      >
        {replyButton}
        {likeButton}
        {/* The page's own address, as a thread's menu copies it. No
            `data-context-action`: the right-click menu has its own
            "Copiar link do comentário". */}
        <CommentActionTip label={copied ? t.linkCopied : t.copyLink}>
          <button
            type="button"
            className={commentActionClass("comment")}
            data-ui
            onClick={() => void controller.copyLink(comment)}
          >
            {copied ? (
              <Check size={13} aria-hidden />
            ) : (
              <Link2 size={13} aria-hidden />
            )}
            <span className={commentActionWordClass}>
              {copied ? t.linkCopied : t.copyLink}
            </span>
          </button>
        </CommentActionTip>
        {tools}
      </footer>
    );
  return (
    <footer className="profile-comment-actions mt-2.5 flex flex-wrap items-center gap-2">
      {likeButton}
      {replyButton}
      {/* One row at every width: on a phone the words give way to their
          icons (commentActionWordClass), so the author's and staff's
          controls stay after the divider instead of wrapping onto rows of
          their own. */}
      <span className={commentToolsClass}>{tools}</span>
      <CommentMoreMenu
        controller={controller}
        comment={comment}
        menuExtras={menuExtras}
      />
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
