"use client";

import { Heart } from "lucide-react";
import Link from "next/link";
import { useId, useRef, type ReactElement, type ReactNode } from "react";
import { Avatar } from "@/components/shared/avatar";
import { Tooltip } from "@/components/ui/tooltip";
import { RelativeTime } from "@/components/shared/relative-time";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import type { SaveRef } from "@/components/shared/rich-text/notices";
import { RichText } from "@/components/shared/rich-text/rich-text";
import { SpoilerCover } from "@/components/shared/spoiler-cover";
import { SpoilerFlagField } from "@/components/shared/spoiler-flag-field";
import { ApiError } from "@/shared/api/api-client";
import {
  commentCharacterCount,
  isValidCommentBody,
  limitCommentInput,
} from "@/features/comments/comments";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { SaveResult } from "@/shared/text/markdown/codec/markdown-codec";
import { cn } from "@/shared/utils/utils";
import { motion } from "motion/react";
import { useStill } from "@/shared/hooks/use-still";
import { EASE_OUT, MOTION_MS } from "@/shared/constants/motion";

/**
 * The pieces every comment thread on the platform shares.
 *
 * Profile conversations and comments on lists/reviews are different features
 * with different permissions, but a comment looks like a comment: same avatar,
 * same header, same like affordance, same relative time. Keeping those here
 * means the two cannot drift apart visually, which is exactly what happened
 * when the second one was written from scratch.
 */

/**
 * Every one of these rules has a reason the person can act on, so saying only
 * "could not complete this action" turns a closed setting into what looks like
 * a broken button.
 */
/**
 * The wording of a refusal, whatever carried it here.
 *
 * The rules live in the database and it says which one it hit; the API passes
 * the deliberate ones through and answers everything else generically, which
 * lands here as the generic sentence and falls to the last branch below.
 */
export function reasonOf(reason: unknown) {
  return reason instanceof ApiError ? reason.message : String(reason ?? "");
}

export function commentErrorMessage(message: string, lang: UiLang) {
  const detail = message.toLocaleLowerCase();
  if (detail.includes("comments unavailable"))
    return tri(
      lang,
      "Quem publicou limitou quem pode comentar aqui.",
      "The author limited who can comment here.",
      "Quien lo publicó limitó quién puede comentar aquí.",
    );
  if (detail.includes("interaction unavailable"))
    return tri(
      lang,
      "Vocês não podem interagir por causa de um bloqueio.",
      "You cannot interact because of a block.",
      "No pueden interactuar debido a un bloqueo.",
    );
  if (detail.includes("rate") || detail.includes("daily"))
    return tri(
      lang,
      "Você comentou muitas vezes. Aguarde um pouco.",
      "You are commenting too quickly. Please wait.",
      "Estás comentando demasiado rápido. Espera un poco.",
    );
  if (detail.includes("depth"))
    return tri(
      lang,
      "Esta conversa atingiu o limite de respostas.",
      "This conversation reached its reply limit.",
      "Esta conversación alcanzó el límite de respuestas.",
    );
  if (detail.includes("parent comment"))
    return tri(
      lang,
      "O comentário respondido foi removido ou não está mais disponível.",
      "The comment you replied to was removed or is no longer available.",
      "El comentario respondido fue eliminado o ya no está disponible.",
    );
  if (detail.includes("content unavailable"))
    return tri(
      lang,
      "Esta publicação não está mais disponível para comentários.",
      "This post is no longer available for comments.",
      "Esta publicación ya no está disponible para comentarios.",
    );
  if (detail.includes("authentication required"))
    return tri(
      lang,
      "Sua sessão expirou. Entre novamente para comentar.",
      "Your session expired. Sign in again to comment.",
      "Tu sesión expiró. Inicia sesión de nuevo para comentar.",
    );
  if (detail.includes("invalid comment"))
    return tri(
      lang,
      "Use até 500 caracteres e remova caracteres de controle invisíveis.",
      "Use up to 500 characters and remove invisible control characters.",
      "Usa hasta 500 caracteres y elimina caracteres de control invisibles.",
    );
  return tri(
    lang,
    "Não foi possível concluir esta ação.",
    "Could not complete this action.",
    "No se pudo completar esta acción.",
  );
}

