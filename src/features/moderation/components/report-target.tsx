"use client";

import { ExternalLink, Gamepad2, ImageOff } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Avatar } from "@/components/shared/avatar";
import { RichText } from "@/components/shared/rich-text/lazy-rich-text";
import type { CompactDialectName } from "@/components/shared/rich-text/rich-text";
import { SensitiveCover } from "@/components/shared/sensitive-cover";
import Image from "next/image";
import Link from "next/link";
import { statusPillClass } from "@/components/ui/status-pill";
import { VideoPlayer } from "@/components/shared/video-player/video-player";
import { CRITICAL_REPORT_REASONS } from "@/features/moderation/report-reasons";
import type {
  ArcadePlayContext,
  CaseTarget,
  ModerationPostRef,
  ModerationTarget,
} from "@/features/moderation/types";
import {
  arcadeStatusLabel,
  arcadeStatusTone,
  asciiUrl,
  cappedText,
} from "@/features/arcade/components/moderation/arcade-labels";
import { arcadeAsciiHost } from "@/features/arcade/components/common/urls";
import { clipDurationText } from "@/components/shared/clip-marks";
import { isCommentGif } from "@/features/comments/comment-gif";
import { commentHref, postPath } from "@/features/comments/comment-paths";
import type { CommentGif, CommentOn } from "@/features/comments/comment-types";
import { targetMedia } from "@/features/moderation/moderation";
import { getMediaUrl } from "@/features/media/media-url";
import { clipContainer } from "@/components/shared/video-player/video-player-model";
import { formatVerdict } from "@/features/reviews/review-rating";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { calendarDate } from "@/shared/utils/dates";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";
import { consoleEyebrowClass, consoleLinkClass } from "./console-classes";
import { ModerationTime } from "./moderation-time";

/** Each kind of post as a comment names what it is on (`postPath`). */
const POST_ON: Record<ModerationPostRef["kind"], CommentOn> = {
  REVIEW: "review",
  DIARY: "diary",
  LIST: "list",
  SCREENSHOT: "screenshot",
  AWARD: "award",
  PROFILE: "profile",
};

/**
 * The public address of a post or a profile, or null when it has none. A
 * gallery item without its kind (a comment's post names none) opens at the
 * shot's address, which sends a clip on to its own.
 */
export function targetHref(
  ref: Pick<ModerationPostRef, "kind" | "public_id" | "username"> &
    Pick<ModerationTarget, "media_kind">,
  lang: UiLang,
) {
  const on = Object.hasOwn(POST_ON, ref.kind) ? POST_ON[ref.kind] : null;
  if (!on) return null;
  const key = on === "profile" ? ref.username : ref.public_id;
  return key ? `/${lang}/${postPath(on, key, targetMedia(ref))}` : null;
}

/**
 * Where a report's "Abrir" goes: the item, or a comment's own page, where it
 * stands with what it answers and what answers it, however deep in its
 * thread it sits. That page is read through the comment's post or wall, as
 * the thread was, so a comment whose post is gone has nowhere to open.
 */
export function reportOpenHref(target: ModerationTarget, lang: UiLang) {
  if (!target.exists || target.deleted) return null;
  if (target.kind === "PROFILE_COMMENT" || target.kind === "CONTENT_COMMENT") {
    const parent = target.posted_on;
    if (!parent?.exists) return null;
    return target.public_id
      ? commentHref(lang, target.public_id)
      : targetHref(parent, lang);
  }
  if (target.kind === "PROFILE")
    return targetHref({ kind: "PROFILE", username: target.username }, lang);
  // The store page only shows a game that is listed; any other state has no
  // public page to open, and the evidence card says what it is.
  if (target.kind === "ARCADE_APP")
    return target.slug && target.status === "listed"
      ? `/${lang}/arcade/${encodeURIComponent(target.slug)}`
      : null;
  return targetHref(
    {
      kind: target.kind as ModerationPostRef["kind"],
      public_id: target.public_id,
      media_kind: target.media_kind,
    },
    lang,
  );
}

/**
 * Where an audit line's content can still be opened: the item itself, or,
 * for a comment taken down, the post or wall it was on. A profile is left
 * out because the line already links the account, and a deleted post has
 * nothing left to open.
 */
