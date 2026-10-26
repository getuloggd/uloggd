"use client";

import {
  LoaderCircle,
  LogIn,
  MessageCircle,
  MessageCircleOff,
  MessagesSquare,
  Users,
  type LucideIcon,
} from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useRouter } from "next/navigation";
import {
  Fragment,
  useCallback,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Avatar, type AvatarPerson } from "@/components/shared/avatar";
import { EmptyState } from "@/components/shared/empty-state";
import { LoadError } from "@/components/ui/load-error";
import {
  loadRichText,
  useRichTextStatus,
} from "@/components/shared/rich-text/lazy-rich-text";
import { getMediaUrl } from "@/features/media/media-url";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import { commentHref } from "@/features/comments/comment-paths";
import {
  replyState,
  type ReplyState,
} from "@/features/comments/comment-permission";
import { buildThread, replyCounts } from "@/features/comments/comment-tree";
import type {
  CommentConversation,
  CommentRow,
} from "@/features/comments/comment-types";
import { api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  CommentActionsRow,
  commentEdited,
  CommentMoreMenu,
  commentName,
} from "./comment-branch";
import { CommentComposer } from "./comment-composer";
import { CommentGifView } from "./comment-gif";
import {
  CommentArticle,
  commentErrorMessage,
  CommentInlineForm,
  UnavailableComment,
} from "./comment-parts";
import {
  commentChainRailClass,
  commentChainRowClass,
  commentClosedClass,
  commentCountsClass,
  commentEarlierClass,
  commentFocusBarsClass,
  commentIncomingClass,
  commentPageErrorClass,
  commentPanelClass,
  commentRepliesEmptyClass,
  commentRepliesHeaderClass,
  commentRepliesSectionClass,
  commentReplyAvatarClass,
  commentReplyFormClass,
  commentReplyRowClass,
} from "./comment-page-classes";
import { CommentConversationSkeleton } from "./comment-page-skeleton";
import { CommentSortMenu, useReplySort } from "./comment-sort-menu";
import { CommentThread } from "./comment-thread";
import {
  commentCountClass,
  commentHeadingClass,
  commentListClass,
  commentRowActionClass,
} from "./comment-thread-classes";
import { useCommentThread, type CommentController } from "./use-comment-thread";

// The comments' renderer, asked for as soon as the page's code is read in
// the browser, as the wall asks for it: a page opened from a link is drawn
// here, and waits for it.
if (typeof window !== "undefined") loadRichText().catch(() => {});

/** The reply box's field; its label, `<id>-label`, is how Responder reaches it. */
const FIELD_ID = "comment-reply-body";

/** More earlier comments than this fold, leaving the first and the parent. */
const EARLIER_SHOWN = 3;

/** "Mostrar N comentários anteriores". */
function earlierWords(count: number, lang: UiLang) {
  const n = count.toLocaleString(lang);
  return count === 1
    ? tri(
        lang,
        "Mostrar 1 comentário anterior",
        "Show 1 earlier comment",
        "Mostrar 1 comentario anterior",
      )
    : tri(
        lang,
        `Mostrar ${n} comentários anteriores`,
        `Show ${n} earlier comments`,
        `Mostrar ${n} comentarios anteriores`,
      );
}

/**
 * "3 respostas · 12 curtidas", only the counts that are not zero, each
 * number apart from its word so it can be drawn in the text colour.
 */
function countParts(replies: number, likes: number, lang: UiLang) {
  const parts: { n: string; word: string }[] = [];
  if (replies)
    parts.push({
      n: replies.toLocaleString(lang),
      word:
        replies === 1
          ? tri(lang, "resposta", "reply", "respuesta")
          : tri(lang, "respostas", "replies", "respuestas"),
    });
  if (likes)
    parts.push({
      n: likes.toLocaleString(lang),
      word:
        likes === 1
          ? tri(lang, "curtida", "like", "me gusta")
          : tri(lang, "curtidas", "likes", "me gusta"),
    });
  return parts;
}