export function CommentAvatar({
  lang,
  username,
  name,
  avatarUrl,
}: {
  lang: UiLang;
  username: string;
  name: string;
  avatarUrl: string | null;
}) {
  // Above the thread's trunk (`profile-comment-trunk`), which starts inside
  // the picture and is hidden behind it.
  return (
    <Link
      className="relative z-1 size-8 flex-none rounded-full no-underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
      href={`/${lang}/u/${username}`}
      aria-label={name}
      data-ui
    >
      <Avatar person={{ username, avatar_url: avatarUrl }} />
    </Link>
  );
}

export function CommentHeader({
  lang,
  username,
  name,
  createdAt,
  edited = false,
  badge,
}: {
  lang: UiLang;
  username: string;
  name: string;
  createdAt: string;
  edited?: boolean;
  badge?: ReactNode;
}) {
  return (
    <header>
      {/* The mark is a sibling of the link rather than inside it: the
          verified badge is a button, and a button in an anchor is invalid and
          would fight it for the click. Wrapped together so the header still
          lays out as name-then-timestamp rather than as loose items. */}
      <span className="comment-identity">
        <Link href={`/${lang}/u/${username}`} data-context-link>
          {name}
        </Link>
        {badge}
      </span>
      <span>
        <b aria-hidden>·</b>
        <RelativeTime value={createdAt} lang={lang} />
        {edited && <i>{tri(lang, "editado", "edited", "editado")}</i>}
      </span>
    </header>
  );
}