export function auditContentLink(
  content: ModerationTarget | null,
  lang: UiLang,
): { href: string; removed: boolean } | null {
  if (!content || content.kind === "PROFILE") return null;
  const href = reportOpenHref(content, lang);
  if (href) return { href, removed: false };
  const comment =
    content.kind === "PROFILE_COMMENT" || content.kind === "CONTENT_COMMENT";
  const parent = content.posted_on;
  if (comment && content.exists && content.deleted && parent?.exists) {
    const thread = targetHref(parent, lang);
    if (thread) return { href: thread, removed: true };
  }
  return null;
}

function gameName(ref: {
  game_name?: string | null;
  game_slug?: string | null;
}) {
  return ref.game_name || (ref.game_slug ? slugTitle(ref.game_slug) : null);
}

/** "Avaliação de Hades", "Lista “Favoritos”", "perfil de @ana": a parent named. */
function parentLabel(ref: ModerationPostRef, lang: UiLang) {
  const game = gameName(ref);
  switch (ref.kind) {
    case "REVIEW":
      return game
        ? tri(
            lang,
            `avaliação de ${game}`,
            `review of ${game}`,
            `reseña de ${game}`,
          )
        : tri(lang, "uma avaliação", "a review", "una reseña");
    case "DIARY":
      return game
        ? tri(
            lang,
            `sessão de ${game}`,
            `session of ${game}`,
            `sesión de ${game}`,
          )
        : tri(lang, "uma sessão", "a session", "una sesión");
    case "LIST":
      return ref.title
        ? tri(
            lang,
            `lista “${ref.title}”`,
            `list “${ref.title}”`,
            `lista “${ref.title}”`,
          )
        : tri(lang, "uma lista", "a list", "una lista");
    // A comment's post does not say whether it is a shot or a clip.
    case "SCREENSHOT":
      return game
        ? tri(
            lang,
            `shot ou clip de ${game}`,
            `shot or clip of ${game}`,
            `shot o clip de ${game}`,
          )
        : tri(lang, "um shot ou clip", "a shot or clip", "un shot o clip");
    case "AWARD":
      return ref.title
        ? tri(
            lang,
            `premiação “${ref.title}”`,
            `awards “${ref.title}”`,
            `premiación “${ref.title}”`,
          )
        : tri(lang, "uma premiação", "an awards edition", "una premiación");
    case "PROFILE":
      return ref.username
        ? tri(
            lang,
            `perfil de @${ref.username}`,
            `@${ref.username}'s profile`,
            `perfil de @${ref.username}`,
          )
        : tri(lang, "um perfil", "a profile", "un perfil");
  }
}

/**
 * The reported text. In a case it is the whole text at reading size, since it
 * is the thing being judged; it used to be an excerpt in the same small grey
 * as the metadata around it.
 *
 * A text its page draws as Markdown is drawn here as its page draws it
 * (`RichText` in its dialect, `dialect`): a comment as its thread does, a
 * bio as the profile does, a list's description and a shot's or a clip's
 * caption as theirs do (phase 3), so a moderator reads the bold the reader
 * read rather than its asterisks. Its spoilers are shown with their mark
 * rather than covered, as the whole comment's flag above is a label over
 * visible words: the covered words can be what was reported. A review and a
 * session's note stay as written: their renderer is the review's
 * (`MarkdownContent`), not this one.
 *
 * `media` is what the text carries under its words (a comment's GIF), part
 * of the same quote; a comment that is a GIF alone has no words, and is not
 * said to have no text.
 */
function Quote({
  text,
  lang,
  spoiler,
  full,
  dialect,
  media,
}: {
  text: string | null | undefined;
  lang: UiLang;
  spoiler?: boolean;
  full?: boolean;
  dialect?: CompactDialectName;
  media?: ReactNode;
}) {
  const clean = text?.trim();
  return (
    <blockquote
      className={cn(
        // Raised, not inset: an inset block is darker than the panel in the
        // dark themes and read as a hole in the page.
        "m-0 grid min-w-0 gap-1.5 rounded-r-8 border-l-2 border-line-strong bg-raised px-3.5 py-3 [overflow-wrap:anywhere]",
        full
          ? "text-14 leading-relaxed text-fg"
          : "text-12 leading-relaxed text-dim",
      )}
    >
      {spoiler && (
        <span
          className={statusPillClass({
            tone: "warning",
            className: "justify-self-start",
          })}
        >
          {tri(
            lang,
            "Marcado como spoiler",
            "Marked as a spoiler",
            "Marcado como spoiler",
          )}
        </span>
      )}
      {clean && dialect ? (
        <div className={cn(!full && "line-clamp-6")}>
          <RichText text={clean} dialect={dialect} lang={lang} showSpoilers />
        </div>
      ) : clean ? (
        <span className={cn("whitespace-pre-line", !full && "line-clamp-6")}>
          {clean}
        </span>
      ) : (
        !media && (
          <span className="text-muted italic">
            {tri(lang, "Sem texto", "No text", "Sin texto")}
          </span>
        )
      )}
      {media}
    </blockquote>
  );
}

