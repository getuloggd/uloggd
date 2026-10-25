"use client";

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
import { LoadError } from "@/components/ui/load-error";
import {
  Ban,
  LoaderCircle,
  MessageCircle,
  Trash2,
  UserRoundX,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { api, settle } from "@/shared/api/api-client";
import { useMemo, useState } from "react";
import {
  fromWallComment,
  type ProfileComment,
} from "@/features/comments/comment-types";
import {
  loadRichText,
  useRichTextStatus,
} from "@/components/shared/rich-text/lazy-rich-text";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { CommentComposer } from "./comment-composer";
import { PendingComment } from "./comment-parts";
import { CommentThread } from "./comment-thread";
import {
  commentCountClass,
  commentEmptyClass,
  commentErrorClass,
  commentHeaderClass,
  commentHeadingClass,
  commentLeadClass,
  commentListClass,
  commentNoticeClass,
  commentSectionClass,
} from "./comment-thread-classes";
import { useCommentThread } from "./use-comment-thread";

// The comments' renderer, asked for as soon as the wall's code is read in
// the browser: a wall drawn on the client (a profile opened from a link)
// waits for it, and by the time it is drawn the chunk is usually there.
if (typeof window !== "undefined") loadRichText().catch(() => {});

/**
 * The profile wall: its section, heading, composer, the conversations the
 * profile's read sent (the thirty newest, `comments`), and the wall's own
 * two dialogs. The comments are drawn by `CommentThread`, as an item's are;
 * after a write the route is read again and the thread settles once the
 * new rows arrive.
 */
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
  const rows = useMemo(() => comments.map(fromWallComment), [comments]);
  // Hydrated, each comment keeps the server's drawing until the renderer
  // comes. Drawn on the client (a profile opened from a link), the wall
  // waits for the renderer with its loading state, as a content thread waits
  // for it with its rows, so no comment shows an empty body.
  const texts = useRichTextStatus();
  const waiting = rows.length > 0 && texts !== "ready";
  const [removedReplyNotice, setRemovedReplyNotice] = useState(false);
  const [blocking, setBlocking] = useState<ProfileComment | null>(null);
  const [blockPending, setBlockPending] = useState(false);
  const [blockError, setBlockError] = useState<string | null>(null);
  const controller = useCommentThread({
    source: { on: "profile", id: username, ownerId: profileId },
    viewerId,
    lang,
    rows,
    refresh: () => router.refresh(),
    onParentGone: () => setRemovedReplyNotice(true),
  });
  const failure =
    controller.error && !controller.errorTarget ? controller.error : blockError;

  async function blockCommentAuthor() {
    if (!blocking || blockPending) return;
    setBlockPending(true);
    setBlockError(null);
    const { error: blockFailed } = await settle(
      api.put<{ data: unknown }>(`/social/blocks/${blocking.author.username}`),
    );
    if (blockFailed) {
      setBlockError(
        tri(
          lang,
          "Não foi possível bloquear este usuário.",
          "Could not block this user.",
          "No se pudo bloquear a este usuario.",
        ),
      );
    } else {
      setBlocking(null);
      router.refresh();
    }
    setBlockPending(false);
  }

  return (
    // 56px above the wall, 44px on a phone or in a narrow block of the
    // profile's layout (CommentsBlock pulls it back by the column's gap).
    // `profile-comments` stays as the specs' hook.
    <section
      className={cn(
        "profile-comments",
        commentSectionClass,
        "mt-14 max-sm:mt-11 @max-[30rem]/block:mt-11 @max-[30rem]/block:pt-6",
      )}
      aria-labelledby="profile-comments-title"
    >
      <header className={commentHeaderClass}>
        <div className="min-w-0">
          {/* A link to the wall lands here (`PROFILE_COMMENTS_ANCHOR`,
              `CommentAnchor`), clear of the sticky header. */}
          <h2 id="profile-comments-title" className={commentHeadingClass}>
            <MessageCircle size={16} /> {t.comments}
          </h2>
          <p className={commentLeadClass}>
            {tri(
              lang,
              "Converse com respeito. Respostas, edições e denúncias ficam na mesma conversa.",
              "Keep it respectful. Replies, edits, and reports stay in the same conversation.",
              "Conversa con respeto. Respuestas, ediciones y denuncias quedan en la misma conversación.",
            )}
          </p>
        </div>
        <span className={commentCountClass}>
          {comments.filter((comment) => !comment.deleted_at).length}
        </span>
      </header>

      {canComment ? (
        <CommentComposer controller={controller} id="profile-comment-body" />
      ) : (
        <p className={commentNoticeClass}>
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

      {failure && (
        <p className={commentErrorClass} role="alert">
          {failure}
        </p>
      )}

      <div className={commentListClass}>
        {waiting && texts === "failed" ? (
          // The renderer's download failed: the way forward is to ask again,
          // as a content thread whose first read failed does.
          <LoadError
            lang={lang}
            what={tri(
              lang,
              "os comentários",
              "the comments",
              "los comentarios",
            )}
            onRetry={() => void loadRichText().catch(() => {})}
          />
        ) : waiting ? (
          <>
            <PendingComment lang={lang} loading />
            <PendingComment lang={lang} loading />
          </>
        ) : (
          <CommentThread
            controller={controller}
            rows={rows}
            canReply={canComment}
            // The wall's read sends its thirty newest conversations.
            complete={false}
            menuExtras={(comment) =>
              viewerId &&
              viewerId !== comment.author_id && (
                <DropdownMenu.Item
                  tone="danger"
                  onSelect={() =>
                    setBlocking(
                      comments.find((row) => row.id === comment.id) ?? null,
                    )
                  }
                >
                  <UserRoundX size={14} />
                  {tri(
                    lang,
                    "Bloquear usuário",
                    "Block user",
                    "Bloquear usuario",
                  )}
                </DropdownMenu.Item>
              )
            }
            empty={
              <div className={commentEmptyClass}>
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
            }
          />
        )}
      </div>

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
        onOpenChange={(open) => !open && !blockPending && setBlocking(null)}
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
                disabled={blockPending}
                data-ui
              >
                {t.cancel}
              </Dialog.Close>
              <button
                type="button"
                className={dialogActionClass({ tone: "danger" })}
                disabled={blockPending}
                data-ui
                onClick={() => void blockCommentAuthor()}
              >
                {blockPending && (
                  <LoaderCircle
                    className="animate-spin"
                    size={15}
                    aria-hidden
                  />
                )}
                {blockPending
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