/** Why there is no reply box under the opened comment. */
function closedWords(state: ReplyState, wall: boolean, lang: UiLang) {
  switch (state) {
    case "signed-out":
      return tri(
        lang,
        "Entre na sua conta para responder.",
        "Sign in to reply.",
        "Inicia sesión para responder.",
      );
    case "nobody":
      return wall
        ? tri(
            lang,
            "Os comentários estão desativados neste perfil.",
            "Comments are disabled on this profile.",
            "Los comentarios están desactivados en este perfil.",
          )
        : tri(
            lang,
            "Os comentários estão desativados nesta publicação.",
            "Comments are disabled on this post.",
            "Los comentarios están desactivados en esta publicación.",
          );
    case "followers":
      return wall
        ? tri(
            lang,
            "Somente seguidores podem comentar neste perfil.",
            "Only followers can comment on this profile.",
            "Solo los seguidores pueden comentar en este perfil.",
          )
        : tri(
            lang,
            "Somente seguidores podem comentar nesta publicação.",
            "Only followers can comment on this post.",
            "Solo los seguidores pueden comentar en esta publicación.",
          );
    default:
      // The thread's own words for a conversation at its last level.
      return commentErrorMessage("reply depth limit", lang);
  }
}

/** The icon on the first line of each reason. */
const CLOSED_ICONS: Record<Exclude<ReplyState, "open">, LucideIcon> = {
  "signed-out": LogIn,
  nobody: MessageCircleOff,
  followers: Users,
  depth: MessagesSquare,
};

/**
 * A comment's words being edited in place, as a thread edits them, with its
 * GIF: kept, replaced or removed (never from a comment with no words), and
 * always in sight, so a save never keeps a GIF the form did not show.
 */
function CommentEditor({
  controller,
  comment,
}: {
  controller: CommentController;
  comment: CommentRow;
}) {
  const { lang, pending } = controller;
  const t = uiText(lang);
  const key = `edit-${comment.id}`;
  return (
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
      pending={Boolean(pending)}
      submitLabel={t.save}
      submitIcon={
        pending === key ? (
          <LoaderCircle className="animate-spin" size={13} aria-hidden />
        ) : null
      }
      onChange={(value) => {
        controller.setEditBody(value);
        controller.clearTargetedError(key);
      }}
      onCancel={controller.cancelEdit}
      onSubmit={(text) => void controller.saveEdit(text)}
      error={
        controller.errorTarget === key
          ? (controller.error ?? undefined)
          : undefined
      }
      spoiler={{
        checked: controller.editSpoilers.to,
        staff: controller.editSpoilers.staff,
        onCheckedChange: (to) =>
          controller.setEditSpoilers((current) => ({ ...current, to })),
      }}
      gif={controller.gifField("edit")}
    />
  );
}

/**
 * One comment of the chain, or the opened one (`focus`), as a thread draws
 * a comment (`CommentBranch`): the same article, edit form and actions row.
 * Only the comment being edited loses its row; a removed one has none. The
 * opened comment has its more menu at the end of its header and its counts
 * and actions between hairlines, as Twitter draws an opened post.
 */