/**
 * A case reported for sexual content, child safety or violence covers its
 * pictures, so the moderator chooses to look rather than having the worst
 * of the queue put in front of them.
 */
export function coversPictures(reason: string) {
  return (
    CRITICAL_REPORT_REASONS.includes(reason) || reason === "SEXUAL_CONTENT"
  );
}

/**
 * A comment's GIF, when what is read carries a valid one: the case's target,
 * the comment a reply answered, a row of an account's content. Read through
 * `isCommentGif`, the check the routes and the database make, since it
 * arrives as the database's JSON.
 */
export function commentGifOf(value: object | null | undefined) {
  const gif = value && "gif" in value ? value.gif : null;
  return isCommentGif(gif) ? gif : null;
}

/** The largest box each place draws a GIF's still in, in CSS pixels. */
const GIF_BOX = {
  case: { width: 240, height: 240 },
  quote: { width: 160, height: 120 },
  row: { width: 96, height: 64 },
} as const;

/**
 * A comment's GIF as the console shows it: its still (KLIPY's poster), never
 * playing, at its own proportions inside the place's box, so nothing moves
 * as it loads, with its title under it. Straight from KLIPY's host, as the
 * thread draws it, with no referrer sent: nothing of the console goes along.
 * A GIF KLIPY has since taken down answers 404, and its place says so.
 */
