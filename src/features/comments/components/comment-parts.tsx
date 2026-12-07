"use client";

import { Heart } from "lucide-react";
import Link from "next/link";
import { useId, useRef, type ReactElement, type ReactNode } from "react";
import { Avatar } from "@/components/shared/avatar";
import { reactionClass } from "@/components/shared/reaction-classes";
import { Tooltip } from "@/components/ui/tooltip";
import { RelativeTime } from "@/components/shared/relative-time";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import type {
  SaveRef,
  SaveResult,
} from "@/components/shared/rich-text/notices";
import { RichText } from "@/components/shared/rich-text/lazy-rich-text";
import { SpoilerCover } from "@/components/shared/spoiler-cover";
import { SpoilerFlagField } from "@/components/shared/spoiler-flag-field";
import { ApiError } from "@/shared/api/api-client";
import type { CommentGif } from "@/features/comments/comment-types";
import {
  isValidCommentBody,
  normalizeCommentBody,
} from "@/features/comments/comments";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { localDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import { motion } from "motion/react";
import { useStill } from "@/shared/hooks/use-still";
import { EASE_OUT, MOTION_MS } from "@/shared/constants/motion";
import {
  commentAvatarBoxClass,
  commentAvatarRowClass,
  commentFrameClass,
  commentTrunkClass,
  commentVacantAvatarClass,
  type CommentAvatarSize,
} from "./comment-thread-classes";
import { gifFormParts, type CommentGifField } from "./gif-button";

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
  if (!(reason instanceof ApiError)) return String(reason ?? "");
  // A limit is named by its code: the API answers every one in words of its
  // own ("The account's own limit for this action is full."), which no
  // longer say "rate", so a comment refused by it read as a broken button.
  return reason.code === "rate_limited"
    ? `rate limited: ${reason.message}`
    : reason.message;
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
  if (detail.includes("gif"))
    return tri(
      lang,
      "Não foi possível anexar este GIF. Escolha outro.",
      "This GIF could not be attached. Choose another one.",
      "No se pudo adjuntar este GIF. Elige otro.",
    );
  return tri(
    lang,
    "Não foi possível concluir esta ação.",
    "Could not complete this action.",
    "No se pudo completar esta acción.",
  );
}

/**
 * When a comment was written, whole, in the reader's zone: "14:32 · 25 de
 * out. de 2026". The tooltip on a thread's time, and the opened comment's
 * own line.
 */
export function commentFullDate(value: string, lang: UiLang) {
  return `${localDate(value, lang, "time")} · ${localDate(value, lang, "short")}`;
}

/** The focus ring every link in a comment draws. */
const ringClass =
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

export function CommentAvatar({
  lang,
  username,
  name,
  avatarUrl,
  avatarFrame,
  size = "md",
}: {
  lang: UiLang;
  username: string;
  name: string;
  avatarUrl: string | null;
  /** The shop frame the author wears. */
  avatarFrame?: string | null;
  size?: CommentAvatarSize;
}) {
  // Above the thread's line (`commentTrunkClass`), which starts at the
  // picture's centre and is hidden behind it.
  return (
    <Link
      className={cn(
        "relative z-1 flex-none rounded-full no-underline",
        commentAvatarBoxClass[size],
        ringClass,
      )}
      href={`/${lang}/u/${username}`}
      aria-label={name}
      data-ui
    >
      <Avatar
        person={{
          username,
          avatar_url: avatarUrl,
          avatar_frame: avatarFrame,
        }}
        size={size === "reply" ? "sm" : size}
        // A reply's grows to 32px from 621px; the opened comment's is 48px,
        // between the avatar's own steps.
        className={
          size === "reply"
            ? "sm:size-8 sm:text-12"
            : size === "lg"
              ? "size-12 text-16"
              : undefined
        }
      />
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
  openHref,
  size = "thread",
}: {
  lang: UiLang;
  username: string;
  name: string;
  createdAt: string;
  edited?: boolean;
  badge?: ReactNode;
  /** The comment's own page: its time is the way there. */
  openHref?: string;
  size?: "thread" | "focus";
}) {
  const focus = size === "focus";
  // The mark is a sibling of the link rather than inside it: the verified
  // badge is a button, and a button in an anchor is invalid and would fight
  // it for the click. The name's size is on the row, which the link and the
  // mark both take: the mark is one em of what it sits in, and with the
  // size on the link alone it was an em of the page's 16px beside an 11px
  // name. `comment-identity` stays as the specs' hook.
  const identity = (
    <span
      className={cn(
        "comment-identity flex min-w-0 items-center gap-1.5",
        focus ? "text-15" : "text-11",
      )}
    >
      <Link
        href={`/${lang}/u/${username}`}
        data-context-link
        data-ui
        className={cn(
          "min-w-0 truncate rounded-2 font-[640] text-fg no-underline hover:text-brand-bright",
          ringClass,
        )}
      >
        {name}
      </Link>
      {badge}
    </span>
  );
  if (focus) {
    const handle = `@${username}`;
    return (
      <header className="grid min-w-0">
        {identity}
        {name !== handle && (
          <Link
            href={`/${lang}/u/${username}`}
            data-ui
            className={cn(
              "min-w-0 truncate rounded-2 text-13 text-muted no-underline hover:text-fg",
              ringClass,
            )}
          >
            {handle}
          </Link>
        )}
      </header>
    );
  }
  const time = (
    <RelativeTime
      value={createdAt}
      lang={lang}
      className="text-10 text-muted"
    />
  );
  return (
    <header className="flex min-w-0 items-baseline gap-1.5">
      {identity}
      <span className="flex flex-none items-center gap-1.25 text-10 text-muted">
        <b aria-hidden className="font-medium">
          ·
        </b>
        {/* The time opens the comment on its own page, the full date
            told under the pointer (a Tooltip, never a native title). */}
        {openHref ? (
          <Tooltip label={commentFullDate(createdAt, lang)}>
            <Link
              href={openHref}
              data-ui
              className={cn(
                "rounded-2 text-muted no-underline hover:text-fg hover:underline",
                ringClass,
              )}
            >
              {time}
            </Link>
          </Tooltip>
        ) : (
          time
        )}
        {edited && (
          <i className="text-9 not-italic">
            {tri(lang, "editado", "edited", "editado")}
          </i>
        )}
      </span>
    </header>
  );
}