function PageComment({
  controller,
  comment,
  depth,
  canReply,
  size,
  trunk = false,
  counts,
  onReply,
}: {
  controller: CommentController;
  comment: CommentRow;
  /** The comment's database level, 0 for one answered by none. */
  depth: number;
  canReply: boolean;
  size: "thread" | "focus";
  trunk?: boolean;
  /** Over the actions: the opened comment's counts. */
  counts?: ReactNode;
  onReply: () => void;
}) {
  const { lang } = controller;
  const editing = controller.editing === comment.id;
  const deleted = Boolean(comment.deleted_at);
  const focus = size === "focus";
  const row = (
    <CommentActionsRow
      controller={controller}
      comment={comment}
      depth={depth}
      canReply={canReply}
      size={size}
      onReply={onReply}
    />
  );
  return (
    <CommentArticle
      id={comment.public_id}
      deleted={deleted}
      removedByStaff={comment.removed_by_staff}
      spoiler={comment.contains_spoilers}
      lang={lang}
      username={comment.username}
      name={commentName(comment)}
      avatarUrl={getMediaUrl(comment.avatar_url)}
      createdAt={comment.created_at}
      edited={commentEdited(comment)}
      // An earlier comment's time opens it on its own page; the opened
      // comment says its whole date instead.
      openHref={focus ? undefined : commentHref(lang, comment.public_id)}
      trunk={trunk}
      size={size}
      badge={
        comment.verified && (
          <VerifiedBadge lang={lang} profileId={comment.author_id} />
        )
      }
      body={comment.body}
      // Its GIF under the words, behind the spoiler cover with them (a
      // removed comment has none); under the opened comment's 17px words
      // it keeps the gap the date keeps, and a GIF alone sits where the
      // words would.
      media={
        comment.gif ? (
          <CommentGifView
            gif={comment.gif}
            lang={lang}
            className={cn(focus && (comment.body ? "mt-3" : "mt-0"))}
          />
        ) : undefined
      }
      headerEnd={
        focus ? (
          <CommentMoreMenu
            controller={controller}
            comment={comment}
            size="focus"
          />
        ) : undefined
      }
      editor={
        editing ? (
          <CommentEditor controller={controller} comment={comment} />
        ) : null
      }
      actions={
        !deleted && !editing ? (
          focus ? (
            <div className={commentFocusBarsClass}>
              {counts}
              {row}
            </div>
          ) : (
            row
          )
        ) : null
      }
    />
  );
}

/** Who is reading, for the picture beside the reply box. */
export type CommentPageViewer = AvatarPerson;

/**
 * A comment opened on its own page, beside its item's card (drawn by the
 * route): in a panel, the earlier comments in a chain, Twitter's way (not
 * stepped in, one line from avatar to avatar, the middle ones folded past
 * three), the opened comment at reading size with its whole date, its
 * counts and its actions, and the reply box with the reader's picture
 * beside it; under the panel, its replies as a thread whose levels count
 * from it, headed by how many there are and the reader's order for them
 * ("Ordenar respostas", kept on this browser).
 *
 * Its words, its replies and the reply box are the threads' own pieces
 * (`CommentArticle`, `CommentActionsRow`, `CommentComposer`,
 * `CommentThread`) and its state is theirs (`useCommentThread`): after a
 * write it reads the comment again (`GET /api/v1/comments/{id}`), with the
 * comments' renderer, and the write settles once the read shows it.
 *
 * Responder on the opened comment goes to the box under it; on an earlier
 * comment it opens that comment's own page, where its box is (an answer to
 * it would not be drawn here).
 */
