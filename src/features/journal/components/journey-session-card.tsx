import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CalendarRange, Clock3, Flag, Play } from "lucide-react";
import type { ReactNode } from "react";
import { ActivityEntryActions } from "@/features/activity/components/activity-entry-actions";
import type { DiaryRecord } from "@/features/activity/content-types";
import type { SocialEntry } from "@/features/activity/types";
import { LikeButton } from "@/components/shared/like-button";
import { CommentButton } from "@/components/shared/reactions";
import { SensitiveCover } from "@/components/shared/sensitive-cover";
import { SpoilerCover } from "@/components/shared/spoiler-cover";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";
import { VISIBILITY_MARKS } from "@/components/shared/card-caption";
import { formatEntryTime } from "@/features/journal/journal-entry";
import type { JournalImage } from "@/features/journal/journal-images";
import { journeySessionClass } from "@/features/journal/journey-page-classes";
import {
  calendarDay,
  sessionMomentTotal,
  type JourneyMoment,
  type JourneyReaction,
} from "@/features/journal/journey-timeline";
import { SafeImage } from "@/features/media/components/safe-image";
import { getMediaUrl } from "@/features/media/media-url";
import { playtime } from "@/features/play/playtime";
import { visibilityLabel } from "@/features/privacy/visibility";
import { ReviewMarkdownPreview } from "@/features/reviews/components/review-markdown-preview";
import { ClipHoverPreview } from "@/features/screenshots/components/clip-preview";
import { isClip, screenshotPath } from "@/features/screenshots/screenshot-kind";
import { shotThumbnail } from "@/features/screenshots/screenshot-classes";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { calendarFormatter } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";

/** A fact in the session's first row: its icon (12px) beside its words. */
const factClass =
  "inline-flex min-w-0 items-center gap-1 text-11 font-medium text-dim [&>svg]:flex-none [&>svg]:text-muted";

/**
 * "Começou" and "Terminou", in the colours the game's states use for
 * playing and finished, the statuses' pill shape.
 */
const markClass =
  "inline-flex h-5 flex-none items-center gap-1 rounded-full border px-2 text-10 leading-none font-[650] whitespace-nowrap";

/**
 * A small picture: 16:9 and cropped, as every capture is on the site, at a
 * row's height. A link around it rings itself.
 */
const thumbClass =
  "relative block h-14 flex-none overflow-hidden rounded-8 border border-edge bg-page aspect-video sm:h-16";

const thumbLinkClass =
  "transition-colors duration-(--motion-quick) hover:border-brand focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright";

/** The pictures' row: one line, sliding sideways when it is longer. */
const thumbRowClass =
  "mt-2.5 flex min-w-0 gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:thin]";

/** The count of what did not fit, over the last place in the row. */
const moreClass =
  "grid h-14 flex-none place-items-center rounded-8 border border-dashed border-line-strong px-3 text-11 font-semibold text-dim tabular-nums no-underline sm:h-16";

/** "Abrir sessão", the quiet way to the session's own page. */
const openClass =
  "ml-auto inline-flex min-h-8 flex-none items-center gap-1 rounded-6 text-11 font-semibold whitespace-nowrap text-muted no-underline transition-colors duration-(--motion-quick) hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-10";

const PICTURES_SHOWN = 4;
const MOMENTS_SHOWN = 6;

/**
 * The session's own pictures (the ones attached to its note), one link to
 * the session's page, where they are shown whole. Veiled one by one when
 * the session marks them sensitive and they are not already behind its
 * cover.
 */
function SessionPictures({
  images,
  href,
  veiled,
  lang,
}: {
  images: JournalImage[];
  href: string;
  veiled: boolean;
  lang: UiLang;
}) {
  if (!images.length) return null;
  const shown = images.slice(0, PICTURES_SHOWN);
  const rest = images.length - shown.length;
  return (
    <div className={thumbRowClass}>
      <Link
        href={href}
        data-ui
        className="flex flex-none gap-1.5 rounded-8 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
        aria-label={tri(
          lang,
          images.length === 1
            ? "Ver a imagem da sessão"
            : `Ver as ${images.length} imagens da sessão`,
          images.length === 1
            ? "See the session's picture"
            : `See the session's ${images.length} pictures`,
          images.length === 1
            ? "Ver la imagen de la sesión"
            : `Ver las ${images.length} imágenes de la sesión`,
        )}
      >
        {shown.map((image) => (
          <span key={image.id} className={thumbClass}>
            {/* Signed storage addresses cannot go through the optimizer;
                the upload already caps them at 2048px WebP. */}
            <Image
              src={image.url}
              alt=""
              fill
              sizes="120px"
              unoptimized
              className={cn("object-cover", veiled && veiledPictureClass)}
            />
            {veiled && <SpoilerVeil lang={lang} sensitive compact />}
          </span>
        ))}
        {rest > 0 && <span className={moreClass}>+{rest}</span>}
      </Link>
    </div>
  );
}