export function ModerationGif({
  gif,
  lang,
  size = "case",
  covered = false,
}: {
  gif: CommentGif;
  lang: UiLang;
  size?: keyof typeof GIF_BOX;
  /** Behind the sensitive cover, as the case's pictures are. */
  covered?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const box = GIF_BOX[size];
  const width = Math.max(
    1,
    Math.min(
      gif.width,
      box.width,
      Math.round((box.height * gif.width) / gif.height),
    ),
  );
  const title = gif.title.trim();
  if (failed)
    return (
      <Gone>
        {tri(lang, "GIF indisponível", "GIF unavailable", "GIF no disponible")}
      </Gone>
    );
  return (
    <div className="max-w-full min-w-0 justify-self-start">
      <SensitiveCover sensitive={covered} lang={lang}>
        <figure
          className="m-0 grid max-w-full min-w-0 gap-1"
          style={{ width: `${width}px` }}
          data-moderation-gif
        >
          {/* KLIPY's media are drawn as KLIPY serves them, never through
              the site's image pipeline. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={gif.poster}
            alt={title ? `GIF: ${title}` : "GIF"}
            width={gif.width}
            height={gif.height}
            referrerPolicy="no-referrer"
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className="block h-auto w-full rounded-8 bg-inset"
            style={{ aspectRatio: `${gif.width} / ${gif.height}` }}
          />
          <figcaption
            aria-hidden
            className="flex min-w-0 items-center gap-1.5 text-11 text-muted"
          >
            <span className={statusPillClass()}>GIF</span>
            {title && <span className="min-w-0 truncate">{title}</span>}
          </figcaption>
        </figure>
      </SensitiveCover>
    </div>
  );
}

/** Small facts above the content: the game, the score, the date. */
function Meta({ items }: { items: (string | null | undefined | false)[] }) {
  const shown = items.filter(Boolean) as string[];
  return shown.length ? (
    <p className="m-0 flex min-w-0 flex-wrap gap-x-2.5 gap-y-0.5 text-12 text-muted">
      {shown.map((item, index) => (
        <span key={index} className="min-w-0 [overflow-wrap:anywhere]">
          {item}
        </span>
      ))}
    </p>
  ) : null;
}

function Gone({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-0 flex items-center gap-2 rounded-8 border border-dashed border-line-strong px-3.5 py-3 text-12 text-muted">
      <ImageOff size={14} aria-hidden className="flex-none" />
      {children}
    </p>
  );
}

/**
 * What a report is about, shown so it can be judged where it is decided.
 *
 * Every kind draws its own: a review with its game and score, a session with
 * its date, a list with its first games, a shot or a clip (which plays), a
 * comment with what it answered and where it was posted, a profile with its
 * picture, banner and bio. `full` is the case view, which has the whole
 * text; elsewhere the preview's excerpt is shown. Images reported for sexual
 * content, child safety or violence come covered, so the moderator chooses
 * to look rather than having the worst of the queue put in front of them,
 * and of anyone behind them.
 */
export function ReportTarget({
  target,
  reason,
  lang,
  full = false,
  removedByStaff,
}: {
  target: CaseTarget;
  /** The worst reason reported, which decides whether an image is covered. */
  reason: string;
  lang: UiLang;
  full?: boolean;
  /**
   * The case's history says staff took it down, which the content itself no
   * longer can for a review, a session or a list (they are deleted).
   */
  removedByStaff?: boolean;
}) {
  const text = full ? (target.body ?? target.excerpt) : target.excerpt;
  if (!target.exists)
    return (
      <Gone>
        {removedByStaff
          ? tri(
              lang,
              "Removido pela moderação. O conteúdo não existe mais.",
              "Removed by moderation. The content no longer exists.",
              "Eliminado por moderación. El contenido ya no existe.",
            )
          : tri(
              lang,
              "Este conteúdo não existe mais: foi excluído pelo autor ou já removido.",
              "This content no longer exists: its author deleted it or it was already removed.",
              "Este contenido ya no existe: su autor lo eliminó o ya se quitó.",
            )}
      </Gone>
    );
  // A game removed from Arcade is still the evidence of its case: its card
  // says "Removido" and keeps the rest (a developer who removes the game
  // does not take the case's evidence with it).
  if (target.deleted && target.kind !== "ARCADE_APP")
    return (
      <Gone>
        {/* A comment says who took it down, as its thread does: staff, or
            its author or the owner of the post it was on. */}
        {target.kind === "SCREENSHOT"
          ? targetMedia(target) === "clip"
            ? tri(lang, "Clip removido", "Clip removed", "Clip eliminado")
            : tri(lang, "Shot removido", "Shot removed", "Shot eliminado")
          : target.removed_by_staff || removedByStaff
            ? tri(
                lang,
                "Comentário removido pela moderação",
                "Comment removed by moderation",
                "Comentario eliminado por moderación",
              )
            : tri(
                lang,
                "Comentário excluído",
                "Comment deleted",
                "Comentario eliminado",
              )}
      </Gone>
    );

  const game = gameName(target);

  switch (target.kind) {
    case "PROFILE":
      return (
        <div className="grid min-w-0 gap-3">
          {full && target.banner_url && (
            // A member's banner, any proportion: a fixed strip that it fills.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={getMediaUrl(target.banner_url)}
              alt=""
              className="block h-24 w-full rounded-8 bg-inset object-cover sm:h-28"
            />
          )}
          <div className="flex min-w-0 items-center gap-3">
            <Avatar
              person={{
                avatar_url: target.avatar_url ?? null,
                username: target.username ?? null,
                display_name: target.title ?? null,
              }}
              size="lg"
            />
            <span className="grid min-w-0">
              <strong className="truncate text-15 font-semibold text-fg">
                {target.title || `@${target.username ?? "?"}`}
              </strong>
              {target.username && target.title && (
                <span className="truncate text-12 text-muted">
                  @{target.username}
                </span>
              )}
            </span>
          </div>
          {text ? (
            <Quote text={text} lang={lang} full={full} dialect="bio" />
          ) : (
            full && (
              <p className="m-0 text-12 text-muted italic">
                {tri(lang, "Sem bio.", "No bio.", "Sin biografía.")}
              </p>
            )
          )}
        </div>
      );
    case "REVIEW":
      return (
        <div className="grid min-w-0 gap-2.5">
          <Meta
            items={[
              game,
              formatVerdict(
                target.rating ?? null,
                target.rating_mode,
                target.recommended ?? null,
                lang,
              ),
              target.created_at &&
                calendarDate(target.created_at, lang, "long"),
            ]}
          />
          {target.title && (
            <strong className="text-15 font-semibold text-fg [overflow-wrap:anywhere]">
              {target.title}
            </strong>
          )}
          <Quote
            text={text}
            lang={lang}
            spoiler={target.contains_spoilers}
            full={full}
          />
        </div>
      );
    case "DIARY":
      return (
        <div className="grid min-w-0 gap-2.5">
          <Meta
            items={[
              game,
              target.played_on && calendarDate(target.played_on, lang, "long"),
            ]}
          />
          <Quote
            text={text}
            lang={lang}
            spoiler={target.contains_spoilers}
            full={full}
          />
        </div>
      );
    case "LIST": {
      const items = full ? (target.items ?? []) : [];
      const more =
        typeof target.item_count === "number"
          ? target.item_count - items.length
          : 0;
      return (
        <div className="grid min-w-0 gap-2.5">
          <Meta
            items={[
              // A pyramid is a tier list here: the target carries the
              // list's kind, not its shape.
              target.list_kind === "TIERLIST"
                ? "Tier list"
                : target.list_kind === "BINGO"
                  ? "Bingo"
                  : tri(lang, "Coleção", "Collection", "Colección"),
              typeof target.item_count === "number" &&
                tri(
                  lang,
                  `${target.item_count.toLocaleString(lang)} ${target.item_count === 1 ? "jogo" : "jogos"}`,
                  `${target.item_count.toLocaleString(lang)} ${target.item_count === 1 ? "game" : "games"}`,
                  `${target.item_count.toLocaleString(lang)} ${target.item_count === 1 ? "juego" : "juegos"}`,
                ),
            ]}
          />
          {target.title && (
            <strong className="text-15 font-semibold text-fg [overflow-wrap:anywhere]">
              {target.title}
            </strong>
          )}
          {text && (
            <Quote text={text} lang={lang} full={full} dialect="caption" />
          )}
          {items.length > 0 && (
            <ol
              className="m-0 flex min-w-0 list-none flex-wrap gap-1.5 p-0"
              aria-label={tri(
                lang,
                "Primeiros jogos da lista",
                "The list's first games",
                "Primeros juegos de la lista",
              )}
            >
              {items.map((item, index) => (
                <li
                  key={`${item.igdb_id ?? item.game_slug}-${index}`}
                  className="max-w-full truncate rounded-6 border border-edge bg-raised px-2 py-1 text-12 text-dim"
                >
                  {gameName(item) ?? "?"}
                </li>
              ))}
              {more > 0 && (
                <li className="px-1 py-1 text-12 text-muted">
                  {tri(
                    lang,
                    `+${more} jogos`,
                    `+${more} games`,
                    `+${more} juegos`,
                  )}
                </li>
              )}
            </ol>
          )}
        </div>
      );
    }
    case "SCREENSHOT": {
      const cover = target.sensitive || coversPictures(reason);
      const width = Math.max(1, target.width ?? 16);
      const height = Math.max(1, target.height ?? 9);
      // A clip plays here, from its poster, when the moderator presses play:
      // what is judged is the video, not a frame of it. The target carries
      // the video's key, which `getMediaUrl` turns into its address (and
      // leaves an address as it is).
      const video =
        targetMedia(target) === "clip"
          ? (getMediaUrl(target.video_url) ?? null)
          : null;
      // As wide as the picture would be: at most 960px, and no wider than
      // keeps it under the 28rem the picture is held to. A clip's player is
      // never under 256px, where its controls have their time and volume.
      const shown = Math.min(width, 960, Math.round((448 * width) / height));
      const image = video ? (
        <VideoPlayer
          src={video}
          poster={getMediaUrl(target.image_url) || null}
          width={width}
          height={height}
          durationMs={target.duration_ms}
          container={clipContainer(video)}
          label={
            game
              ? tri(
                  lang,
                  `Clip de ${game}`,
                  `Clip of ${game}`,
                  `Clip de ${game}`,
                )
              : uiText(lang).clip
          }
          lang={lang}
          // j and k walk the queue (`triage-keys.ts`) even once the player
          // has the keyboard; Space, the arrows, M and F stay its own.
          jklKeys={false}
          // A width of its own (the column caps it): the frame around it is
          // as wide as what it holds, and a player has no size of its own.
          style={{
            width: `${Math.max(shown, 256)}px`,
            maxWidth: "100%",
            aspectRatio: `${width} / ${height}`,
          }}
          className="block rounded-8"
          data-moderation-clip
        />
      ) : target.image_url ? (
        <Image
          src={target.image_url}
          alt=""
          width={Math.min(width, 960)}
          height={Math.round((height / width) * Math.min(width, 960))}
          unoptimized
          className="block h-auto max-h-[28rem] w-auto max-w-full rounded-8 object-contain"
        />
      ) : (
        <Gone>
          {tri(
            lang,
            "Prévia indisponível",
            "Preview unavailable",
            "Vista previa no disponible",
          )}
        </Gone>
      );
      return (
        <div className="grid min-w-0 gap-2.5">
          <Meta
            items={[
              game,
              video && uiText(lang).clip,
              video && target.duration_ms
                ? clipDurationText(target.duration_ms)
                : null,
            ]}
          />
          {/* The site's own cover, the one a sensitive shot already gets:
              one control for "you decide whether to look". The picture (or
              the clip) keeps its own width; the caption under it is a full
              quote like any text, never a block the size of its words that
              read as a button. */}
          <div className="max-w-full min-w-0 justify-self-start">
            <SensitiveCover
              sensitive={cover && Boolean(video || target.image_url)}
              lang={lang}
              // Closing the cover hides the clip, and a hidden clip that
              // went on playing went on sounding: it stops with the cover.
              // The video element itself, so the case stays a plain
              // function of its target (the player follows its video's
              // pause like any other).
              onToggle={(event) => {
                if (event.currentTarget.open) return;
                for (const clip of event.currentTarget.querySelectorAll(
                  "video",
                ))
                  clip.pause();
              }}
            >
              {image}
            </SensitiveCover>
          </div>
          {target.contains_spoilers && (
            <span
              className={statusPillClass({
                tone: "warning",
                className: "justify-self-start",
              })}
            >
              {tri(
                lang,
                "Marcado como spoiler",
                "Marked as a spoiler",
                "Marcado como spoiler",
              )}
            </span>
          )}
          {text && (
            <Quote text={text} lang={lang} full={full} dialect="caption" />
          )}
        </div>
      );
    }
    case "PROFILE_COMMENT":
    case "CONTENT_COMMENT": {
      const parent = target.posted_on;
      const parentHref = parent?.exists ? targetHref(parent, lang) : null;
      const answered = full ? target.parent : null;
      // A GIF is a picture like a shot: the case's reason covers it, the one
      // reported and the one a reply answered alike.
      const covered = coversPictures(reason);
      const gif = commentGifOf(target);
      const answeredGif = answered ? commentGifOf(answered) : null;
      return (
        <div className="grid min-w-0 gap-2.5">
          {answered && (
            // What the reply answered: a reply read alone can say the
            // opposite of what it says in its thread.
            <div className="grid min-w-0 gap-1 border-l-2 border-line pl-3 text-12 text-muted">
              <span className="flex min-w-0 items-center gap-1.5">
                <Avatar person={answered.owner} size="xs" />
                <span className="min-w-0 truncate">
                  {tri(
                    lang,
                    `Em resposta a ${answered.owner?.username ? `@${answered.owner.username}` : "uma conta excluída"}`,
                    `Replying to ${answered.owner?.username ? `@${answered.owner.username}` : "a deleted account"}`,
                    `En respuesta a ${answered.owner?.username ? `@${answered.owner.username}` : "una cuenta eliminada"}`,
                  )}
                </span>
              </span>
              {answered.deleted ? (
                <span>
                  {tri(
                    lang,
                    "Comentário excluído",
                    "Comment deleted",
                    "Comentario eliminado",
                  )}
                </span>
              ) : (
                <>
                  {/* Drawn as the reported comment is, its spoilers shown
                      with their mark. The database sends its first 280
                      characters (`private.moderation_case_target`); a bold
                      or a spoiler the cut leaves open is drawn as its text,
                      words included. */}
                  {(answered.excerpt || !answeredGif) && (
                    <RichText
                      text={answered.excerpt ?? ""}
                      dialect="comment"
                      lang={lang}
                      showSpoilers
                      className="line-clamp-3"
                    />
                  )}
                  {answeredGif && (
                    <ModerationGif
                      gif={answeredGif}
                      lang={lang}
                      size="quote"
                      covered={covered}
                    />
                  )}
                </>
              )}
            </div>
          )}
          <Quote
            text={text}
            lang={lang}
            spoiler={target.contains_spoilers}
            full={full}
            dialect="comment"
            media={
              gif && (
                <ModerationGif
                  gif={gif}
                  lang={lang}
                  size={full ? "case" : "quote"}
                  covered={covered}
                />
              )
            }
          />
          {parent && (
            <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-1.5 text-12 text-muted">
              {target.parent_id
                ? tri(lang, "Resposta em", "Reply on", "Respuesta en")
                : tri(lang, "Publicado em", "Posted on", "Publicado en")}{" "}
              {parentHref ? (
                <Link
                  href={parentHref}
                  target="_blank"
                  className={cn(consoleLinkClass, "font-semibold")}
                  data-ui
                >
                  <span className="min-w-0 truncate">
                    {parentLabel(parent, lang)}
                  </span>
                  <ExternalLink size={11} aria-hidden className="flex-none" />
                </Link>
              ) : (
                <span>
                  {parent.exists
                    ? parentLabel(parent, lang)
                    : tri(
                        lang,
                        "algo que não existe mais",
                        "something that no longer exists",
                        "algo que ya no existe",
                      )}
                </span>
              )}
            </p>
          )}
        </div>
      );
    }
    case "ARCADE_APP":
      return (
        <ArcadeEvidence target={target} lang={lang} text={text} full={full} />
      );
    default:
      return null;
  }
}

/**
 * An Arcade game as evidence: the approved name and icon, its store address,
 * its state, its store text (the tagline, and in a case the description in
 * its main language, which a report can be about), the developer, the live
 * release's URL in ASCII, and where the newest report was made from (the
 * play, the release and origin it framed, and the game's newest check then).
 * Everything the developer wrote is shown as plain text; the game itself is
 * never framed here, only in the review page a reviewer opens on purpose.
 */
function ArcadeEvidence({
  target,
  lang,
  text,
  full,
}: {
  target: CaseTarget;
  lang: UiLang;
  /** The tagline, or in a case the description. */
  text: string | null | undefined;
  full?: boolean;
}) {
  const name = target.title?.trim() || target.slug || "?";
  // In a case the description is the quote; the tagline stays beside the
  // name, since either can be what was reported.
  const tagline = full && target.body ? target.excerpt?.trim() : null;
  return (
    <div className="grid min-w-0 gap-3" data-arcade-evidence>
      <div className="flex min-w-0 items-center gap-3">
        {target.icon_url ? (
          // The approved icon, square by rule but uploaded by a developer:
          // a fixed box it fills.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={getMediaUrl(target.icon_url)}
            alt=""
            className="size-12 flex-none rounded-[22%] bg-inset object-cover"
          />
        ) : (
          <span className="grid size-12 flex-none place-items-center rounded-[22%] bg-inset text-muted">
            <Gamepad2 size={20} aria-hidden />
          </span>
        )}
        <span className="grid min-w-0 flex-1 gap-0.5">
          <strong className="truncate text-15 font-semibold text-fg">
            {cappedText(name, 80)}
          </strong>
          {target.slug && (
            <span className="truncate text-12 text-muted">
              arcade/{target.slug}
            </span>
          )}
        </span>
        {target.status && (
          <span
            className={statusPillClass({
              tone: arcadeStatusTone(target.status),
            })}
          >
            {arcadeStatusLabel(target.status, lang)}
          </span>
        )}
      </div>
      {tagline && (
        <p className="m-0 text-13 leading-relaxed text-dim [overflow-wrap:anywhere]">
          {cappedText(tagline, 120)}
        </p>
      )}
      {text?.trim() && (
        <Quote text={cappedText(text, 2000)} lang={lang} full={full} />
      )}
      <dl className="m-0 grid min-w-0 gap-2.5 text-12">
        <div className="grid min-w-0 gap-1">
          <dt className={consoleEyebrowClass}>
            {tri(lang, "Desenvolvedor", "Developer", "Desarrollador")}
          </dt>
          <dd className="m-0 flex min-w-0 items-center gap-1.5 text-dim">
            <Avatar person={target.owner ?? null} size="xs" />
            <span className="min-w-0 truncate">
              {target.owner?.username
                ? `@${target.owner.username}`
                : tri(
                    lang,
                    "Conta excluída",
                    "Deleted account",
                    "Cuenta eliminada",
                  )}
            </span>
          </dd>
        </div>
        <div className="grid min-w-0 gap-1">
          <dt className={consoleEyebrowClass}>
            {tri(lang, "URL ao vivo", "Live URL", "URL en vivo")}
          </dt>
          <dd className="m-0 min-w-0">
            {target.entry_url ? (
              <code className="block rounded-6 bg-inset px-2 py-1.5 font-mono text-12 break-all text-fg">
                {cappedText(asciiUrl(target.entry_url), 512)}
              </code>
            ) : (
              <span className="text-muted">
                {tri(
                  lang,
                  "Nenhum lançamento no ar.",
                  "No release is live.",
                  "Ningún lanzamiento en vivo.",
                )}
              </span>
            )}
          </dd>
        </div>
      </dl>
      {target.play && <ArcadePlay play={target.play} lang={lang} />}
    </div>
  );
}

/** Where a report about a game was made from, and the game's check then. */
export function ArcadePlay({
  play,
  lang,
  compact = false,
}: {
  play: ArcadePlayContext;
  lang: UiLang;
  /** One line, for a report in the case's list. */
  compact?: boolean;
}) {
  const origin = play.origin ? arcadeAsciiHost(play.origin) : null;
  const release =
    typeof play.release_number === "number"
      ? tri(
          lang,
          `lançamento ${play.release_number}`,
          `release ${play.release_number}`,
          `lanzamiento ${play.release_number}`,
        )
      : play.release_id
        ? tri(
            lang,
            `lançamento ${play.release_id.slice(0, 8)}`,
            `release ${play.release_id.slice(0, 8)}`,
            `lanzamiento ${play.release_id.slice(0, 8)}`,
          )
        : null;
  const where = play.instance_id
    ? tri(
        lang,
        `Durante uma partida (${play.instance_id.slice(0, 8)})`,
        `During a play (${play.instance_id.slice(0, 8)})`,
        `Durante una partida (${play.instance_id.slice(0, 8)})`,
      )
    : tri(
        lang,
        "Pela página da loja",
        "From the store page",
        "Desde la página de la tienda",
      );
  if (compact)
    return (
      <span className="min-w-0 text-11 text-muted [overflow-wrap:anywhere]">
        {[where, release, origin].filter(Boolean).join(" · ")}
      </span>
    );
  return (
    <div className="grid min-w-0 gap-1.5 rounded-8 border border-edge bg-raised px-3.5 py-3 text-12 text-dim">
      <span className={consoleEyebrowClass}>
        {tri(
          lang,
          "Onde a denúncia foi feita",
          "Where the report was made",
          "Dónde se hizo la denuncia",
        )}
      </span>
      <span className="[overflow-wrap:anywhere]">
        {[where, release].filter(Boolean).join(" · ")}
      </span>
      {origin && (
        <code className="font-mono text-12 break-all text-fg">{origin}</code>
      )}
      {play.check ? (
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span
            className={statusPillClass({
              tone: play.check.passed ? "success" : "danger",
            })}
          >
            {play.check.passed
              ? tri(
                  lang,
                  "Verificação passou",
                  "Check passed",
                  "Verificación aprobada",
                )
              : tri(
                  lang,
                  "Verificação falhou",
                  "Check failed",
                  "Verificación fallida",
                )}
          </span>
          <ModerationTime value={play.check.checked_at} lang={lang} />
          {play.check.changed_since_approval && (
            <span className={statusPillClass({ tone: "warning" })}>
              {tri(
                lang,
                "Alterado desde a revisão",
                "Changed since review",
                "Cambiado desde la revisión",
              )}
            </span>
          )}
        </span>
      ) : (
        <span className="text-muted">
          {tri(
            lang,
            "Nenhuma verificação antes da denúncia.",
            "No check before the report.",
            "Ninguna verificación antes de la denuncia.",
          )}
        </span>
      )}
    </div>
  );
}
