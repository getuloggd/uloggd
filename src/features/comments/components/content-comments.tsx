"use client";

import { MessageCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { LoadError } from "@/components/ui/load-error";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import type { CommentRow } from "@/features/comments/comment-types";
import type { CommentScope } from "@/features/privacy/comment-scope";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { api } from "@/shared/api/api-client";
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

const NO_ROWS: readonly CommentRow[] = [];

/** What the section's heading says the conversation is about. */
function lead(
  contentType: "list" | "review" | "screenshot" | "diary" | "award",
  lang: UiLang,
  media?: ScreenshotKind,
  variant?: "tierlist" | "bingo",
) {
  switch (contentType) {
    case "list":
      return variant === "tierlist"
        ? tri(
            lang,
            "Converse sobre esta tier list. Respostas ficam na mesma conversa.",
            "Talk about this tier list. Replies stay in the same conversation.",
            "Habla sobre esta tier list. Las respuestas quedan en la misma conversación.",
          )
        : variant === "bingo"
          ? tri(
              lang,
              "Converse sobre este bingo. Respostas ficam na mesma conversa.",
              "Talk about this bingo card. Replies stay in the same conversation.",
              "Habla sobre este bingo. Las respuestas quedan en la misma conversación.",
            )
          : tri(
              lang,
              "Converse sobre esta lista. Respostas ficam na mesma conversa.",
              "Talk about this list. Replies stay in the same conversation.",
              "Habla sobre esta lista. Las respuestas quedan en la misma conversación.",
            );
    case "review":
      return tri(
        lang,
        "Converse sobre esta avaliação. Respostas ficam na mesma conversa.",
        "Talk about this review. Replies stay in the same conversation.",
        "Habla sobre esta reseña. Las respuestas quedan en la misma conversación.",
      );
    case "screenshot":
      return media === "clip"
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
          );
    case "award":
      return tri(
        lang,
        "Converse sobre esta premiação. Respostas ficam na mesma conversa.",
        "Talk about these awards. Replies stay in the same conversation.",
        "Habla sobre estos premios. Las respuestas quedan en la misma conversación.",
      );
    case "diary":
      return tri(
        lang,
        "Converse sobre esta sessão. Respostas ficam na mesma conversa.",
        "Talk about this session. Replies stay in the same conversation.",
        "Habla sobre esta sesión. Las respuestas quedan en la misma conversación.",
      );
  }
}

/**
 * The conversation under a review, a list or tier list, a shot or clip, a
 * session and a published edition of awards. The section, its heading, the
 * composer and the thread's rows, read here after the page mounts; the
 * comments are drawn by `CommentThread`, as the wall's are.
 */
export function ContentComments({
  contentType,
  contentId,
  ownerId,
  viewerId,
  canComment = Boolean(viewerId),
  commentsScope = "EVERYONE",
  media,
  variant,
  className,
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
  /** A tier list or a bingo card is a list whose thread says which. */
  variant?: "tierlist" | "bingo";
  /** The page's own room above the section (the awards' 28px). */
  className?: string;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const [rows, setRows] = useState<CommentRow[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  // The thread waits for the comments' renderer with its rows, so a comment
  // never shows an empty body while that chunk is still on its way.
  const fetchRows = useCallback(async () => {
    const query = new URLSearchParams({ on: contentType, id: contentId });
    const [{ data }] = await Promise.all([
      api.get<{ data: CommentRow[] }>(`/comments?${query}`),
      loadRichText(),
    ]);
    // The list answers a post's likes as text (PostgreSQL's bigint, kept so
    // for the API's clients), and a like turned over adds to it: "2" + 1
    // drew 21 and "2" - 1 drew nothing until the like's answer came back.
    return data.map((row) => ({ ...row, like_count: Number(row.like_count) }));
  }, [contentType, contentId]);

  const reload = useCallback(async () => {
    try {
      setRows(await fetchRows());
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [fetchRows]);

  useEffect(() => {
    let active = true;
    fetchRows()
      .then((data) => {
        if (active) setRows(data);
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [fetchRows]);

  const controller = useCommentThread({
    source: { on: contentType, id: contentId, ownerId },
    viewerId,
    lang,
    rows: rows ?? NO_ROWS,
    refresh: reload,
  });
  const total = rows?.filter((row) => !row.deleted_at).length ?? 0;
  const failure =
    controller.error && !controller.errorTarget
      ? controller.error
      : rows !== null && loadFailed
        ? t.couldNotLoad
        : null;

  return (
    // The profile wall's frame with less room above it than the wall takes,
    // at every width. `profile-comments` and `content-comments` stay as the
    // specs' hooks.
    <section
      className={cn(
        "profile-comments content-comments",
        commentSectionClass,
        "mt-9",
        className,
      )}
      aria-labelledby="content-comments-title"
    >
      <header className={commentHeaderClass}>
        <div className="min-w-0">
          {/* Every card's comment button lands here (`COMMENTS_ANCHOR`,
              `CommentAnchor`), clear of the sticky header. */}
          <h2 id="content-comments-title" className={commentHeadingClass}>
            <MessageCircle size={16} /> {t.comments}
          </h2>
          <p className={commentLeadClass}>
            {lead(contentType, lang, media, variant)}
          </p>
        </div>
        <span className={commentCountClass}>{total}</span>
      </header>

      {viewerId && canComment ? (
        <CommentComposer controller={controller} id="content-comment-body" />
      ) : (
        <p className={commentNoticeClass}>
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

      {failure && (
        <p className={commentErrorClass} role="alert">
          {failure}
        </p>
      )}

      <div className={commentListClass}>
        {rows === null && loadFailed ? (
          // The first read failed. The placeholders used to keep pulsing
          // under the error, promising a thread that was not coming; the
          // way forward is to ask again.
          <LoadError
            lang={lang}
            what={tri(
              lang,
              "os comentários",
              "the comments",
              "los comentarios",
            )}
            onRetry={() => void reload()}
          />
        ) : rows === null ? (
          <>
            <PendingComment lang={lang} loading />
            <PendingComment lang={lang} loading />
          </>
        ) : (
          <CommentThread
            controller={controller}
            rows={rows}
            canReply={Boolean(viewerId) && canComment}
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
    </section>
  );
}