/**
 * The shots and clips the session claims, each to its own page, veiled by
 * its own marks as a run's strip always was: a strip is not a way around
 * somebody's spoiler mark. A clip is its poster with the play mark, and
 * plays silently under the pointer as the gallery's tiles do, unless it is
 * covered.
 */
function SessionMoments({
  moments,
  total,
  href,
  lang,
}: {
  moments: JourneyMoment[];
  /** How many the session has in all; the answer carries the first few. */
  total: number;
  href: string;
  lang: UiLang;
}) {
  if (!moments.length) return null;
  const shown = moments.slice(0, MOMENTS_SHOWN);
  const rest = total - shown.length;
  return (
    <ul className={cn(thumbRowClass, "m-0 list-none p-0")} data-journey-moments>
      {shown.map((moment) => {
        const veiled = moment.contains_spoilers || moment.sensitive;
        const clip = isClip(moment);
        const picture = shotThumbnail(moment.image_url, moment.thumbnail_url);
        return (
          <li key={moment.public_id} className="flex-none">
            <Link
              href={screenshotPath(lang, moment)}
              data-ui
              aria-label={
                clip
                  ? tri(lang, "Abrir clip", "Open clip", "Abrir clip")
                  : tri(lang, "Abrir shot", "Open shot", "Abrir shot")
              }
              className={cn(thumbClass, thumbLinkClass)}
            >
              {picture.src && (
                <SafeImage
                  src={picture.src}
                  fallbackSrc={picture.fallback}
                  alt=""
                  fill
                  sizes="120px"
                  unoptimized
                  className={cn("object-cover", veiled && veiledPictureClass)}
                />
              )}
              {veiled ? (
                <SpoilerVeil lang={lang} sensitive={moment.sensitive} compact />
              ) : (
                clip && (
                  <ClipHoverPreview
                    src={getMediaUrl(moment.video_url)}
                    mark="sm"
                  />
                )
              )}
            </Link>
          </li>
        );
      })}
      {rest > 0 && (
        <li className="flex-none">
          <Link
            href={href}
            data-ui
            className={cn(moreClass, thumbLinkClass)}
            aria-label={tri(
              lang,
              `Mais ${rest} na sessão`,
              `${rest} more in the session`,
              `${rest} más en la sesión`,
            )}
          >
            +{rest}
          </Link>
        </li>
      )}
    </ul>
  );
}

/**
 * One session of a journey, compact: its facts on one row (the hour, how
 * long, the day it ran to, the start and finish marks, who sees it), its
 * words cut to a few lines, its pictures and moments as a row of small
 * pictures, and its likes and replies. A session with nothing written is
 * one row, and says so.
 *
 * A spoiler keeps its words and pictures behind one cover; when its
 * pictures are also sensitive, the sensitive cover is the one cover (and
 * says the spoilers too), as on the feed's card. The moments keep their own
 * marks, outside it.
 */