export function CommentArticle({
  id,
  deleted,
  lang,
  username,
  name,
  avatarUrl,
  createdAt,
  edited = false,
  badge,
  body,
  editor,
  actions,
  trunk = false,
  removedByStaff = false,
  spoiler = false,
}: {
  id: string;
  deleted: boolean;
  lang: UiLang;
  username: string;
  name: string;
  avatarUrl: string | null;
  createdAt: string;
  edited?: boolean;
  badge?: ReactNode;
  body: string;
  editor?: ReactNode;
  actions?: ReactNode;
  /** Draws the thread line that hangs off this comment's avatar to its replies. */
  trunk?: boolean;
  /**
   * Taken down by moderation rather than deleted by its author. The two left
   * the same tombstone, so a reader could not tell a rule enforced from a
   * change of mind.
   */
  removedByStaff?: boolean;
  /**
   * Marked as a spoiler, by its author or by staff from a report (the routes
   * answer the two as one flag). The words wait behind the same cover a
   * review or a session with spoilers uses, so the thread under a review does
   * not give away what the review itself covers.
   */
  spoiler?: boolean;
}) {
  const still = useStill();
  // The words in the comment dialect (bold, italic, code, lists, spoilers,
  // mentions), in the thread's 13px dim; the tombstone a smaller muted line.
  // `data-context-text` holds the text as written, which the context menu's
  // "Copiar texto" copies: the drawing's `textContent` loses each emoji (a
  // picture) and a numbered list's numbers.
  const text = deleted ? (
    <p data-deleted className="m-0 text-11 leading-[1.6] text-muted italic">
      {removedByStaff
        ? tri(
            lang,
            "Removido pela moderação",
            "Removed by moderation",
            "Eliminado por moderación",
          )
        : tri(
            lang,
            "Comentário excluído",
            "Comment deleted",
            "Comentario eliminado",
          )}
    </p>
  ) : (
    <RichText
      data-context-text={body}
      text={body}
      dialect="comment"
      lang={lang}
      className="mt-1.75 text-13 leading-[1.6] text-dim"
    />
  );
  return (
    // Motion rather than a CSS transition because a comment has to animate on
    // the way out as well as in, and CSS cannot hold an element that React has
    // already removed. `layout` slides the replies below it instead of having
    // them jump when one is deleted.
    <motion.article
      id={`comment-${id}`}
      data-context-kind="comment"
      data-deleted={deleted || undefined}
      tabIndex={-1}
      layout={still ? false : "position"}
      initial={still ? false : { opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={still ? undefined : { opacity: 0, y: -4 }}
      transition={
        still
          ? { duration: 0 }
          : { duration: MOTION_MS.quick / 1000, ease: EASE_OUT }
      }
    >
      {trunk && !deleted && (
        <span className="profile-comment-trunk" aria-hidden />
      )}
      {!deleted && (
        <CommentAvatar
          lang={lang}
          username={username}
          name={name}
          avatarUrl={avatarUrl}
        />
      )}
      <div>
        {!deleted && (
          <CommentHeader
            lang={lang}
            username={username}
            name={name}
            createdAt={createdAt}
            edited={edited}
            badge={badge}
          />
        )}
        {editor ??
          (spoiler && !deleted ? (
            <SpoilerCover kind="comment" lang={lang} className="mt-2">
              {text}
            </SpoilerCover>
          ) : (
            text
          ))}
        {!editor && actions}
      </div>
    </motion.article>
  );
}

/** A comment form's main action, Comentar under the thread. */
export const commentSubmitClass =
  "inline-flex min-h-9 flex-none items-center justify-center gap-1.5 rounded-8 bg-brand px-3 text-11 font-[650] whitespace-nowrap text-white transition-colors duration-(--motion-quick) hover:not-disabled:bg-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-48";

/** A reply's or an edit's actions, smaller, beside the comment they answer. */
const inlineButtonClass =
  "inline-flex flex-none items-center justify-center gap-1.5 rounded-7 text-10 leading-none font-semibold whitespace-nowrap transition-colors duration-(--motion-quick) focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed";

/**
 * The author's own spoiler mark beside a comment's counter, as one line:
 * the words then wait behind the comment's spoiler cover. `staff` when
 * moderation marked the comment too: its mark is not the author's to lift,
 * so a line under the switch says the comment stays covered either way.
 */
export type CommentSpoilerMark = {
  checked: boolean;
  staff?: boolean;
  onCheckedChange: (checked: boolean) => void;
};

/**
 * What a comment form sends: the editor's checked save (the text exactly as
 * the page will draw it, or a refusal it has already explained under the
 * field), or, while the field is still the server's textarea, its text as
 * typed.
 */
export function commentSave(save: SaveRef, typed: string): SaveResult {
  return save.current ? save.current() : { ok: true, text: typed };
}

/** The ref a comment form's field puts its checked save in. */
export function useCommentSave(): SaveRef {
  return useRef<(() => SaveResult) | null>(null);
}

export function CommentInlineForm({
  label,
  hiddenLabel,
  value,
  lang,
  pending,
  submitLabel,
  submitIcon,
  placeholder,
  error,
  spoiler,
  onChange,
  onCancel,
  onSubmit,
}: {
  /** Shown over the field, in the accent: whom a reply answers. */
  label?: string;
  /** The field's name where no label shows (an edit, in place). */
  hiddenLabel?: string;
  value: string;
  lang: UiLang;
  pending: boolean;
  submitLabel: string;
  submitIcon?: ReactNode;
  placeholder?: string;
  error?: string;
  spoiler?: CommentSpoilerMark;
  onChange: (value: string) => void;
  onCancel: () => void;
  /** Receives the checked text, from the button or from Enter. */
  onSubmit: (text: string) => void;
}) {
  const t = uiText(lang);
  const fieldId = useId();
  const hiddenLabelId = useId();
  const staffNoteId = useId();
  const save = useCommentSave();
  const staffNote = spoiler?.staff === true;
  return (
    <form
      className="profile-comment-inline-form profile-reply-form"
      onSubmit={(event) => {
        event.preventDefault();
        const result = commentSave(save, value);
        if (result.ok) onSubmit(result.text);
      }}
    >
      {!label && hiddenLabel && (
        <span id={hiddenLabelId} hidden>
          {hiddenLabel}
        </span>
      )}
      <CompactField
        id={fieldId}
        dialect="comment"
        lang={lang}
        autoFocus
        rows={2}
        value={value}
        placeholder={placeholder}
        // A reply says whom it answers, in the accent, as it always has.
        label={
          label && <span className="text-10 text-brand-bright">{label}</span>
        }
        labelledBy={!label && hiddenLabel ? hiddenLabelId : undefined}
        error={error}
        saveRef={save}
        onChange={onChange}
        onSubmit={onSubmit}
        start={
          spoiler && (
            <SpoilerFlagField
              lang={lang}
              kind="comment"
              compact
              checked={spoiler.checked}
              onCheckedChange={spoiler.onCheckedChange}
              disabled={pending}
              describedBy={staffNote ? staffNoteId : undefined}
            />
          )
        }
        action={
          <span className="inline-flex items-center gap-1.75">
            <button
              type="button"
              data-ui
              onClick={onCancel}
              className={cn(
                inlineButtonClass,
                "min-h-7.5 px-2.25 text-dim hover:bg-hover hover:text-fg",
              )}
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              data-ui
              disabled={!isValidCommentBody(value) || pending}
              className={cn(
                inlineButtonClass,
                "min-h-9.5 bg-brand px-3 text-white hover:not-disabled:bg-brand-bright",
              )}
            >
              {submitIcon}
              {submitLabel}
            </button>
          </span>
        }
      />
      {/* A span, as it was while the thread's unlayered `article p` rule
          drew every paragraph in a comment as the comment's text. */}
      {staffNote && (
        <span id={staffNoteId} className="text-11 leading-snug text-muted">
          {tri(
            lang,
            "A moderação marcou este comentário como spoiler, então ele continua coberto.",
            "Moderation marked this comment as a spoiler, so it stays covered.",
            "La moderación marcó este comentario como spoiler, así que sigue cubierto.",
          )}
        </span>
      )}
    </form>
  );
}

export function CommunityTextArea({
  id,
  label,
  value,
  maxLength,
  rows = 2,
  placeholder,
  className,
  action,
  start,
  countCodePoints = false,
  error,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  maxLength: number;
  rows?: number;
  placeholder: string;
  className?: string;
  action?: ReactNode;
  /** At the footer's start, before the counter: a comment's spoiler mark. */
  start?: ReactNode;
  countCodePoints?: boolean;
  error?: string;
  onChange: (value: string) => void;
}) {
  const characterCount = countCodePoints
    ? commentCharacterCount(value)
    : value.length;
  return (
    <div className={className}>
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        value={value}
        maxLength={countCodePoints ? undefined : maxLength}
        rows={rows}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) =>
          onChange(
            countCodePoints
              ? limitCommentInput(event.target.value, maxLength)
              : event.target.value,
          )
        }
      />
      {error && (
        <p
          id={`${id}-error`}
          className="profile-comment-form-error"
          role="alert"
        >
          {error}
        </p>
      )}
      <footer className={start ? "flex-wrap gap-x-3 gap-y-2" : undefined}>
        {start}
        <small className={start ? "ml-auto" : undefined}>
          {characterCount}/{maxLength}
        </small>
        {action}
      </footer>
    </div>
  );
}

