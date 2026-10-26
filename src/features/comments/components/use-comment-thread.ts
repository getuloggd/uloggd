"use client";

import { useEffect, useState } from "react";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import { api, ApiError, settle } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { requestMineralCheck } from "@/features/wallet/mineral-check";
import { commentHref } from "@/features/comments/comment-paths";
import type {
  CommentGif,
  CommentRow,
  CommentSource,
} from "@/features/comments/comment-types";
import {
  editSpoilerMark,
  normalizeCommentBody,
} from "@/features/comments/comments";
import {
  commentErrorMessage,
  commentSendable,
  reasonOf,
} from "./comment-parts";
import type { CommentGifField, PickedGif } from "./gif-button";

/** How long a write waits for the thread read again to show it. */
const SETTLE_AT_MOST = 6000;

/** Two GIFs alike in every field: an edit that picked the same one again keeps it. */
function sameGif(a: CommentGif | null, b: CommentGif | null) {
  if (!a || !b) return a === b;
  return (
    a.slug === b.slug &&
    a.title === b.title &&
    a.width === b.width &&
    a.height === b.height &&
    a.mp4 === b.mp4 &&
    a.webp === b.webp &&
    a.poster === b.poster
  );
}

/**
 * What `POST /api/v1/comments` is sent: the words, cleaned as the database
 * cleans them (none beside a GIF), and the one GIF when there is one.
 */
export function commentPostBody({
  source,
  text,
  parentId,
  spoilers,
  gif,
}: {
  source: CommentSource;
  text: string;
  parentId: string | null;
  spoilers: boolean;
  gif: CommentGif | null;
}) {
  return {
    on: source.on,
    id: source.id,
    body: normalizeCommentBody(text),
    parent_id: parentId,
    contains_spoilers: spoilers,
    ...(gif && { gif }),
  };
}

/**
 * What `PATCH /api/v1/comments/{id}` is sent. The spoiler mark only when
 * it changed (an edit must not stamp the author's mark on a comment staff
 * marked); the GIF as the route reads it: left out keeps the one there,
 * null takes it away, a GIF replaces it.
 */
export function commentPatchBody({
  text,
  editSpoilers,
  gif,
}: {
  text: string;
  /** The author's own mark as the form found it and as it leaves it. */
  editSpoilers: { from: boolean; to: boolean };
  gif: { from: CommentGif | null; to: CommentGif | null };
}) {
  return {
    body: normalizeCommentBody(text),
    ...(editSpoilers.to !== editSpoilers.from && {
      contains_spoilers: editSpoilers.to,
    }),
    ...(!sameGif(gif.from, gif.to) && { gif: gif.to }),
  };
}

/**
 * KLIPY's share event for a GIF just published with a comment, from the
 * browser, as KLIPY asks; its client loads only now. Fire and forget.
 */
function shareGif(picked: PickedGif, lang: UiLang) {
  void import("@/integrations/klipy/klipy-client")
    .then(({ klipyShare }) =>
      klipyShare(picked.gif.slug, { q: picked.q, lang }),
    )
    .catch(() => {});
}

type Like = { count: number; liked: boolean; pending: boolean };

/**
 * A like the reader turned over, kept until a read of the thread shows
 * something else than what it was turned over from.
 */
type HeldLike = Like & { from: { count: number; liked: boolean } };

/**
 * One conversation's state and writes, for every surface that draws it: an
 * item's thread, the profile wall and the comment page. Each passes the rows
 * it holds and how it reads them again (the item's fetch, the route's
 * refresh for a wall), and a write is done when a read shows it, not when
 * the request returns: the new comment there, the edit's new time, the
 * removed comment a tombstone or gone. Every wait has a backstop, so a read
 * that never comes cannot leave the forms disabled.
 */