/** Where a comment is drawn: in a thread, or opened on its own page. */
export type CommentArticleSize = "thread" | "focus";

export function CommentArticle({
  id,
  deleted,
  lang,
  username,
  name,
  avatarUrl,
  avatarFrame,
  createdAt,
  edited = false,
  badge,
  body,
  editor,
  actions,
  media,
  trunk = false,
  removedByStaff = false,
  spoiler = false,
  size = "thread",
  avatarSize = "md",
  openHref,
  className,
}: {
  id: string;
  deleted: boolean;
  lang: UiLang;
  username: string;
  name: string;
  avatarUrl: string | null;
  /** The shop frame the author wears. */
  avatarFrame?: string | null;
  createdAt: string;
  edited?: boolean;
  badge?: ReactNode;
  body: string;
  editor?: ReactNode;
  actions?: ReactNode;
  /**
   * What the comment carries under its words (a GIF), inside the spoiler
   * cover with them; nothing on a removed comment.
   */
  media?: ReactNode;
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
  /**
   * `focus` is the comment opened on its own page: a 48px avatar, the name
   * over the handle, the words at 17px in the text colour at a reading
   * measure, the whole date under them, then its actions.
   */
  size?: CommentArticleSize;
  /** In a thread: a first comment's 32px avatar, or a reply's (24px on a phone). */
  avatarSize?: "md" | "reply";
  /** The comment's own page, which its time links to. */
  openHref?: string;
  className?: string;
}) {
  const still = useStill();
  const focus = size === "focus";
  const frame: CommentAvatarSize = focus ? "lg" : avatarSize;
  // The words in the comment dialect (bold, italic, code, lists, spoilers,
  // mentions), in the thread's 13px dim; the tombstone a smaller muted line,
  // beside the vacant circle where the avatar was. `data-context-text` holds
  // the text as written, which the context menu's "Copiar texto" copies:
  // the drawing's `textContent` loses each emoji (a picture) and a numbered
  // list's numbers. A comment that is a GIF alone has no words to draw.
  const tombstone = (
    <p
      data-deleted
      className={cn(
        "m-0 flex items-center text-11 leading-[1.6] text-muted italic",
        commentAvatarRowClass[frame],
      )}
    >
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
  );
  const words = body ? (
    <RichText
      data-context-text={body}
      text={body}
      dialect="comment"
      lang={lang}
      // The opened comment's words keep a reading measure, about seventy
      // letters a line: its column takes a wide window's whole width (the
      // page's rail stays at the right), and at 1920px a line ran 1190px.
      className={
        focus
          ? "max-w-[40rem] text-17 leading-[1.5] text-fg"
          : "mt-1.75 text-13 leading-[1.6] text-dim"
      }
    />
  ) : null;
  const said = media ? (
    <>
      {words}
      {media}
    </>
  ) : (
    words
  );
  const content =
    editor ??
    (spoiler ? (
      <SpoilerCover kind="comment" lang={lang} className="mt-2">
        {said}
      </SpoilerCover>
    ) : (
      said
    ));
  const avatar = deleted ? (
    <span aria-hidden className={commentVacantAvatarClass(frame)} />
  ) : (
    <CommentAvatar
      lang={lang}
      username={username}
      name={name}
      avatarUrl={avatarUrl}
      avatarFrame={avatarFrame}
      size={frame}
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
      className={cn(
        commentFrameClass[frame],
        // A link to this comment marks it for as long as the address points
        // here (`CommentAnchor` sets `data-highlight`): a tint that arrives
        // with a flash, one mark rather than the two it once had.
        "scroll-mt-22 data-highlight:rounded-12 data-highlight:bg-brand/12 data-highlight:animate-[comment-notification-highlight_1100ms_var(--ease-out)] data-highlight:focus-visible:outline-none",
        className,
      )}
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
      {trunk && !focus && (
        <span aria-hidden className={commentTrunkClass[avatarSize]} />
      )}
      {avatar}
      {focus ? (
        <>
          {deleted ? (
            tombstone
          ) : (
            <CommentHeader
              lang={lang}
              username={username}
              name={name}
              createdAt={createdAt}
              badge={badge}
              size="focus"
            />
          )}
          <div className="col-span-full min-w-0 empty:hidden">
            {!deleted && content}
            {!deleted && !editor && (
              <p className="mt-3.5 mb-0 flex flex-wrap items-center gap-x-1.5 text-13 text-muted">
                <time dateTime={createdAt} suppressHydrationWarning>
                  {commentFullDate(createdAt, lang)}
                </time>
                {edited && (
                  <>
                    <span aria-hidden>·</span>
                    <span>{tri(lang, "editado", "edited", "editado")}</span>
                  </>
                )}
              </p>
            )}
            {!editor && actions}
          </div>
        </>
      ) : (
        <div className="min-w-0">
          {deleted ? (
            tombstone
          ) : (
            <>
              <CommentHeader
                lang={lang}
                username={username}
                name={name}
                createdAt={createdAt}
                edited={edited}
                badge={badge}
                openHref={openHref}
              />
              {content}
              {!editor && actions}
            </>
          )}
        </div>
      )}
    </motion.article>
  );
}