/**
 * Interactive for anyone who may like, a plain count otherwise, including for
 * the author, who cannot like their own comment but should still see the total.
 */
export function CommentLike({
  lang,
  count,
  liked,
  canLike,
  pending = false,
  onToggle,
}: {
  lang: UiLang;
  count: number;
  liked: boolean;
  canLike: boolean;
  pending?: boolean;
  onToggle: () => void;
}) {
  if (!canLike) {
    // The like affordance always shows, even on your own content with no likes
    // yet, a like you can see is the whole point of the counter.
    return (
      <span
        className="profile-comment-like-static"
        aria-label={tri(
          lang,
          `${count} curtidas`,
          `${count} likes`,
          `${count} me gusta`,
        )}
      >
        <Heart size={13} />
        {count > 0 && <span>{count.toLocaleString(lang)}</span>}
      </span>
    );
  }
  return (
    <button
      className="profile-comment-like-action"
      data-context-action="like"
      data-feedback="semantic"
      type="button"
      aria-pressed={liked}
      data-liked={liked || undefined}
      disabled={pending}
      onClick={onToggle}
      aria-label={
        liked
          ? tri(lang, "Remover curtida", "Remove like", "Quitar me gusta")
          : tri(
              lang,
              "Curtir comentário",
              "Like comment",
              "Me gusta el comentario",
            )
      }
    >
      <Heart size={13} fill={liked ? "currentColor" : "none"} />
      {count > 0 && <span>{count.toLocaleString(lang)}</span>}
    </button>
  );
}

