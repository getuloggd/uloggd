"use client";
import { getMediaUrl } from "@/features/media/media-url";

import { api, settle } from "@/shared/api/api-client";
import type { CommentScope } from "@/features/privacy/comment-scope";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";

import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import {
  Check,
  CornerDownRight,
  Link2,
  LoaderCircle,
  MessageCircle,
  Flag,
  MoreHorizontal,
  Pencil,
  Send,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { requestMineralCheck } from "@/features/wallet/mineral-check";
import {
  editSpoilerMark,
  isValidCommentBody,
  normalizeCommentBody,
} from "@/features/comments/comments";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { ReportDialog } from "@/components/shared/report-dialog";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { AnimatePresence } from "motion/react";
import {
  commentErrorMessage,
  reasonOf,
  buildCommentTree,
  CommentActionTip,
  commentActionWordClass,
  CommentArticle,
  CommentInlineForm,
  CommentLike,
  commentSubmitClass,
  commentSave,
  commentToolsClass,
  PendingComment,
  useCommentSave,
} from "./comment-parts";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import { SpoilerFlagField } from "@/components/shared/spoiler-flag-field";

export type ContentComment = {
  id: string;
  public_id: string;
  parent_id: string | null;
  author_id: string;
  body: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  verified: boolean;
  like_count: number;
  liked_by_viewer: boolean;
  /**
   * Marked as a spoiler by its author or by staff (one flag); the text waits
   * behind the spoiler cover.
   */
  contains_spoilers: boolean;
  /**
   * The two marks apart, the author's own and staff's: the edit form's
   * switch starts from the author's (`editSpoilerMark`).
   */
  author_spoilers?: boolean;
  staff_spoilers?: boolean;
  /** Removed by a moderator rather than by its author or the post owner. */
  removed_by_staff: boolean;
};

type Node = ContentComment & { replies: Node[] };

export function ContentComments({
  contentType,
  contentId,
  ownerId,
  viewerId,
  canComment = Boolean(viewerId),
  commentsScope = "EVERYONE",
  media,
  lang,
}: {
  contentType: "list" | "review" | "screenshot" | "diary" | "award";
  contentId: string;
  ownerId: string;
  viewerId: string | null;
  canComment?: boolean;
  commentsScope?: CommentScope;
  /**
   * A `screenshot` is a shot or a clip, for the words over the thread; the
   * clip's page says so, and without it the thread is a shot's.
   */
  media?: ScreenshotKind;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const [rows, setRows] = useState<ContentComment[] | null>(null);
  const [body, setBody] = useState("");
  // The author's own spoiler mark for each form: the new comment, the reply
  // and the edit. An edit sends it only when changed, so saving new words
  // does not also stamp the author's mark on a comment staff marked.
  const [bodySpoilers, setBodySpoilers] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [replySpoilers, setReplySpoilers] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const [editSpoilers, setEditSpoilers] = useState(() => editSpoilerMark({}));
  const [armedDelete, setArmedDelete] = useState<string | null>(null);
  const [copiedComment, setCopiedComment] = useState<string | null>(null);
  const [reporting, setReporting] = useState<ContentComment | null>(null);
  const [likes, setLikes] = useState<
    Record<string, { count: number; liked: boolean; pending: boolean }>
  >({});
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorTarget, setErrorTarget] = useState<string | null>(null);
  const bodySave = useCommentSave();

  // The thread waits for the comments' renderer with its rows, so a comment
  // never shows an empty body while that chunk is still on its way.
  const fetchRows = useCallback(async () => {
    const query = new URLSearchParams({ on: contentType, id: contentId });
    const [{ data }] = await Promise.all([
      api.get<{ data: ContentComment[] }>(`/comments?${query}`),
      loadRichText(),
    ]);
    return data;
  }, [contentType, contentId]);

  const reload = useCallback(async () => {
    try {
      setRows(await fetchRows());
      setLikes({});
    } catch {
      setError(t.couldNotLoad);
      setErrorTarget(null);
    }
  }, [fetchRows, t.couldNotLoad]);

  useEffect(() => {
    let active = true;
    fetchRows()
      .then((data) => {
        if (active) setRows(data);
      })
      .catch(() => {
        if (active) {
          setError(t.couldNotLoad);
          setErrorTarget(null);
        }
      });
    return () => {
      active = false;
    };
  }, [fetchRows, t.couldNotLoad]);

  function clearTargetedError(target: string) {
    if (errorTarget !== target) return;
    setError(null);
    setErrorTarget(null);
  }

  async function submit(
    text: string,
    parentId: string | null,
    spoilers: boolean,
  ) {
    const clean = normalizeCommentBody(text);
    if (!clean || pending) return;
    const pendingKey = parentId ? `reply-${parentId}` : "create";
    if (!isValidCommentBody(clean)) {
      setError(commentErrorMessage("invalid comment", lang));
      setErrorTarget(pendingKey);
      return;
    }
    setPending(pendingKey);
    setError(null);
    setErrorTarget(null);
    const { error: createError } = await settle(
      api.post<{ data: unknown }>("/comments", {
        on: contentType,
        id: contentId,
        body: clean,
        parent_id: parentId,
        contains_spoilers: spoilers,
      }),
    );
    if (createError) {
      setError(commentErrorMessage(reasonOf(createError), lang));
      setErrorTarget(pendingKey);
    } else {
      requestMineralCheck();
      if (parentId) {
        setReplyTo(null);
        setReplyBody("");
        setReplySpoilers(false);
      } else {
        setBody("");
        setBodySpoilers(false);
      }
      await reload();
    }
    setPending(null);
  }

  async function update(id: string, text: string) {
    const clean = normalizeCommentBody(text);
    const pendingKey = `edit-${id}`;
    if (!clean || pending) return;
    if (!isValidCommentBody(clean)) {
      setError(commentErrorMessage("invalid comment", lang));
      setErrorTarget(pendingKey);
      return;
    }
    setPending(pendingKey);
    setError(null);
    setErrorTarget(null);
    const { error: updateError } = await settle(
      api.patch<{ data: unknown }>(`/comments/${id}`, {
        body: clean,
        ...(editSpoilers.to !== editSpoilers.from && {
          contains_spoilers: editSpoilers.to,
        }),
      }),
    );
    if (updateError) {
      setError(commentErrorMessage(reasonOf(updateError), lang));
      setErrorTarget(pendingKey);
    } else {
      setEditing(null);
      setEditBody("");
      await reload();
    }
    setPending(null);
  }

  async function remove(id: string) {
    if (pending) return;
    if (armedDelete !== id) {
      setArmedDelete(id);
      window.setTimeout(
        () => setArmedDelete((current) => (current === id ? null : current)),
        4000,
      );
      return;
    }
    setArmedDelete(null);
    setPending(`delete-${id}`);
    setError(null);
    setErrorTarget(null);
    const { error: deleteError } = await settle(
      api.delete<{ data: unknown }>(`/comments/${id}`),
    );
    if (deleteError) {
      setError(t.couldNotRemove);
      setErrorTarget(null);
    } else {
      await reload();
    }
    setPending(null);
  }

  async function copyCommentLink(id: string, publicId: string) {
    try {
      const url = new URL(window.location.href);
      url.hash = `comment-${publicId}`;
      await navigator.clipboard.writeText(url.toString());
      setCopiedComment(id);
      window.setTimeout(
        () => setCopiedComment((current) => (current === id ? null : current)),
        1800,
      );
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível copiar o link.",
          "Could not copy the link.",
          "No se pudo copiar el enlace.",
        ),
      );
      setErrorTarget(null);
    }
  }

  async function toggleLike(comment: Node) {
    const current = likes[comment.id] ?? {
      count: comment.like_count,
      liked: comment.liked_by_viewer,
      pending: false,
    };
    if (current.pending || !viewerId) return;
    const next = !current.liked;
    // Optimistic, reverted below if the write fails.
    setLikes((state) => ({
      ...state,
      [comment.id]: {
        count: current.count + (next ? 1 : -1),
        liked: next,
        pending: true,
      },
    }));
    // One statement that turns the like over and counts what is left. The
    // insert-or-delete this used to do read the state first and wrote the
    // opposite, which two quick taps could race, and it went around the
    // visibility checks the toggle makes.
    const { data, error: likeError } = await settle(
      api.post<{ data: { liked: boolean; like_count: number } }>("/likes", {
        on: "content_comment",
        id: comment.id,
      }),
    );
    setLikes((state) => ({
      ...state,
      [comment.id]:
        likeError || !data
          ? { ...current, pending: false }
          : { count: data.like_count, liked: data.liked, pending: false },
    }));
  }

  function renderComment(comment: Node, depth = 0): React.ReactNode {
    const name = comment.display_name || `@${comment.username}`;
    const deleted = Boolean(comment.deleted_at);
    const isAuthor = viewerId === comment.author_id;
    const canDelete = !deleted && (isAuthor || viewerId === ownerId);
    const edited =
      !deleted &&
      new Date(comment.updated_at).getTime() -
        new Date(comment.created_at).getTime() >
        1000;
    const like = likes[comment.id] ?? {
      count: comment.like_count,
      liked: comment.liked_by_viewer,
      pending: false,
    };
    const deleteArmed = armedDelete === comment.id;
    const deleteWord =
      pending === `delete-${comment.id}`
        ? t.deleting
        : deleteArmed
          ? tri(
              lang,
              "Excluir mesmo?",
              "Really delete?",
              "¿Eliminar de verdad?",
            )
          : t.delete;

    return (
      <div
        className="profile-comment-thread"
        data-depth={Math.min(depth, 3)}
        key={comment.id}
      >
        <CommentArticle
          id={comment.public_id}
          deleted={deleted}
          removedByStaff={comment.removed_by_staff}
          spoiler={comment.contains_spoilers}
          lang={lang}
          username={comment.username}
          name={name}
          avatarUrl={getMediaUrl(comment.avatar_url)}
          createdAt={comment.created_at}
          edited={edited}
          badge={
            comment.verified && (
              <VerifiedBadge lang={lang} profileId={comment.author_id} />
            )
          }
          body={comment.body}
          editor={
            editing === comment.id ? (
              <CommentInlineForm
                hiddenLabel={tri(
                  lang,
                  "Editar comentário",
                  "Edit comment",
                  "Editar comentario",
                )}
                value={editBody}
                lang={lang}
                pending={Boolean(pending)}
                submitLabel={t.save}
                submitIcon={
                  pending === `edit-${comment.id}` ? (
                    <LoaderCircle className="spin" size={13} aria-hidden />
                  ) : null
                }
                onChange={(value) => {
                  setEditBody(value);
                  clearTargetedError(`edit-${comment.id}`);
                }}
                onCancel={() => {
                  clearTargetedError(`edit-${comment.id}`);
                  setEditing(null);
                }}
                onSubmit={(text) => void update(comment.id, text)}
                error={
                  errorTarget === `edit-${comment.id}`
                    ? (error ?? undefined)
                    : undefined
                }
                spoiler={{
                  checked: editSpoilers.to,
                  staff: editSpoilers.staff,
                  onCheckedChange: (to) =>
                    setEditSpoilers((current) => ({ ...current, to })),
                }}
              />
            ) : null
          }
          actions={
            !deleted && editing !== comment.id ? (
              <footer className="profile-comment-actions">
                <CommentLike
                  lang={lang}
                  count={like.count}
                  liked={like.liked}
                  canLike={Boolean(viewerId)}
                  pending={like.pending}
                  onToggle={() => void toggleLike(comment)}
                />
                {viewerId && depth < 2 && (
                  <CommentActionTip label={t.reply}>
                    <button
                      className="profile-comment-reply-action"
                      data-context-action="reply"
                      type="button"
                      onClick={() => {
                        setError(null);
                        setErrorTarget(null);
                        setReplyBody("");
                        setReplySpoilers(false);
                        setReplyTo(replyTo === comment.id ? null : comment.id);
                      }}
                    >
                      <CornerDownRight size={13} aria-hidden />
                      <span className={commentActionWordClass}>{t.reply}</span>
                    </button>
                  </CommentActionTip>
                )}
                {/* One row at every width: on a phone the words give way to
                    their icons (commentActionWordClass), so the author's
                    and staff's controls stay after the divider instead of
                    wrapping onto rows of their own. */}
                <span className={commentToolsClass}>
                  {isAuthor && (
                    <CommentActionTip label={t.edit}>
                      <button
                        type="button"
                        data-context-action="edit"
                        onClick={() => {
                          setReplyTo(null);
                          setError(null);
                          setErrorTarget(null);
                          setEditBody(comment.body);
                          setEditSpoilers(editSpoilerMark(comment));
                          setEditing(comment.id);
                        }}
                      >
                        <Pencil size={13} aria-hidden />
                        <span className={commentActionWordClass}>{t.edit}</span>
                      </button>
                    </CommentActionTip>
                  )}
                  <StaffRemove
                    kind="CONTENT_COMMENT"
                    id={comment.id}
                    lang={lang}
                    authorId={comment.author_id}
                    // This list is fetched here, so refreshing the route leaves
                    // a removed comment sitting where it was.
                    onRemoved={() => void reload()}
                    compact
                  />
                  {canDelete && (
                    <CommentActionTip label={deleteWord}>
                      <button
                        type="button"
                        disabled={Boolean(pending)}
                        data-armed={deleteArmed || undefined}
                        data-context-action="delete"
                        onClick={() => void remove(comment.id)}
                      >
                        {pending === `delete-${comment.id}` ? (
                          <LoaderCircle
                            className="spin"
                            size={13}
                            aria-hidden
                          />
                        ) : (
                          <Trash2 size={13} aria-hidden />
                        )}
                        {/* Armed, the question is on screen at every width:
                            a red bin alone would not say that a second
                            press deletes. */}
                        <span
                          className={
                            deleteArmed ? undefined : commentActionWordClass
                          }
                        >
                          {deleteWord}
                        </span>
                      </button>
                    </CommentActionTip>
                  )}
                </span>
                <DropdownMenu.Root>
                  <Tooltip
                    label={tri(
                      lang,
                      "Mais ações do comentário",
                      "More comment actions",
                      "Más acciones del comentario",
                    )}
                  >
                    <DropdownMenu.Trigger asChild>
                      <button
                        className="profile-comment-more"
                        data-context-action="more"
                        type="button"
                        aria-label={tri(
                          lang,
                          "Mais ações do comentário",
                          "More comment actions",
                          "Más acciones del comentario",
                        )}
                      >
                        <MoreHorizontal size={15} aria-hidden />
                      </button>
                    </DropdownMenu.Trigger>
                  </Tooltip>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content sideOffset={6} align="end">
                      <DropdownMenu.Item
                        onSelect={() =>
                          void copyCommentLink(comment.id, comment.public_id)
                        }
                      >
                        {copiedComment === comment.id ? (
                          <Check size={14} />
                        ) : (
                          <Link2 size={14} />
                        )}
                        {copiedComment === comment.id
                          ? t.linkCopied
                          : t.copyLink}
                      </DropdownMenu.Item>
                      {viewerId && viewerId !== comment.author_id && (
                        <DropdownMenu.Item
                          onSelect={() => setReporting(comment)}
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
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              </footer>
            ) : null
          }
        />

        {replyTo === comment.id && (
          <CommentInlineForm
            label={tri(
              lang,
              `Respondendo a ${name}`,
              `Replying to ${name}`,
              `Respondiendo a ${name}`,
            )}
            value={replyBody}
            lang={lang}
            pending={Boolean(pending)}
            submitLabel={t.reply}
            submitIcon={
              pending === `reply-${comment.id}` ? (
                <LoaderCircle className="spin" size={13} aria-hidden />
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
              setReplyBody(value);
              clearTargetedError(`reply-${comment.id}`);
            }}
            onCancel={() => {
              clearTargetedError(`reply-${comment.id}`);
              setReplyTo(null);
            }}
            onSubmit={(text) => void submit(text, comment.id, replySpoilers)}
            error={
              errorTarget === `reply-${comment.id}`
                ? (error ?? undefined)
                : undefined
            }
            spoiler={{
              checked: replySpoilers,
              onCheckedChange: setReplySpoilers,
            }}
          />
        )}

        {(comment.replies.length > 0 || pending === `reply-${comment.id}`) && (
          <div className="profile-comment-replies">
            {comment.replies.map((reply) => renderComment(reply, depth + 1))}
            {pending === `reply-${comment.id}` && (
              <PendingComment lang={lang} />
            )}
          </div>
        )}
      </div>
    );
  }

  const tree = rows ? (buildCommentTree(rows) as Node[]) : [];
  const total = rows?.filter((row) => !row.deleted_at).length ?? 0;

  return (
    // The profile wall's frame (profile-comments) with less room above it
    // than the wall takes, at every width. `content-comments` is the hook
    // the awards page narrows that room by (awards.css).
    <section
      className="profile-comments content-comments mt-9"
      aria-labelledby="content-comments-title"
    >
      <header>
        <div>
          {/* Every card's comment button lands here (`COMMENTS_ANCHOR`,
              `CommentAnchor`), clear of the sticky header. */}
          <h2 id="content-comments-title" className="scroll-mt-24">
            <MessageCircle size={16} /> {t.comments}
          </h2>
          <p>
            {contentType === "list"
              ? tri(
                  lang,
                  "Converse sobre esta lista. Respostas ficam na mesma conversa.",
                  "Talk about this list. Replies stay in the same conversation.",
                  "Habla sobre esta lista. Las respuestas quedan en la misma conversación.",
                )
              : contentType === "review"
                ? tri(
                    lang,
                    "Converse sobre esta avaliação. Respostas ficam na mesma conversa.",
                    "Talk about this review. Replies stay in the same conversation.",
                    "Habla sobre esta reseña. Las respuestas quedan en la misma conversación.",
                  )
                : contentType === "screenshot"
                  ? media === "clip"
                    ? tri(
                        lang,
                        "Converse sobre este clip. Respostas ficam na mesma conversa.",
                        "Talk about this clip. Replies stay in the same conversation.",
                        "Habla sobre este clip. Las respuestas quedan en la misma conversación.",
                      )
                    : tri(
                        lang,
                        "Converse sobre este shot. Respostas ficam na mesma conversa.",
                        "Talk about this shot. Replies stay in the same conversation.",
                        "Habla sobre este shot. Las respuestas quedan en la misma conversación.",
                      )
                  : contentType === "award"
                    ? tri(
                        lang,
                        "Converse sobre esta premiação. Respostas ficam na mesma conversa.",
                        "Talk about these awards. Replies stay in the same conversation.",
                        "Habla sobre estos premios. Las respuestas quedan en la misma conversación.",
                      )
                    : tri(
                        lang,
                        "Converse sobre esta sessão. Respostas ficam na mesma conversa.",
                        "Talk about this session. Replies stay in the same conversation.",
                        "Habla sobre esta sesión. Las respuestas quedan en la misma conversación.",
                      )}
          </p>
        </div>
        <span>{total}</span>
      </header>

      {viewerId && canComment ? (
        <form
          className="profile-comment-composer"
          onSubmit={(event) => {
            event.preventDefault();
            const result = commentSave(bodySave, body);
            if (result.ok) void submit(result.text, null, bodySpoilers);
          }}
        >
          <CompactField
            id="content-comment-body"
            dialect="comment"
            lang={lang}
            value={body}
            rows={2}
            saveRef={bodySave}
            onSubmit={(text) => void submit(text, null, bodySpoilers)}
            label={tri(
              lang,
              "Inicie uma conversa",
              "Start a conversation",
              "Inicia una conversación",
            )}
            placeholder={tri(
              lang,
              "Adicione algo à conversa…",
              "Add something to the conversation…",
              "Añade algo a la conversación…",
            )}
            onChange={(value) => {
              setBody(value);
              clearTargetedError("create");
            }}
            error={errorTarget === "create" ? (error ?? undefined) : undefined}
            start={
              <SpoilerFlagField
                lang={lang}
                kind="comment"
                compact
                checked={bodySpoilers}
                onCheckedChange={setBodySpoilers}
                disabled={pending === "create"}
              />
            }
            action={
              <button
                type="submit"
                data-ui
                className={commentSubmitClass}
                disabled={!isValidCommentBody(body) || Boolean(pending)}
              >
                {pending === "create" ? (
                  <LoaderCircle className="spin" size={14} aria-hidden />
                ) : (
                  <Send size={14} />
                )}
                {t.comment}
              </button>
            }
          />
        </form>
      ) : (
        <p className="profile-comments-notice">
          {!viewerId
            ? tri(
                lang,
                "Entre na sua conta para comentar.",
                "Sign in to leave a comment.",
                "Inicia sesión para comentar.",
              )
            : commentsScope === "NOBODY"
              ? tri(
                  lang,
                  "Os comentários estão desativados nesta publicação.",
                  "Comments are disabled on this post.",
                  "Los comentarios están desactivados en esta publicación.",
                )
              : tri(
                  lang,
                  "Somente seguidores podem comentar nesta publicação.",
                  "Only followers can comment on this post.",
                  "Solo los seguidores pueden comentar en esta publicación.",
                )}
        </p>
      )}

      {error && !errorTarget && (
        <p className="profile-comments-error" role="alert">
          {error}
        </p>
      )}

      <div className="profile-comment-list">
        {pending === "create" && <PendingComment lang={lang} />}
        {rows === null && error && !errorTarget ? (
          // The first read failed. The placeholders used to keep pulsing under
          // the error, promising a thread that was not coming; the way forward
          // is to ask again.
          <button
            type="button"
            className="profile-comments-retry"
            onClick={() => {
              setError(null);
              void reload();
            }}
          >
            {tri(lang, "Tentar de novo", "Try again", "Intentar de nuevo")}
          </button>
        ) : rows === null ? (
          <>
            <PendingComment lang={lang} />
            <PendingComment lang={lang} />
          </>
        ) : (
          <AnimatePresence initial={false}>
            {tree.map((comment) => renderComment(comment))}
          </AnimatePresence>
        )}
        {rows !== null && !tree.length && (
          <div className="profile-comments-empty">
            <MessageCircle size={20} />
            <span>
              {tri(
                lang,
                "Ainda não há comentários.",
                "No comments yet.",
                "Todavía no hay comentarios.",
              )}
            </span>
          </div>
        )}
      </div>
      <ReportDialog
        open={Boolean(reporting)}
        onOpenChange={(open) => {
          if (!open) setReporting(null);
        }}
        subject={
          reporting
            ? {
                kind: "CONTENT_COMMENT",
                id: reporting.id,
                username: reporting.username,
              }
            : null
        }
        lang={lang}
      />
    </section>
  );
}