export function JourneySessionCard({
  session,
  ordinal,
  images,
  moments,
  momentCount,
  reaction,
  viewerId,
  ownerEntry,
  gameName,
  lang,
}: {
  session: DiaryRecord;
  /** "Sessão 2", for a day of several where this one has no hour. */
  ordinal: number | null;
  images: JournalImage[];
  moments: JourneyMoment[];
  /** How many moments it has in all (`moment_counts`), when the answer says. */
  momentCount?: number;
  /** Absent when the answer did not carry them: then none are drawn. */
  reaction: JourneyReaction | null;
  viewerId: string | null;
  /** The owner's edit and remove, given only to the owner. */
  ownerEntry: SocialEntry | null;
  /** The run's game, which the like and the reply are named for. */
  gameName: string;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const href = `/${lang}/entry/${session.public_id}`;
  const time = formatEntryTime(session.started_at, lang);
  const note = session.note?.trim() ? session.note : null;
  const spoilers = session.contains_spoilers;
  const sensitive = Boolean(session.sensitive);
  const written = Boolean(note || images.length);
  const ranged = session.ended_on && session.ended_on > session.played_on;
  const Mark = VISIBILITY_MARKS[session.visibility];

  const comments = reaction?.comment_count ?? 0;
  const replies =
    reaction && (comments > 0 || session.comments_scope !== "NOBODY");
  // Nothing to read but its date: the session is one row, its likes and
  // replies at the end of it rather than on a row of their own.
  const still = !written && !moments.length;
  // The site's like and comment, in the post size and named as the feed's
  // card names a session's ("Curtir a sessão de X"), so the two read alike.
  const subject = { kind: "session", name: gameName } as const;
  const reactions = (
    <>
      {reaction && (
        <LikeButton
          contentType="diary"
          contentId={session.id}
          count={reaction.like_count}
          liked={reaction.liked_by_viewer}
          canLike={Boolean(viewerId)}
          lang={lang}
          subject={subject}
        />
      )}
      {replies && (
        <CommentButton
          href={href}
          count={comments}
          subject={subject}
          lang={lang}
        />
      )}
      {ownerEntry && (
        /* The actions carry an unlayered 12px top margin of their own
           (`.activity-entry-actions`, reviews/styles/detail.css) that a
           utility cannot take away; this takes it back, so they sit on
           the like's line. */
        <div className="-mt-3 flex">
          <ActivityEntryActions entry={ownerEntry} lang={lang} />
        </div>
      )}
    </>
  );
  // "Abrir" alone on a phone, where the row is narrow; the rest of the
  // words stay for a screen reader.
  const open = (
    <Link href={href} className={openClass} data-ui>
      {t.open}
      <span className="max-sm:sr-only">
        {tri(lang, " sessão", " session", " sesión")}
      </span>
      <ArrowRight size={13} aria-hidden />
    </Link>
  );

  const facts = (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
      {time ? (
        <span className="text-12 font-semibold text-fg tabular-nums">
          {time}
        </span>
      ) : ordinal ? (
        <span className="text-12 font-semibold text-dim">
          {tri(
            lang,
            `Sessão ${ordinal}`,
            `Session ${ordinal}`,
            `Sesión ${ordinal}`,
          )}
        </span>
      ) : null}
      {session.minutes ? (
        <span className={factClass}>
          <Clock3 size={12} aria-hidden />
          {playtime(session.minutes)}
        </span>
      ) : null}
      {ranged && session.ended_on && (
        <span className={factClass}>
          <CalendarRange size={12} aria-hidden />
          {tri(
            lang,
            `até ${calendarFormatter(lang, "dayMonth").format(calendarDay(session.ended_on))}`,
            `until ${calendarFormatter(lang, "dayMonth").format(calendarDay(session.ended_on))}`,
            `hasta el ${calendarFormatter(lang, "dayMonth").format(calendarDay(session.ended_on))}`,
          )}
        </span>
      )}
      {session.marks_start && (
        <span
          className={cn(
            markClass,
            "border-playing-border bg-playing-soft text-playing",
          )}
          data-milestone="start"
        >
          <Play size={10} fill="currentColor" aria-hidden />
          {tri(lang, "Começou", "Started", "Empezó")}
        </span>
      )}
      {session.marks_finish && (
        <span
          className={cn(
            markClass,
            "border-completed-border bg-completed-soft text-completed",
          )}
          data-milestone="finish"
        >
          <Flag size={10} fill="currentColor" aria-hidden />
          {tri(lang, "Terminou", "Finished", "Terminó")}
        </span>
      )}
      {session.visibility !== "PUBLIC" && (
        <span className={factClass}>
          <Mark size={12} aria-hidden />
          {visibilityLabel(session.visibility, lang)}
        </span>
      )}
      {still && (
        <span className="text-11 text-muted">
          {tri(lang, "Sem anotações", "No notes", "Sin notas")}
        </span>
      )}
      {still ? (
        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
          {reactions}
          {open}
        </div>
      ) : (
        open
      )}
    </div>
  );

  // The words and the session's own pictures, behind the session's cover
  // when it has one. ReviewMarkdownPreview is the feed's: the same Markdown
  // cut to a few lines with a fade.
  const words = note ? (
    <ReviewMarkdownPreview content={note} spoilers={false} lang={lang} />
  ) : null;
  let body: ReactNode = null;
  if (written && spoilers) {
    const inside = (
      <>
        {words}
        <SessionPictures
          images={images}
          href={href}
          veiled={false}
          lang={lang}
        />
      </>
    );
    body =
      sensitive && images.length ? (
        <SensitiveCover
          sensitive
          spoilers
          lang={lang}
          size="compact"
          className="mt-2.5"
        >
          {inside}
        </SensitiveCover>
      ) : (
        <SpoilerCover kind="session" lang={lang} className="mt-2.5">
          {inside}
        </SpoilerCover>
      );
  } else if (written)
    body = (
      <>
        {words}
        <SessionPictures
          images={images}
          href={href}
          veiled={sensitive}
          lang={lang}
        />
      </>
    );

  return (
    <article
      id={`session-${session.public_id}`}
      className={journeySessionClass}
      data-journey-session
    >
      {facts}
      {body}
      <SessionMoments
        moments={moments}
        total={sessionMomentTotal(moments, momentCount)}
        href={href}
        lang={lang}
      />
      {!still && (reaction || ownerEntry) && (
        <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-2">
          {reactions}
        </div>
      )}
    </article>
  );
}