/**
 * The row of actions under a comment holds on one line on a phone. Under a
 * comment the reader wrote it was like, Responder, a divider, Editar,
 * Excluir and the more menu, and at 390px the words wrapped it onto three
 * rows, the more menu alone on the last. Below 700px an action named by a
 * word shows its icon alone: the word stays for screen readers and for the
 * context menu, which names the action from the button's text, and a
 * pointer reads it as a tooltip. From 700px the word is on screen, and a
 * tooltip repeating it would be noise.
 */
export const commentActionWordClass = "max-[700px]:sr-only";

/** The tooltip of an action whose word `commentActionWordClass` hides. */
export function CommentActionTip({
  label,
  children,
}: {
  label: string;
  children: ReactElement;
}) {
  return (
    <Tooltip label={label} className="min-[700px]:hidden">
      {children}
    </Tooltip>
  );
}

/**
 * The author's and staff's controls, after a divider on the same row as
 * everyone's, at every width. Nothing at all when the reader has none of
 * them, rather than a divider with nothing after it.
 */
export const commentToolsClass =
  "inline-flex flex-wrap items-center gap-2 border-l border-line pl-2.5 [&:not(:has(button,a))]:hidden";

export function PendingComment({ lang }: { lang: UiLang }) {
  return (
    <article
      className="profile-comment-pending"
      aria-label={tri(
        lang,
        "Publicando comentário",
        "Posting comment",
        "Publicando comentario",
      )}
      aria-busy="true"
    >
      <span className="skeleton-block" />
      <div>
        <i className="skeleton-block" />
        <i className="skeleton-block" />
        <i className="skeleton-block" />
      </div>
    </article>
  );
}

/** Flat rows become the same newest-thread/chronological-reply tree everywhere. */
export function buildCommentTree<
  T extends {
    id: string;
    parent_id: string | null;
    created_at: string;
    deleted_at: string | null;
  },
>(rows: T[]): Array<T & { replies: Array<T & { replies: unknown[] }> }> {
  type Node = T & { replies: Node[] };
  const nodes = new Map<string, Node>(
    rows.map((row) => [row.id, { ...row, replies: [] } as Node]),
  );
  const roots: Node[] = [];
  for (const row of rows) {
    const node = nodes.get(row.id)!;
    const parent = row.parent_id ? nodes.get(row.parent_id) : null;
    if (parent) parent.replies.push(node);
    else roots.push(node);
  }
  roots.sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const node of nodes.values())
    node.replies.sort((a, b) => a.created_at.localeCompare(b.created_at));
  function prune(items: Node[]): Node[] {
    return items.flatMap((item) => {
      const next = { ...item, replies: prune(item.replies) } as Node;
      return next.deleted_at && next.replies.length === 0 ? [] : [next];
    });
  }
  return prune(roots);
}