export function CommentPage({
  lang,
  viewerId,
  viewer = null,
  initial,
}: {
  lang: UiLang;
  viewerId: string | null;
  /** The reader's name and picture, for the reply box. */
  viewer?: CommentPageViewer | null;
  /** The page's read, on the server. */
  initial: CommentConversation;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [conversation, setConversation] = useState(initial);
  const [loadFailed, setLoadFailed] = useState(false);
  const [earlierOpen, setEarlierOpen] = useState(false);
  const [sort, setSort] = useReplySort(viewerId);
  // Hydrated, the words keep the server's drawing; drawn on the client (the
  // page opened from a link), the conversation waits for the renderer in
  // its placeholder, as the wall does, so no comment shows empty.
  const texts = useRichTextStatus();
  const publicId = initial.data.public_id;
  const { data, target, ancestors, replies } = conversation;
  // The replies' likes and branches as they stood when the page loaded or
  // the reader last chose an order, which the order ranks by: the page
  // reads the conversation again after every write, and ranked by fresh
  // counts a branch the reader had just answered, or a reply they had
  // liked, would jump away from where they were reading. A reply they post
  // leads until the next load (`buildThread`'s `pinned`).
  const [ranking, setRanking] = useState(() => ({
    sort,
    counts: replyCounts(initial.replies, initial.data.id),
  }));
  if (ranking.sort !== sort)
    setRanking({ sort, counts: replyCounts(replies, data.id) });

  const reload = useCallback(async () => {
    try {
      const [next] = await Promise.all([
        api.get<CommentConversation>(
          `/comments/${encodeURIComponent(publicId)}`,
        ),
        loadRichText(),
      ]);
      setConversation(next);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [publicId]);

  // Every comment on the page, which a write waits to see read again.
  const rows = useMemo<CommentRow[]>(
    () => [...ancestors, data, ...replies],
    [ancestors, data, replies],
  );
  const controller = useCommentThread({
    source: { on: target.on, id: target.id, ownerId: target.author.id },
    viewerId,
    lang,
    rows,
    refresh: reload,
  });
  // The conversations the replies start; there is an order to choose from
  // two of them.
  const firstLevel = useMemo(
    () => buildThread(replies, { rootParent: data.id }).length,
    [replies, data.id],
  );

  if (texts !== "ready")
    return texts === "failed" ? (
      <LoadError
        lang={lang}
        what={tri(lang, "a conversa", "the conversation", "la conversación")}
        onRetry={() => void loadRichText().catch(() => {})}
      />
    ) : (
      <div aria-busy="true">
        <CommentConversationSkeleton signedIn={Boolean(viewerId)} />
      </div>
    );

  const wall = target.on === "profile";
  // The chain stops at a comment the reader cannot see (a blocked or
  // suspended author): its place is held at the top, and it counts as a
  // level, so the levels below are the least they can be. A reply past the
  // last is then refused by the database, which says the conversation is
  // full.
  const top = ancestors[0] ?? data;
  const hiddenAbove = top.parent_id !== null;
  const depth = ancestors.length + (hiddenAbove ? 1 : 0);
  const rule = {
    viewerId,
    ownerId: target.author.id,
    authorScope: target.author.comment_scope,
    itemScope: target.comments_scope,
    follows: target.viewer_follows_author,
    kind: controller.kind,
  };
  // The settings alone, for every Responder on the page (each checks its
  // own level), and the opened comment's box, which its level closes too.
  const settingsOpen = replyState(rule) === "open";
  const box = replyState({ ...rule, depth });

  const earlier = ancestors.map((row, index) => ({
    row,
    depth: index + (hiddenAbove ? 1 : 0),
  }));
  const folded =
    earlier.length > EARLIER_SHOWN && !earlierOpen ? earlier.length - 2 : 0;
  const shown = folded ? [earlier[0], earlier[earlier.length - 1]] : earlier;

  // The chain, top down: each part after the first takes the line arriving
  // from the one above.
  const chain: ReactNode[] = [];
  if (hiddenAbove)
    chain.push(
      <div key="hidden" className={commentEarlierClass}>
        <UnavailableComment lang={lang} trunk />
      </div>,
    );
  shown.forEach(({ row, depth: level }, position) => {
    if (folded && position === 1)
      chain.push(
        <div key="folded" className={commentChainRowClass}>
          <span aria-hidden className={commentChainRailClass} />
          <button
            type="button"
            data-ui
            className={commentRowActionClass}
            aria-expanded={false}
            onClick={() => setEarlierOpen(true)}
          >
            {earlierWords(folded, lang)}
          </button>
        </div>,
      );
    chain.push(
      <div key={row.id} className={commentEarlierClass}>
        {(hiddenAbove || position > 0) && (
          <span aria-hidden className={commentIncomingClass} />
        )}
        <PageComment
          controller={controller}
          comment={row}
          depth={level}
          canReply={settingsOpen}
          size="thread"
          trunk
          onReply={() => router.push(commentHref(lang, row.public_id))}
        />
      </div>,
    );
  });

  const like = controller.likeOf(data);
  // Every live reply under it, every level down, as "Continuar conversa"
  // counts them.
  const total = replies.filter((reply) => !reply.deleted_at).length;
  const counts = countParts(total, like.count, lang);
  const failure =
    controller.error && !controller.errorTarget
      ? controller.error
      : loadFailed
        ? t.couldNotLoad
        : null;
  const ClosedIcon = box === "open" ? null : CLOSED_ICONS[box];

  return (
    <>
      <div className={commentPanelClass}>
        {/* Drawn with the page, still; a comment the reader removes goes
            with the thread's exit. */}
        <AnimatePresence initial={false}>
          {chain}
          <div key={data.id} className="relative min-w-0">
            {chain.length > 0 && (
              <span aria-hidden className={commentIncomingClass} />
            )}
            <PageComment
              controller={controller}
              comment={data}
              depth={depth}
              canReply={settingsOpen}
              size="focus"
              counts={
                counts.length > 0 && (
                  <p className={commentCountsClass}>
                    {counts.map(({ n, word }, index) => (
                      <Fragment key={word}>
                        {index > 0 && <span aria-hidden>·</span>}
                        <span>
                          <strong className="font-semibold text-fg tabular-nums">
                            {n}
                          </strong>{" "}
                          {word}
                        </span>
                      </Fragment>
                    ))}
                  </p>
                )
              }
              onReply={() =>
                document.getElementById(`${FIELD_ID}-label`)?.click()
              }
            />
          </div>
        </AnimatePresence>

        {/* A removed comment takes no answer: its tombstone says why. */}
        {!data.deleted_at &&
          (ClosedIcon ? (
            <p className={commentClosedClass}>
              <ClosedIcon size={15} aria-hidden />
              <span>{closedWords(box, wall, lang)}</span>
            </p>
          ) : (
            <div className={commentReplyRowClass}>
              <Avatar
                person={viewer}
                size="lg"
                className={commentReplyAvatarClass}
              />
              <CommentComposer
                controller={controller}
                id={FIELD_ID}
                parentId={data.id}
                // Whom it answers, the handle in the accent as a reply
                // box in a thread says it.
                label={
                  <>
                    {tri(lang, "Responder a", "Reply to", "Responder a")}{" "}
                    <span className="text-brand-bright">@{data.username}</span>
                  </>
                }
                placeholder={tri(
                  lang,
                  "Escreva sua resposta…",
                  "Write your reply…",
                  "Escribe tu respuesta…",
                )}
                submitLabel={t.reply}
                className={commentReplyFormClass}
              />
            </div>
          ))}
      </div>

      {failure && (
        <p className={commentPageErrorClass} role="alert">
          {failure}
        </p>
      )}

      <section
        className={commentRepliesSectionClass}
        aria-labelledby="comment-replies-title"
        data-comment-replies=""
      >
        <header className={commentRepliesHeaderClass}>
          <div className="flex min-w-0 items-center gap-2.5">
            <h2 id="comment-replies-title" className={commentHeadingClass}>
              <MessageCircle size={16} aria-hidden />
              {tri(lang, "Respostas", "Replies", "Respuestas")}
            </h2>
            <span className={commentCountClass}>
              {total.toLocaleString(lang)}
            </span>
          </div>
          {firstLevel > 1 && (
            <CommentSortMenu value={sort} onChange={setSort} lang={lang} />
          )}
        </header>
        <div className={commentListClass}>
          <CommentThread
            // Drawn anew in another order rather than slid there: the
            // server draws Relevantes, so a reader who keeps another order
            // gets theirs once the page is live, and the replies moving
            // then would be the page animating in. The thread's
            // `AnimatePresence initial={false}` draws them still; folds the
            // reader opened close again.
            key={sort}
            controller={controller}
            rows={replies}
            rootParent={data.id}
            baseDepth={depth + 1}
            canReply={settingsOpen}
            sort={{
              by: sort,
              author: data.deleted_at ? null : data.author_id,
              counts: ranking.counts,
            }}
            empty={
              <EmptyState
                variant="inline"
                icon={MessageCircle}
                title={tri(
                  lang,
                  "Ainda não há respostas.",
                  "No replies yet.",
                  "Todavía no hay respuestas.",
                )}
                className={commentRepliesEmptyClass}
              />
            }
          />
        </div>
      </section>
    </>
  );
}