export function useCommentThread({
  source,
  viewerId,
  lang,
  rows,
  refresh,
  onParentGone,
}: {
  source: CommentSource;
  viewerId: string | null;
  lang: UiLang;
  /** The conversation as last read. */
  rows: readonly CommentRow[];
  /** Reads the conversation again. */
  refresh: () => void | Promise<void>;
  /**
   * A reply whose comment was removed while it was written. Without it the
   * reply's form says so under the field.
   */
  onParentGone?: () => void;
}) {
  const kind: "content" | "profile" =
    source.on === "profile" ? "profile" : "content";
  // The author's own spoiler mark for each form: the new comment, the reply
  // and the edit. An edit sends it only when changed, so saving new words
  // does not also stamp the author's mark on a comment staff marked.
  const [draft, setDraft] = useState("");
  const [draftSpoilers, setDraftSpoilers] = useState(false);
  // Each form's one GIF, with the search that found it for KLIPY's share
  // event; an edit's starts as the comment's own (`from`).
  const [draftGif, setDraftGif] = useState<PickedGif | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [replySpoilers, setReplySpoilers] = useState(false);
  const [replyGif, setReplyGif] = useState<PickedGif | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const [editSpoilers, setEditSpoilers] = useState(() => editSpoilerMark({}));
  const [editGif, setEditGif] = useState<{
    from: CommentGif | null;
    to: PickedGif | null;
  }>({ from: null, to: null });
  const [copied, setCopied] = useState<string | null>(null);
  // The comment each of the thread's three questions is about: deleting it
  // (the site's confirmation, as a session or a run asks), reporting it and,
  // for staff, taking it down. The more menu and the right-click menu open
  // them; `CommentThread` draws them once for every comment.
  const [deleting, setDeleting] = useState<CommentRow | null>(null);
  const [reporting, setReporting] = useState<CommentRow | null>(null);
  const [moderating, setModerating] = useState<CommentRow | null>(null);
  const [likes, setLikes] = useState<Record<string, HeldLike>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorTarget, setErrorTarget] = useState<string | null>(null);
  // What the reader posted here, drawn wherever it lands in the thread.
  const [posted, setPosted] = useState<readonly string[]>([]);
  const [awaitingCommentId, setAwaitingCommentId] = useState<string | null>(
    null,
  );
  // The mirror of `awaitingCommentId`: a deletion is done when the comment
  // comes back a tombstone or stops arriving, not when the request returns.
  // Clearing the spinner on the request left the comment on screen for a
  // beat, apparently untouched.
  const [awaitingRemovalId, setAwaitingRemovalId] = useState<string | null>(
    null,
  );
  // An edit is done when the comment comes back with a new time.
  const [awaitingEdit, setAwaitingEdit] = useState<{
    id: string;
    since: string | null;
  } | null>(null);

  useEffect(() => {
    if (
      awaitingCommentId &&
      rows.some((comment) => comment.id === awaitingCommentId)
    ) {
      // The state changes wait a frame instead of running inside the effect.
      const frame = window.requestAnimationFrame(() => {
        setAwaitingCommentId(null);
        setPending(null);
      });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [awaitingCommentId, rows]);

  useEffect(() => {
    if (!awaitingCommentId) return;
    const fallback = window.setTimeout(() => {
      setAwaitingCommentId(null);
      setPending(null);
    }, SETTLE_AT_MOST);
    return () => window.clearTimeout(fallback);
  }, [awaitingCommentId]);

  useEffect(() => {
    if (!awaitingRemovalId) return;
    // A deletion is a tombstone, not a disappearance. The delete functions
    // blank the body and stamp `deleted_at` so replies keep their parent,
    // and the row comes back in the list marked deleted. Waiting for it to
    // stop arriving was waiting for something that never happens: the
    // spinner stayed up and `pending` stayed set, which disabled every form
    // on the page until a reload. A comment with no reply left does stop
    // arriving, which settles it too.
    const settled = rows.find((comment) => comment.id === awaitingRemovalId);
    if (settled && !settled.deleted_at) return;
    const frame = window.requestAnimationFrame(() => {
      setAwaitingRemovalId(null);
      setDeleting(null);
      setPending(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [awaitingRemovalId, rows]);

  useEffect(() => {
    if (!awaitingRemovalId) return;
    // The same backstop the arrival has. Whatever else goes wrong, a read
    // that never lands must not leave the page unable to comment.
    const fallback = window.setTimeout(() => {
      setAwaitingRemovalId(null);
      setDeleting(null);
      setPending(null);
    }, SETTLE_AT_MOST);
    return () => window.clearTimeout(fallback);
  }, [awaitingRemovalId]);

  useEffect(() => {
    if (!awaitingEdit) return;
    const now = rows.find((comment) => comment.id === awaitingEdit.id);
    if (now && now.updated_at === awaitingEdit.since) return;
    const frame = window.requestAnimationFrame(() => {
      setAwaitingEdit(null);
      setEditing(null);
      setEditBody("");
      setPending(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [awaitingEdit, rows]);

  useEffect(() => {
    if (!awaitingEdit) return;
    const fallback = window.setTimeout(() => {
      setAwaitingEdit(null);
      setEditing(null);
      setEditBody("");
      setPending(null);
    }, SETTLE_AT_MOST);
    return () => window.clearTimeout(fallback);
  }, [awaitingEdit]);

  function clearTargetedError(target: string) {
    if (errorTarget !== target) return;
    setError(null);
    setErrorTarget(null);
  }

  /**
   * `create` for the composer's comment, `reply-<id>` for a reply box's:
   * words, a GIF alone, or both.
   */
  async function send(
    text: string,
    parentId: string | null,
    spoilers: boolean,
    pendingKey: string,
    picked: PickedGif | null,
  ) {
    const clean = normalizeCommentBody(text);
    if ((!clean && !picked) || pending) return;
    if (!commentSendable(clean, picked?.gif ?? null)) {
      setError(commentErrorMessage("invalid comment", lang));
      setErrorTarget(pendingKey);
      return;
    }
    setPending(pendingKey);
    setError(null);
    setErrorTarget(null);
    const body = commentPostBody({
      source,
      text: clean,
      parentId,
      spoilers,
      gif: picked?.gif ?? null,
    });
    // The comments' renderer comes with the answer: on a thread that had
    // none, the first one would otherwise arrive with an empty body.
    const [{ data: created, error: createError }] = await Promise.all([
      settle(api.post<{ data: Record<string, unknown> }>("/comments", body)),
      loadRichText().catch(() => null),
    ]);
    if (createError) {
      const reason = reasonOf(createError);
      if (
        pendingKey !== "create" &&
        onParentGone &&
        (reason.includes("parent comment removed") ||
          reason.includes("parent comment not found"))
      ) {
        setReplyTo(null);
        setReplyBody("");
        onParentGone();
        void refresh();
      } else {
        setError(commentErrorMessage(reason, lang));
        setErrorTarget(pendingKey);
      }
      setPending(null);
      return;
    }
    requestMineralCheck();
    if (picked) shareGif(picked, lang);
    if (pendingKey === "create") {
      setDraft("");
      setDraftSpoilers(false);
      setDraftGif(null);
    } else {
      setReplyTo(null);
      setReplyBody("");
      setReplySpoilers(false);
      setReplyGif(null);
    }
    const id = created?.id ? String(created.id) : null;
    if (id) {
      setPosted((list) => [...list, id]);
      setAwaitingCommentId(id);
    }
    void refresh();
    if (!id) setPending(null);
  }

  /** The composer's comment: on the thread's first level, or under `parentId`. */
  function submitDraft(text: string, parentId: string | null = null) {
    return send(text, parentId, draftSpoilers, "create", draftGif);
  }

  /** The reply in the open reply box. */
  function submitReply(text: string) {
    if (!replyTo) return Promise.resolve();
    return send(text, replyTo, replySpoilers, `reply-${replyTo}`, replyGif);
  }

  async function saveEdit(text: string) {
    const commentId = editing;
    if (!commentId) return;
    const clean = normalizeCommentBody(text);
    const pendingKey = `edit-${commentId}`;
    const gif = editGif.to?.gif ?? null;
    if ((!clean && !gif) || pending) return;
    if (!commentSendable(clean, gif)) {
      setError(commentErrorMessage("invalid comment", lang));
      setErrorTarget(pendingKey);
      return;
    }
    const since =
      rows.find((comment) => comment.id === commentId)?.updated_at ?? null;
    setPending(pendingKey);
    setError(null);
    setErrorTarget(null);
    const { error: updateError } = await settle(
      api.patch<{ data: unknown }>(
        `/comments/${commentId}`,
        commentPatchBody({
          text: clean,
          editSpoilers,
          gif: { from: editGif.from, to: gif },
        }),
      ),
    );
    if (updateError) {
      setError(commentErrorMessage(reasonOf(updateError), lang));
      setErrorTarget(pendingKey);
      setPending(null);
      return;
    }
    // A GIF the edit attached is published with it, as a new comment's is.
    if (editGif.to && !sameGif(editGif.from, gif)) shareGif(editGif.to, lang);
    setAwaitingEdit({ id: commentId, since });
    void refresh();
  }

  /**
   * One form's GIF for `CommentComposer` and `CommentInlineForm`: the
   * composer's (`draft`), the open reply box's, or the comment being
   * edited, which can lose its GIF only while it holds words.
   */
  function gifField(form: "draft" | "reply" | "edit"): CommentGifField {
    switch (form) {
      case "draft":
        return {
          value: draftGif?.gif ?? null,
          onChange: (picked) => {
            setDraftGif(picked);
            clearTargetedError("create");
          },
        };
      case "reply":
        return {
          value: replyGif?.gif ?? null,
          onChange: (picked) => {
            setReplyGif(picked);
            if (replyTo) clearTargetedError(`reply-${replyTo}`);
          },
        };
      case "edit":
        return {
          value: editGif.to?.gif ?? null,
          onChange: (picked) => {
            setEditGif((now) => ({ ...now, to: picked }));
            if (editing) clearTargetedError(`edit-${editing}`);
          },
          keepWithoutWords: true,
        };
    }
  }

  /**
   * Asks before a comment goes. It used to be a bin that armed itself for
   * four seconds, which in a menu would close before the second press could
   * land; the site asks the same question everywhere else something goes.
   */
  function askDelete(comment: CommentRow) {
    setError(null);
    setErrorTarget(null);
    setDeleting(comment);
  }

  /** Closes the question, unless the comment is already on its way out. */
  function cancelDelete() {
    if (pending?.startsWith("delete-")) return;
    if (deleting) clearTargetedError(`delete-${deleting.id}`);
    setDeleting(null);
  }

  /** Deletes the comment the question is about. */
  async function remove() {
    const comment = deleting;
    if (!comment || pending) return;
    const key = `delete-${comment.id}`;
    setPending(key);
    setError(null);
    setErrorTarget(null);
    const { error: deleteError } = await settle(
      api.delete<{ data: unknown }>(`/comments/${comment.id}`),
    );
    if (deleteError) {
      // Said in the question, which stays open to try again.
      setError(
        tri(
          lang,
          "Não foi possível excluir.",
          "Could not delete.",
          "No se pudo eliminar.",
        ),
      );
      setErrorTarget(key);
      setPending(null);
      return;
    }
    // The question stays, busy, until the thread read again shows the
    // comment removed; the effect above closes it.
    setAwaitingRemovalId(comment.id);
    void refresh();
  }

  /** Copies the comment's own page, where it is opened with its replies. */
  async function copyLink(comment: CommentRow) {
    try {
      const url = new URL(
        commentHref(lang, comment.public_id),
        window.location.origin,
      );
      await navigator.clipboard.writeText(url.href);
      setCopied(comment.id);
      window.setTimeout(
        () => setCopied((current) => (current === comment.id ? null : current)),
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

  /** The like as the reader sees it: theirs while it is on its way or unread. */
  function likeOf(comment: CommentRow): Like {
    const held = likes[comment.id];
    if (
      held &&
      (held.pending ||
        (held.from.count === comment.like_count &&
          held.from.liked === comment.liked_by_viewer))
    )
      return held;
    return {
      count: comment.like_count,
      liked: comment.liked_by_viewer,
      pending: false,
    };
  }

  /**
   * Whether the reader may like a comment: signed in is enough, its author
   * included, as on every post (owner, 2026-10-26: "curtir tudo que for seu
   * é permitido sem restrição"). The database notifies nobody of a like on
   * one's own comment and grants nothing for it.
   */
  const canLike = Boolean(viewerId);

  async function toggleLike(comment: CommentRow) {
    if (!canLike) return;
    const current = likeOf(comment);
    if (current.pending) return;
    const from = { count: comment.like_count, liked: comment.liked_by_viewer };
    // Optimistic, put back below if the write fails.
    setLikes((state) => ({
      ...state,
      [comment.id]: {
        liked: !current.liked,
        count: Math.max(0, current.count + (current.liked ? -1 : 1)),
        pending: true,
        from,
      },
    }));
    // One statement that turns the like over and counts what is left, so two
    // quick taps cannot race and the visibility checks are the database's.
    const { data, error: likeError } = await settle(
      api.post<{ data: { liked: boolean; like_count: number } }>("/likes", {
        on: kind === "profile" ? "profile_comment" : "content_comment",
        id: comment.id,
      }),
    );
    setLikes((state) => ({
      ...state,
      [comment.id]:
        likeError || !data
          ? { ...current, pending: false, from }
          : {
              liked: data.liked,
              count: data.like_count,
              pending: false,
              from,
            },
    }));
    if (likeError) {
      // The likes have a limit of their own, which the comments' sentence
      // ("Você comentou muitas vezes") would misname.
      setError(
        likeError instanceof ApiError && likeError.code === "rate_limited"
          ? tri(
              lang,
              "Você curtiu muitas vezes. Aguarde um pouco.",
              "You are liking too quickly. Please wait.",
              "Estás dando me gusta demasiado rápido. Espera un poco.",
            )
          : commentErrorMessage(reasonOf(likeError), lang),
      );
      setErrorTarget(null);
    }
  }

  /** Opens the reply box under a comment, or closes it if it was open there. */
  function startReply(comment: CommentRow) {
    setError(null);
    setErrorTarget(null);
    setEditing(null);
    setReplyBody("");
    setReplySpoilers(false);
    setReplyGif(null);
    setReplyTo((current) => (current === comment.id ? null : comment.id));
  }

  function cancelReply() {
    if (replyTo) clearTargetedError(`reply-${replyTo}`);
    setReplyTo(null);
  }

  function startEdit(comment: CommentRow) {
    setError(null);
    setErrorTarget(null);
    setReplyTo(null);
    setEditBody(comment.body);
    setEditSpoilers(editSpoilerMark(comment));
    const gif = comment.gif ?? null;
    setEditGif({ from: gif, to: gif && { gif, q: "" } });
    setEditing(comment.id);
  }

  function cancelEdit() {
    if (editing) clearTargetedError(`edit-${editing}`);
    setEditing(null);
  }

  return {
    lang,
    source,
    viewerId,
    /** Which of `COMMENT_LEVELS` holds this conversation. */
    kind,
    refresh,
    draft,
    setDraft,
    draftSpoilers,
    setDraftSpoilers,
    submitDraft,
    replyTo,
    replyBody,
    setReplyBody,
    replySpoilers,
    setReplySpoilers,
    gifField,
    startReply,
    cancelReply,
    submitReply,
    editing,
    editBody,
    setEditBody,
    editSpoilers,
    setEditSpoilers,
    startEdit,
    cancelEdit,
    saveEdit,
    deleting,
    askDelete,
    cancelDelete,
    remove,
    copied,
    copyLink,
    reporting,
    setReporting,
    moderating,
    setModerating,
    likeOf,
    canLike,
    toggleLike,
    posted,
    pending,
    error,
    errorTarget,
    clearTargetedError,
  };
}

export type CommentController = ReturnType<typeof useCommentThread>;