/**
 * Where a parent the reader cannot see stood (a blocked or suspended
 * author): its replies hang under this rather than passing for comments of
 * their own.
 */
export function UnavailableComment({
  lang,
  trunk = false,
}: {
  lang: UiLang;
  trunk?: boolean;
}) {
  return (
    <div className={commentFrameClass.md} data-comment-unavailable>
      {trunk && <span aria-hidden className={commentTrunkClass.md} />}
      <span aria-hidden className={commentVacantAvatarClass("md")} />
      <p className="m-0 flex min-h-8 min-w-0 items-center text-11 leading-[1.6] text-muted italic">
        {tri(
          lang,
          "Este comentário não está disponível.",
          "This comment is unavailable.",
          "Este comentario no está disponible.",
        )}
      </p>
    </div>
  );
}

/**
 * Whether a comment form may send: words the database takes, or no words
 * at all beside a GIF (a comment may be a GIF alone).
 */
export function commentSendable(text: string, gif: CommentGif | null) {
  return (
    isValidCommentBody(text) ||
    (gif !== null && normalizeCommentBody(text) === "")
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
  gif,
  tools,
  attachment,
  className,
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
  /**
   * The comment's GIF: its button beside the emoji button, when this build
   * has KLIPY's key, and the GIF attached under the field. With one
   * attached the comment may go without words.
   */
  gif?: CommentGifField;
  /** More controls for what the comment carries, after the spoiler mark. */
  tools?: ReactNode;
  /** What is attached to the comment, under the field. */
  attachment?: ReactNode;
  className?: string;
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
  const gifParts = gifFormParts({
    field: gif,
    lang,
    text: value,
    disabled: pending,
  });
  return (
    <form
      className={cn("grid gap-1.75", className)}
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
        // A reply says whom it answers, in the accent, as it always has. A
        // line of its own height, whose middle the thread's elbow meets.
        label={
          label && (
            <span className="block text-10 leading-5 text-brand-bright">
              {label}
            </span>
          )
        }
        labelledBy={!label && hiddenLabel ? hiddenLabelId : undefined}
        error={error}
        saveRef={save}
        onChange={onChange}
        onSubmit={onSubmit}
        tools={gifParts.tools}
        attachment={
          (gifParts.preview || attachment) && (
            <>
              {gifParts.preview}
              {attachment}
            </>
          )
        }
        start={
          (spoiler || tools) && (
            <>
              {spoiler && (
                <SpoilerFlagField
                  lang={lang}
                  kind="comment"
                  compact
                  checked={spoiler.checked}
                  onCheckedChange={spoiler.onCheckedChange}
                  disabled={pending}
                  describedBy={staffNote ? staffNoteId : undefined}
                />
              )}
              {tools}
            </>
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
              disabled={!commentSendable(value, gif?.value ?? null) || pending}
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

/**
 * The buttons under a comment: the review row's bordered button
 * (`reactionClass`), the like taking the liked colours and the rest the
 * neutral hover.
 */
export function commentActionClass(
  kind: "like" | "comment",
  className?: string,
) {
  return reactionClass({
    size: "post",
    kind,
    className: cn("disabled:cursor-not-allowed", className),
  });
}

/**
 * The like's width with one figure in it, kept while it has none. The count
 * is drawn from the first like (the heart alone before it, as Twitter's),
 * and that first like pushed Responder and the more menu right by the
 * figure and its gap. The width is the button's 10px sides and 1px edges,
 * the 13px heart, the 6px gap and one figure (`1ch`, the figures being
 * tabular); with no count the heart sits in the middle of it.
 */
export const commentLikeWidthClass = "min-w-[calc(2.5625rem+1ch)]";

/**
 * Interactive for every signed-in reader, the comment's author included; a
 * plain count for a signed-out reader, who still sees the total.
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
    // Signed out, the like still shows, even with no likes yet: a like you
    // can see is the whole point of the counter.
    return (
      <span
        className={cn(
          "inline-flex min-h-8 flex-none items-center justify-center gap-1.5 rounded-8 border border-edge px-2.5 text-11 font-semibold whitespace-nowrap text-dim tabular-nums opacity-72",
          commentLikeWidthClass,
        )}
        aria-label={
          count === 1
            ? tri(lang, "1 curtida", "1 like", "1 me gusta")
            : tri(
                lang,
                `${count} curtidas`,
                `${count} likes`,
                `${count} me gusta`,
              )
        }
      >
        <Heart size={13} />
        {count > 0 && <span>{count.toLocaleString(lang)}</span>}
      </span>
    );
  }
  return (
    <button
      className={commentActionClass("like", commentLikeWidthClass)}
      data-context-action="like"
      data-feedback="semantic"
      data-ui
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
 * The row of actions under a comment holds on one line on a phone, at the
 * third level too, where a 320px screen leaves its words about 210px.
 * Below 700px Responder shows its icon alone: the word stays for screen
 * readers and for the context menu, which names the action from the
 * button's text, and a pointer reads it as a tooltip. From 700px the word
 * is on screen, and a tooltip repeating it would be noise.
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
 * A comment on its way, in the shape it will take. One being posted rises
 * into its thread, the reader having just sent it; the pair holding a
 * thread's place while it loads (`loading`) comes with the page, still, as
 * a page never fades in. `profile-comment-pending` stays as the specs' hook.
 */
export function PendingComment({
  lang,
  avatarSize = "md",
  loading = false,
}: {
  lang: UiLang;
  avatarSize?: "md" | "reply";
  loading?: boolean;
}) {
  return (
    <article
      className={cn(
        "profile-comment-pending",
        commentFrameClass[avatarSize],
        !loading &&
          "animate-[review-panel-in_var(--motion-enter)_var(--ease-out)_both]",
      )}
      data-comment-loading={loading || undefined}
      aria-label={
        loading
          ? tri(
              lang,
              "Carregando comentários",
              "Loading comments",
              "Cargando comentarios",
            )
          : tri(
              lang,
              "Publicando comentário",
              "Posting comment",
              "Publicando comentario",
            )
      }
      aria-busy="true"
    >
      <span
        className={cn(
          "skeleton-block rounded-full",
          commentAvatarBoxClass[avatarSize],
        )}
      />
      <div className="grid min-w-0 content-start gap-1.75">
        <i className="skeleton-block h-2.25 w-[min(148px,46%)] rounded-5" />
        <i className="skeleton-block mt-0.75 h-2.25 w-[min(440px,86%)] rounded-5" />
        <i className="skeleton-block h-2.25 w-[min(210px,40%)] rounded-5" />
      </div>
    </article>
  );
}
