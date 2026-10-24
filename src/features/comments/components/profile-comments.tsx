"use client";
import { getMediaUrl } from "@/features/media/media-url";

import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { Tooltip } from "@/components/ui/tooltip";
import {
  Ban,
  Check,
  CornerDownRight,
  Flag,
  Link2,
  LoaderCircle,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Send,
  Trash2,
  UserRoundX,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { api, settle } from "@/shared/api/api-client";
import { useEffect, useMemo, useState } from "react";
import { requestMineralCheck } from "@/features/wallet/mineral-check";
import {
  editSpoilerMark,
  isValidCommentBody,
  normalizeCommentBody,
} from "@/features/comments/comments";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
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
import {
  loadRichText,
  useRichTextStatus,
} from "@/components/shared/rich-text/lazy-rich-text";
import { SpoilerFlagField } from "@/components/shared/spoiler-flag-field";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { ReportDialog } from "@/components/shared/report-dialog";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { AnimatePresence } from "motion/react";

// The comments' renderer, asked for as soon as the wall's code is read in
// the browser: a wall drawn on the client (a profile opened from a link)
// waits for it, and by the time it is drawn the chunk is usually there.
if (typeof window !== "undefined") loadRichText().catch(() => {});

export type ProfileComment = {
  id: string;
  public_id: string;
  author_id: string;
  parent_id: string | null;
  body: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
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
  /** Removed by a moderator rather than by its author or the wall owner. */
  removed_by_staff: boolean;
  author: {
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    verified: boolean;
  };
};

type CommentNode = ProfileComment & { replies: CommentNode[] };

export function ProfileComments({
  profileId,
  username,
  viewerId,
  comments,
  canComment,
  commentsClosed,
  lang,
}: {
  profileId: string;
  username: string;
  viewerId: string | null;
  comments: ProfileComment[];
  canComment: boolean;
  commentsClosed: boolean;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const tree = useMemo(
    () => buildCommentTree(comments) as CommentNode[],
    [comments],
  );
  // Hydrated, each comment keeps the server's drawing until the renderer
  // comes. Drawn on the client (a profile opened from a link), the wall
  // waits for the renderer with its loading state, as a content thread waits
  // for it with its rows, so no comment shows an empty body.
  const texts = useRichTextStatus();
  const waiting = tree.length > 0 && texts !== "ready";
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
  const [pending, setPending] = useState<string | null>(null);
  const [awaitingCommentId, setAwaitingCommentId] = useState<string | null>(
    null,
  );
  // The mirror of `awaitingCommentId`: a deletion is done when the comment
  // stops arriving in props, not when the RPC returns. Clearing the spinner on
  // the RPC left the comment on screen for a beat, apparently untouched.
  const [awaitingRemovalId, setAwaitingRemovalId] = useState<string | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [errorTarget, setErrorTarget] = useState<string | null>(null);
  const bodySave = useCommentSave();
  const [reporting, setReporting] = useState<ProfileComment | null>(null);
  const [removedReplyNotice, setRemovedReplyNotice] = useState(false);
  const [copiedComment, setCopiedComment] = useState<string | null>(null);
  const [blocking, setBlocking] = useState<ProfileComment | null>(null);
  const [likes, setLikes] = useState(() =>
    Object.fromEntries(
      comments.map((comment) => [
        comment.id,
        {
          count: comment.like_count,
          liked: comment.liked_by_viewer,
          pending: false,
        },
      ]),
    ),
  );

  useEffect(() => {
    if (
      awaitingCommentId &&
      comments.some((comment) => comment.id === awaitingCommentId)
    ) {
      const frame = window.requestAnimationFrame(() => {
        setAwaitingCommentId(null);
        setPending(null);
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [awaitingCommentId, comments]);

  useEffect(() => {
    if (!awaitingRemovalId) return;
    // A deletion here is a tombstone, not a disappearance. `delete_profile_
    // comment` blanks the body and stamps `deleted_at` so replies keep their
    // parent, and the row comes back in the list marked deleted. Waiting for
    // it to stop arriving was waiting for something that never happens: the
    // spinner stayed up and `pending` stayed set, which disabled every form on
    // the page until a reload.
    const settled = comments.find(
      (comment) => comment.id === awaitingRemovalId,
    );
    if (settled && !settled.deleted_at) return;
    // Same frame trick as the arrival effect above, for the same lint rule:
    // the state change waits a frame instead of running inside the effect.
    const frame = window.requestAnimationFrame(() => {
      setAwaitingRemovalId(null);
      setPending(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [awaitingRemovalId, comments]);

  useEffect(() => {
    if (!awaitingRemovalId) return;
    // The same backstop the arrival path has. Whatever else goes wrong, a
    // refresh that never lands must not leave the page unable to comment.
    const fallback = window.setTimeout(() => {
      setAwaitingRemovalId(null);
      setPending(null);
    }, 6000);
    return () => window.clearTimeout(fallback);
  }, [awaitingRemovalId]);

  useEffect(() => {
    if (!awaitingCommentId) return;
    const fallback = window.setTimeout(() => {
      setAwaitingCommentId(null);
      setPending(null);
    }, 6000);
    return () => window.clearTimeout(fallback);
  }, [awaitingCommentId]);

  async function createComment(
    content: string,
    parentId: string | null,
    spoilers: boolean,
  ) {
    const clean = normalizeCommentBody(content);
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
    // The comments' renderer comes with the answer: on a thread that had
    // none, the first one would otherwise arrive with an empty body.
    const [{ data: created, error: createError }] = await Promise.all([
      settle(
        api.post<{ data: Record<string, unknown> }>("/comments", {
          on: "profile",
          id: username,
          body: clean,
          parent_id: parentId,
          contains_spoilers: spoilers,
        }),
      ),
      loadRichText().catch(() => null),
    ]);
    if (createError) {
      if (
        parentId &&
        (reasonOf(createError).includes("parent comment removed") ||
          reasonOf(createError).includes("parent comment not found"))
      ) {
        setReplyTo(null);
        setReplyBody("");
        setRemovedReplyNotice(true);
        router.refresh();
      } else {
        setError(commentErrorMessage(reasonOf(createError), lang));
        setErrorTarget(pendingKey);
      }
      setPending(null);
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
      if (created?.id) setAwaitingCommentId(String(created.id));
      router.refresh();
      if (!created?.id) setPending(null);
    }
  }

  async function updateComment(commentId: string, text: string) {
    const clean = normalizeCommentBody(text);
    const pendingKey = `edit-${commentId}`;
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
      api.patch<{ data: unknown }>(`/comments/${commentId}`, {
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
      router.refresh();
    }
    setPending(null);
  }

  async function remove(comment: ProfileComment) {
    if (pending) return;
    if (armedDelete !== comment.id) {
      setArmedDelete(comment.id);
      window.setTimeout(
        () =>
          setArmedDelete((current) =>
            current === comment.id ? null : current,
          ),
        4000,
      );
      return;
    }
    setArmedDelete(null);
    setPending(`delete-${comment.id}`);
    setError(null);
    setErrorTarget(null);
    const { error: deleteError } = await settle(
      api.delete<{ data: unknown }>(`/comments/${comment.id}`),
    );
    if (deleteError) {
      setError(
        tri(
          lang,
          "Não foi possível excluir.",
          "Could not delete.",
          "No se pudo eliminar.",
        ),
      );
      setErrorTarget(null);
      setPending(null);
    } else {
      // The spinner stays up until the refreshed list arrives without this
      // comment; the effect above clears it.
      setAwaitingRemovalId(comment.id);
      router.refresh();
    }
  }

  async function copyCommentLink(commentId: string, publicId: string) {
    try {
      const url = new URL(window.location.href);
      url.hash = `comment-${publicId}`;
      await navigator.clipboard.writeText(url.toString());
      setCopiedComment(commentId);
      window.setTimeout(
        () =>
          setCopiedComment((current) =>
            current === commentId ? null : current,
          ),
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

  async function blockCommentAuthor() {
    if (!blocking || pending) return;
    setPending(`block-${blocking.author_id}`);
    setError(null);
    setErrorTarget(null);
    const { error: blockError } = await settle(
      api.put<{ data: unknown }>(`/social/blocks/${blocking.author.username}`),
    );
    if (blockError) {
      setError(
        tri(
          lang,
          "Não foi possível bloquear este usuário.",
          "Could not block this user.",
          "No se pudo bloquear a este usuario.",
        ),
      );
      setErrorTarget(null);
    } else {
      setBlocking(null);
      router.refresh();
    }
    setPending(null);
  }

  function startReply(comment: ProfileComment) {
    setError(null);
    setErrorTarget(null);
    setEditing(null);
    setReplyBody("");
    setReplySpoilers(false);
    setReplyTo(comment.id);
  }

  function startEdit(comment: ProfileComment) {
    setError(null);
    setErrorTarget(null);
    setReplyTo(null);
    setEditBody(comment.body);
    setEditSpoilers(editSpoilerMark(comment));
    setEditing(comment.id);
  }

  function clearTargetedError(target: string) {
    if (errorTarget !== target) return;
    setError(null);
    setErrorTarget(null);
  }

  async function toggleLike(comment: ProfileComment) {
    if (!viewerId || viewerId === comment.author_id) return;
    const current = likes[comment.id] ?? {
      count: comment.like_count,
      liked: comment.liked_by_viewer,
      pending: false,
    };
    if (current.pending) return;
    const optimistic = {
      liked: !current.liked,
      count: Math.max(0, current.count + (current.liked ? -1 : 1)),
      pending: true,
    };
    setLikes((value) => ({ ...value, [comment.id]: optimistic }));
    const { data: result, error: likeError } = await settle(
      api.post<{ data: { liked: boolean; like_count: number } }>("/likes", {
        on: "profile_comment",
        id: comment.id,
      }),
    );
    if (likeError) {
      setLikes((value) => ({
        ...value,
        [comment.id]: { ...current, pending: false },
      }));
      setError(commentErrorMessage(reasonOf(likeError), lang));
      setErrorTarget(null);
      return;
    }
    setLikes((value) => ({
      ...value,
      [comment.id]: {
        liked: Boolean(result?.liked),
        count: Number(result?.like_count ?? optimistic.count),
        pending: false,
      },
    }));
  }

  function renderComment(comment: CommentNode, depth = 0): React.ReactNode {
    const name = comment.author.display_name || `@${comment.author.username}`;
    const canDelete = viewerId === comment.author_id || viewerId === profileId;
    const isAuthor = viewerId === comment.author_id;
    const deleted = Boolean(comment.deleted_at);
    const edited =
      !deleted &&
      new Date(comment.updated_at).getTime() -
        new Date(comment.created_at).getTime() >
        1000;
    const commentLike = likes[comment.id] ?? {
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
        data-has-replies={comment.replies.length > 0 || undefined}
        key={comment.id}
      >
        <CommentArticle
          id={comment.public_id}
          trunk={comment.replies.length > 0}
          deleted={deleted}
          removedByStaff={comment.removed_by_staff}
          spoiler={comment.contains_spoilers}
          lang={lang}
          username={comment.author.username}
          name={name}
          avatarUrl={getMediaUrl(comment.author.avatar_url)}
          createdAt={comment.created_at}
          edited={edited}
          badge={
            comment.author.verified && (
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
                onSubmit={(text) => void updateComment(comment.id, text)}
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
            !editing ? (
              <footer className="profile-comment-actions">
                {!deleted && (
                  <CommentLike
                    lang={lang}
                    count={commentLike.count}
                    liked={commentLike.liked}
                    canLike={Boolean(viewerId)}
                    pending={commentLike.pending}
                    onToggle={() => void toggleLike(comment)}
                  />
                )}
                {canComment && !deleted && (
                  <CommentActionTip label={t.reply}>
                    <button
                      className="profile-comment-reply-action"
                      data-context-action="reply"
                      type="button"
                      onClick={() => startReply(comment)}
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
                  {isAuthor && !deleted && (
                    <CommentActionTip label={t.edit}>
                      <button
                        type="button"
                        data-context-action="edit"
                        onClick={() => startEdit(comment)}
                      >
                        <Pencil size={13} aria-hidden />
                        <span className={commentActionWordClass}>{t.edit}</span>
                      </button>
                    </CommentActionTip>
                  )}
                  {!deleted && (
                    <StaffRemove
                      kind="PROFILE_COMMENT"
                      id={comment.id}
                      lang={lang}
                      authorId={comment.author_id}
                      compact
                    />
                  )}
                  {canDelete && !deleted && (
                    <CommentActionTip label={deleteWord}>
                      <button
                        type="button"
                        disabled={Boolean(pending)}
                        data-armed={deleteArmed || undefined}
                        data-context-action="delete"
                        onClick={() => void remove(comment)}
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
                {!deleted && (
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
                          <>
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
                            <DropdownMenu.Item
                              tone="danger"
                              onSelect={() => setBlocking(comment)}
                            >
                              <UserRoundX size={14} />
                              {tri(
                                lang,
                                "Bloquear usuário",
                                "Block user",
                                "Bloquear usuario",
                              )}
                            </DropdownMenu.Item>
                          </>
                        )}
                      </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Root>
                )}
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
            onSubmit={(text) =>
              void createComment(text, comment.id, replySpoilers)
            }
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
        {comment.replies.length > 0 && (
          <div className="profile-comment-replies">
            {comment.replies.map((reply) => renderComment(reply, depth + 1))}
            {pending === `reply-${comment.id}` && (
              <PendingComment lang={lang} />
            )}
          </div>
        )}
        {comment.replies.length === 0 && pending === `reply-${comment.id}` && (
          <div className="profile-comment-replies">
            <PendingComment lang={lang} />
          </div>
        )}
      </div>
    );
  }

  return (
    // 56px above the wall, 44px on a phone or in a narrow block of the
    // profile's layout (CommentsBlock pulls it back by the column's gap).
    <section
      className="profile-comments mt-14 max-sm:mt-11 @max-[30rem]/block:mt-11"
      aria-labelledby="profile-comments-title"
    >
      <header>
        <div>
          {/* A link to the wall lands here (`PROFILE_COMMENTS_ANCHOR`,
              `CommentAnchor`), clear of the sticky header. */}
          <h2 id="profile-comments-title" className="scroll-mt-24">
            <MessageCircle size={16} /> {t.comments}
          </h2>
          <p>
            {tri(
              lang,
              "Converse com respeito. Respostas, edições e denúncias ficam na mesma conversa.",
              "Keep it respectful. Replies, edits, and reports stay in the same conversation.",
              "Conversa con respeto. Respuestas, ediciones y denuncias quedan en la misma conversación.",
            )}
          </p>
        </div>
        <span>{comments.filter((comment) => !comment.deleted_at).length}</span>
      </header>

      {canComment && (
        <form
          className="profile-comment-composer"
          onSubmit={(event) => {
            event.preventDefault();
            const result = commentSave(bodySave, body);
            if (result.ok) void createComment(result.text, null, bodySpoilers);
          }}
        >
          <CompactField
            id="profile-comment-body"
            dialect="comment"
            lang={lang}
            value={body}
            rows={2}
            saveRef={bodySave}
            onSubmit={(text) => void createComment(text, null, bodySpoilers)}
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
      )}

      {!canComment && (
        <p className="profile-comments-notice">
          {commentsClosed
            ? tri(
                lang,
                "Os comentários estão desativados neste perfil.",
                "Comments are disabled on this profile.",
                "Los comentarios están desactivados en este perfil.",
              )
            : viewerId
              ? tri(
                  lang,
                  "Somente seguidores podem comentar neste perfil.",
                  "Only followers can comment on this profile.",
                  "Solo los seguidores pueden comentar en este perfil.",
                )
              : tri(
                  lang,
                  "Entre na sua conta para comentar.",
                  "Sign in to leave a comment.",
                  "Inicia sesión para comentar.",
                )}
        </p>
      )}

      {error && !errorTarget ? (
        <p className="profile-comments-error" role="alert">
          {error}
        </p>
      ) : (
        waiting &&
        texts === "failed" && (
          <p className="profile-comments-error" role="alert">
            {t.couldNotLoad}
          </p>
        )
      )}

      <div className="profile-comment-list">
        {pending === "create" && <PendingComment lang={lang} />}
        {waiting && texts === "failed" ? (
          // The renderer's download failed: the way forward is to ask again,
          // as a content thread whose first read failed does.
          <button
            type="button"
            className="profile-comments-retry"
            onClick={() => void loadRichText().catch(() => {})}
          >
            {tri(lang, "Tentar de novo", "Try again", "Intentar de nuevo")}
          </button>
        ) : waiting ? (
          <>
            <PendingComment lang={lang} />
            <PendingComment lang={lang} />
          </>
        ) : (
          // Exit animations need the tree wrapped, since React removes a
          // deleted comment before any transition on it could run.
          <AnimatePresence initial={false}>
            {tree.map((comment) => renderComment(comment))}
          </AnimatePresence>
        )}
        {!tree.length && (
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
          reporting?.author.username
            ? {
                kind: "PROFILE_COMMENT",
                id: reporting.id,
                username: reporting.author.username,
              }
            : null
        }
        lang={lang}
      />

      <Dialog.Root
        open={removedReplyNotice}
        onOpenChange={setRemovedReplyNotice}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content className={dialogPopupClass({ size: "sm" })}>
            <header className={dialogHeaderClass}>
              <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
                <Trash2 size={20} />
              </span>
              <Dialog.Close
                className={dialogCloseClass}
                aria-label={t.close}
                data-ui
              >
                <X size={18} aria-hidden />
              </Dialog.Close>
            </header>
            <div className="min-w-0">
              <span className={eyebrowClass}>
                {tri(
                  lang,
                  "Conversa atualizada",
                  "Thread updated",
                  "Conversación actualizada",
                )}
              </span>
              <Dialog.Title className={cn(dialogTitleClass, "mt-1")}>
                {tri(
                  lang,
                  "Não é mais possível responder",
                  "This comment can no longer receive replies",
                  "Este comentario ya no admite respuestas",
                )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  "O comentário foi removido enquanto você escrevia. Conteúdos removidos não podem receber novas respostas.",
                  "The comment was removed while you were writing. Removed content cannot receive new replies.",
                  "El comentario se eliminó mientras escribías. El contenido eliminado no admite nuevas respuestas.",
                )}
              </Dialog.Description>
            </div>
            <footer className={dialogFooterClass}>
              <Dialog.Close
                className={dialogActionClass({ tone: "primary" })}
                data-ui
              >
                {t.gotIt}
              </Dialog.Close>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={Boolean(blocking)}
        onOpenChange={(open) => !open && !pending && setBlocking(null)}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          {/* The question the profile's own "Bloquear" asks
              (profile-actions.tsx), here from a comment's menu. */}
          <Dialog.Content
            className={dialogPopupClass({ size: "sm", tone: "danger" })}
          >
            <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
              <Ban size={20} />
            </span>
            <div className="min-w-0">
              <Dialog.Title className={cn(dialogTitleClass, "wrap-anywhere")}>
                {tri(
                  lang,
                  `Bloquear @${blocking?.author.username ?? ""}?`,
                  `Block @${blocking?.author.username ?? ""}?`,
                  `¿Bloquear a @${blocking?.author.username ?? ""}?`,
                )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  "Vocês deixarão de se seguir e não poderão ver o conteúdo nem interagir um com o outro.",
                  "You will unfollow each other and will no longer see or interact with each other's content.",
                  "Dejaréis de seguiros y no podréis ver el contenido ni interactuar entre vosotros.",
                )}
              </Dialog.Description>
            </div>
            <footer className={dialogFooterClass}>
              <Dialog.Close
                className={dialogActionClass()}
                disabled={Boolean(pending)}
                data-ui
              >
                {t.cancel}
              </Dialog.Close>
              <button
                type="button"
                className={dialogActionClass({ tone: "danger" })}
                disabled={Boolean(pending)}
                data-ui
                onClick={() => void blockCommentAuthor()}
              >
                {pending?.startsWith("block-") && (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                )}
                {pending?.startsWith("block-")
                  ? tri(lang, "Bloqueando…", "Blocking…", "Bloqueando…")
                  : t.block}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
