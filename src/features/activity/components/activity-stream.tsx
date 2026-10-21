import type { SocialEntry } from "@/features/activity/types";
import { getMediaUrl } from "@/features/media/media-url";
import Image from "next/image";
import { avatarInitial } from "@/features/profile/avatar";

import { calendarDate } from "@/shared/utils/dates";

import { formatRating } from "@/features/reviews/review-rating";
import Link from "next/link";
import {
  CalendarDays,
  Check,
  Clock3,
  Flag,
  Map,
  NotebookPen,
  Play,
  Star,
  Trophy,
  X,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";

import { formatEntryTime } from "@/features/journal/journal-entry";
import { RelativeTime } from "@/components/shared/relative-time";
import { JournalGallery } from "@/features/journal/components/journal-gallery";
import { ActivityEntryActions } from "./activity-entry-actions";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { ReportAction } from "@/features/moderation/components/report-action";
import { LikeButton } from "@/components/shared/like-button";
import { CommentButton } from "@/components/shared/reactions";
import { ReviewMarkdownPreview } from "@/features/reviews/components/review-markdown-preview";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import { ShelfCarousel } from "@/components/shared/shelf-carousel";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  StreamLevelBadge,
  StreamLevelProvider,
} from "@/features/profile/components/stream-levels";
import { SensitiveCover } from "@/components/shared/sensitive-cover";
import { ScreenshotLightbox } from "@/features/screenshots/components/screenshot-lightbox";
import { screenshotPath } from "@/features/screenshots/screenshot-kind";
import { SpoilerCover } from "@/components/shared/spoiler-cover";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";
import { streamColumns } from "@/features/activity/stream-columns";
import {
  streamColumnClass,
  streamColumnsClass,
  streamFrameClass,
  streamGapClass,
} from "@/features/activity/stream-classes";

/**
 * A session's note and pictures. Marked as a spoiler, both wait behind one
 * cover rather than a cover each; when its pictures are also sensitive, the
 * sensitive cover is that one cover (saying the spoilers too), so the reader
 * is asked once.
 */
function DiaryEntryBody({ entry, lang }: { entry: SocialEntry; lang: UiLang }) {
  const images = entry.images ?? [];
  // Same restricted markdown as a review body, so an image or link in a
  // journal note renders instead of showing as raw text.
  const note = entry.content ? (
    <ReviewMarkdownPreview
      content={entry.content}
      spoilers={false}
      lang={lang}
    />
  ) : null;
  if (!entry.spoilers)
    return (
      <>
        {note}
        <JournalGallery
          images={images}
          lang={lang}
          sensitive={Boolean(entry.sensitive)}
          className="activity-journal-gallery"
        />
      </>
    );
  if (!note && !images.length) return null;
  const gallery = (
    <JournalGallery
      images={images}
      lang={lang}
      className="activity-journal-gallery"
    />
  );
  return entry.sensitive && images.length ? (
    <SensitiveCover sensitive spoilers lang={lang}>
      {note}
      {gallery}
    </SensitiveCover>
  ) : (
    <SpoilerCover kind="session" lang={lang}>
      {note}
      {gallery}
    </SpoilerCover>
  );
}

export function ActivityStream({
  entries,
  lang,
  viewerId,
  display = "timeline",
  carousel,
  tight = false,
  onEntryRemoved,
}: {
  entries: SocialEntry[];
  lang: UiLang;
  viewerId?: string | null;
  display?: "timeline" | "archive";
  carousel?: { label: string; autoPlay?: boolean; className?: string };
  /** Cards 10px apart, as the home's latest logs sit, rather than 12 or 16. */
  tight?: boolean;
  /**
   * For an owner that fetched these itself, so a deleted post leaves the
   * screen.
   *
   * Both removal controls asked the router to refresh, which redraws the
   * server components of the current route and nothing else. Where the feed
   * is a server component that is the whole story, but the home feed and the
   * search results fetch their own entries and hold them in state: the post
   * came back from the database gone and stayed on the page until a reload.
   *
   * Left undefined by a server caller, which is also what lets one exist: a
   * function cannot be handed from a server component to a client one.
   */
  onEntryRemoved?: (id: string) => void;
}) {
  const t = uiText(lang);
  if (!entries.length)
    return (
      <EmptyState
        icon={NotebookPen}
        title={tri(
          lang,
          "Nada registrado ainda",
          "Nothing logged yet",
          "Nada registrado todavía",
        )}
        lead={tri(
          lang,
          "Avaliações e sessões públicas aparecerão aqui.",
          "Public reviews and sessions will appear here.",
          "Las reseñas y sesiones públicas aparecerán aquí.",
        )}
      />
    );
  // Two columns where the stream has room for them and more than one post
  // to put there; the archive is a plain list.
  const twoColumns = display === "timeline" && !carousel && entries.length > 1;
  const items = entries.map((entry, index) => {
    // A clip is a screenshot entry whose kind says so; a missing kind (an
    // answer from a replica on the build before clips) is a shot.
    const clip = entry.kind === "screenshot" && entry.mediaKind === "clip";
    // Where this post lives on its own, which is where its conversation is.
    // A diary entry without a public id has no page yet, so it gets no link
    // rather than a broken one.
    const detailHref =
      entry.kind === "review"
        ? `/${lang}/review/${entry.publicId ?? entry.id}`
        : entry.kind === "screenshot"
          ? screenshotPath(lang, {
              public_id: entry.publicId ?? entry.id,
              kind: entry.mediaKind,
            })
          : entry.publicId
            ? `/${lang}/entry/${entry.publicId}`
            : null;
    // What the like and the comment are about, for their names.
    const subject = {
      kind:
        entry.kind === "review"
          ? "review"
          : entry.kind === "diary"
            ? "session"
            : clip
              ? "clip"
              : "shot",
      name: entry.game?.name ?? slugTitle(entry.gameSlug),
    } as const;
    return (
      // A plain wrapper: entries are part of the feed's first paint, and a
      // page never fades in (the owner's rule, 2026-10-14). In two columns
      // it carries the post's place in the feed, where one column puts it
      // back (below). The card is as tall as what it holds, its footer
      // right under the post: it was stretched to the row's taller card,
      // with the space left over above the footer.
      <div
        key={`${entry.kind}-${entry.id}`}
        style={twoColumns ? { order: index } : undefined}
      >
        <article
          className="activity-entry"
          data-kind={entry.kind}
          data-context-kind={entry.kind}
          data-context-href={detailHref ?? undefined}
          data-context-title={entry.title || entry.game?.name || entry.gameSlug}
        >
          {/* The cover is decorative, so the link had nothing to announce: a
            reader met twelve "link" with no name on the home page alone. The
            game's name is what this goes to, so it is what the link is
            called. */}
          <Link
            prefetch={false}
            className="activity-cover"
            href={`/${lang}/game/${entry.gameSlug}`}
            aria-label={entry.game?.name ?? slugTitle(entry.gameSlug)}
          >
            {entry.game && (
              <Image src={entry.game.coverUrl} alt="" fill sizes="72px" />
            )}
          </Link>
          <div className="activity-body">
            <header>
              <div className="activity-user">
                {/* Named for the same reason the cover above is: an avatar with
                  empty alt text leaves the link with nothing to announce, and
                  the name beside it belongs to a second link a reader reaches
                  separately. */}
                <Link
                  prefetch={false}
                  href={`/${lang}/u/${entry.profile.username}`}
                  className="activity-avatar"
                  aria-label={
                    entry.profile.display_name || `@${entry.profile.username}`
                  }
                >
                  {entry.profile.avatar_url ? (
                    <Image
                      src={getMediaUrl(entry.profile.avatar_url)}
                      alt=""
                      fill
                      sizes="32px"
                      unoptimized
                    />
                  ) : (
                    avatarInitial(entry.profile)
                  )}
                </Link>
                {/* min-w-0: a flex item will not shrink below its content
                    otherwise, and a long display name pushed the page
                    sideways on a phone instead of truncating. */}
                <span className="min-w-0">
                  <strong>
                    <Link
                      prefetch={false}
                      href={`/${lang}/u/${entry.profile.username}`}
                    >
                      {entry.profile.display_name ||
                        `@${entry.profile.username}`}
                    </Link>
                    <StreamLevelBadge profileId={entry.profileId} lang={lang} />
                    {entry.profile.verified && (
                      <VerifiedBadge lang={lang} profileId={entry.profileId} />
                    )}
                  </strong>
                  {/* Classed so the mobile rule can hide the link itself. It
                    used to hide only the `<small>` inside, which left an empty
                    anchor still in the tab order: a keyboard landed on a link
                    with nothing to announce and nothing to see. */}
                  <Link
                    prefetch={false}
                    className="activity-handle"
                    data-context-link
                    href={`/${lang}/u/${entry.profile.username}`}
                  >
                    <small>@{entry.profile.username}</small>
                  </Link>
                </span>
              </div>
              <RelativeTime value={entry.createdAt} lang={lang}>
                {entry.updatedAt &&
                  new Date(entry.updatedAt).getTime() -
                    new Date(entry.createdAt).getTime() >
                    1000 && (
                    <small className="activity-edited">
                      {" "}
                      · {tri(lang, "editada", "edited", "editada")}
                    </small>
                  )}
              </RelativeTime>
            </header>
            <p className="activity-verb">
              {entry.kind === "review"
                ? tri(lang, "avaliou", "reviewed", "reseñó")
                : entry.kind === "screenshot"
                  ? clip
                    ? tri(
                        lang,
                        "compartilhou um clip de",
                        "shared a clip from",
                        "compartió un clip de",
                      )
                    : tri(
                        lang,
                        "compartilhou um shot de",
                        "shared a shot from",
                        "compartió un shot de",
                      )
                  : entry.endedOn
                    ? tri(
                        lang,
                        "registrou uma jornada em",
                        "logged a journey in",
                        "registró un recorrido en",
                      )
                    : tri(
                        lang,
                        "registrou uma sessão de",
                        "logged a session of",
                        "registró una sesión de",
                      )}{" "}
              <Link prefetch={false} href={`/${lang}/game/${entry.gameSlug}`}>
                {entry.game?.name ?? slugTitle(entry.gameSlug)}
              </Link>
            </p>
            {entry.kind === "screenshot" && entry.imageUrl && (
              // One ask: a sensitive item's cover says its spoilers too, and
              // the picture inside it is not veiled again. A clip is its
              // poster here, with the play mark and its length; the viewer
              // plays it.
              <SensitiveCover
                sensitive={Boolean(entry.sensitive)}
                spoilers={entry.spoilers}
                lang={lang}
              >
                <ScreenshotLightbox
                  id={entry.publicId ?? entry.id}
                  url={getMediaUrl(entry.imageUrl)}
                  // The card draws the capture's small WebP when it has one;
                  // the viewer opens the whole picture.
                  thumbnail={
                    entry.thumbnailUrl &&
                    entry.thumbnailWidth &&
                    entry.thumbnailHeight
                      ? {
                          url: getMediaUrl(entry.thumbnailUrl),
                          width: entry.thumbnailWidth,
                          height: entry.thumbnailHeight,
                        }
                      : null
                  }
                  width={entry.imageWidth ?? 1280}
                  height={entry.imageHeight ?? 720}
                  spoilers={entry.spoilers && !entry.sensitive}
                  alt={entry.game?.name ?? slugTitle(entry.gameSlug)}
                  video={
                    clip && entry.videoUrl
                      ? {
                          url: getMediaUrl(entry.videoUrl),
                          durationMs: entry.durationMs,
                        }
                      : null
                  }
                  lang={lang}
                />
              </SensitiveCover>
            )}
            {entry.kind === "review" && typeof entry.rating === "number" && (
              <div
                className="activity-rating"
                aria-label={formatRating(entry.rating, entry.ratingMode, lang)}
              >
                {entry.ratingMode === "recommend" ? (
                  entry.recommended ? (
                    <Check size={14} />
                  ) : (
                    <X size={14} />
                  )
                ) : (
                  <Star size={14} fill="currentColor" />
                )}{" "}
                {entry.ratingMode === "recommend"
                  ? entry.recommended
                    ? t.recommended
                    : t.notRecommended
                  : formatRating(entry.rating, entry.ratingMode, lang)}
              </div>
            )}
            {entry.kind === "review" && entry.title && (
              <h3 className="activity-review-title">
                <Link
                  prefetch={false}
                  href={`/${lang}/review/${entry.publicId ?? entry.id}`}
                >
                  {entry.title}
                </Link>
              </h3>
            )}
            {entry.kind === "review" &&
              (entry.mastered ||
                entry.replay ||
                entry.platform ||
                entry.journeyTitle) && (
                <div className="activity-meta activity-review-meta">
                  {entry.mastered && (
                    <span>
                      <Trophy size={13} />{" "}
                      {tri(lang, "Platinado", "Mastered", "Platinado")}
                    </span>
                  )}
                  {entry.replay && <span>{t.replay}</span>}
                  {entry.platform && <span>{entry.platform}</span>}
                  {entry.journeyTitle && entry.journeyPublicId && (
                    <Link
                      prefetch={false}
                      className="activity-journey-button"
                      href={`/${lang}/journal/${entry.journeyPublicId}`}
                    >
                      <Map size={13} />
                      {entry.journeyTitle}
                    </Link>
                  )}
                </div>
              )}
            {entry.kind === "diary" && (
              <div className="activity-meta">
                <span>
                  <CalendarDays size={13} />{" "}
                  {entry.playedOn
                    ? entry.endedOn
                      ? `${calendarDate(entry.playedOn, lang)} – ${calendarDate(entry.endedOn, lang)}`
                      : calendarDate(entry.playedOn, lang)
                    : "-"}
                </span>
                {entry.startedAt && (
                  <span>
                    <Clock3 size={13} />{" "}
                    {formatEntryTime(entry.startedAt, lang)}
                  </span>
                )}
                {entry.minutes ? (
                  <span>
                    <Clock3 size={13} /> {entry.minutes} min
                  </span>
                ) : null}
                {entry.marksStart && (
                  <span
                    className="journey-milestone-badge"
                    data-milestone="start"
                  >
                    <Play size={12} fill="currentColor" />{" "}
                    {tri(lang, "Começou", "Started", "Empezó")}
                  </span>
                )}
                {entry.marksFinish && (
                  <span
                    className="journey-milestone-badge"
                    data-milestone="finish"
                  >
                    <Flag size={12} fill="currentColor" />{" "}
                    {tri(lang, "Terminou", "Finished", "Terminó")}
                  </span>
                )}
                {entry.journeyTitle && entry.journeyPublicId && (
                  <Link
                    prefetch={false}
                    className="activity-journey-button"
                    href={`/${lang}/journal/${entry.journeyPublicId}`}
                  >
                    <Map size={13} />
                    {entry.journeyTitle}
                  </Link>
                )}
              </div>
            )}
            {entry.content && entry.kind === "review" && (
              <ReviewMarkdownPreview
                content={entry.content}
                spoilers={entry.spoilers}
                lang={lang}
              />
            )}
            {entry.kind === "diary" && (
              <DiaryEntryBody entry={entry} lang={lang} />
            )}
            {entry.kind === "review" &&
              entry.aspects &&
              entry.aspects.length > 0 && (
                <dl className="activity-aspects">
                  {entry.aspects.map((aspect) => (
                    <div key={aspect.label}>
                      <dt>{aspect.label}</dt>
                      <dd>{aspect.rating}</dd>
                    </div>
                  ))}
                </dl>
              )}
          </div>
          {/* Across the whole card, from the cover's edge, rather than in
              the text column: there it had a cover's width less room, and
              the author's controls fell to a second row. */}
          <div className="activity-entry-footer">
            {/* The site's like and comment buttons (`reaction-classes.ts`),
                the same pair every card and page draws, named for what they
                are about.

                The conversation, said out loud. This footer offered a like
                and a link to read the rest, and nothing that suggested a
                post could be replied to at all, so liking cost one click and
                commenting cost noticing a link, leaving the page and finding
                a box. The site had forty-three likes and six comments, which
                is what that asymmetry predicts rather than what people want.

                A count when there is one, an invitation when there is not:
                "0 comentários" is a discouragement printed on every card. */}
            <LikeButton
              contentType={entry.kind}
              contentId={entry.id}
              count={entry.likes ?? 0}
              liked={Boolean(entry.likedByViewer)}
              // A caller that does not say who is reading leaves it to the
              // site's frame, which knows.
              canLike={viewerId ? true : undefined}
              lang={lang}
              subject={subject}
            />
            {detailHref && (
              <CommentButton
                href={detailHref}
                count={entry.comments ?? 0}
                subject={subject}
                lang={lang}
              />
            )}
            {entry.kind === "review" && (
              <Link
                prefetch={false}
                className="activity-read-more"
                href={`/${lang}/review/${entry.publicId ?? entry.id}`}
              >
                {/* Named like its neighbours ("Ver sessão", "Ver shot").
                    "completa" cost the width a phone needed for the report
                    flag, which then wrapped onto a row of its own. */}
                {tri(lang, "Ver avaliação", "View review", "Ver reseña")}
              </Link>
            )}
            {entry.kind === "screenshot" && detailHref && (
              <Link
                prefetch={false}
                className="activity-read-more"
                href={detailHref}
              >
                {clip
                  ? tri(lang, "Ver clip", "View clip", "Ver clip")
                  : tri(lang, "Ver shot", "View shot", "Ver shot")}
              </Link>
            )}
            {entry.kind === "diary" && entry.publicId && (
              <Link
                prefetch={false}
                className="activity-read-more"
                href={`/${lang}/entry/${entry.publicId}`}
              >
                {tri(lang, "Ver sessão", "View session", "Ver sesión")}
              </Link>
            )}
            {/* Somebody else's review or session, reported from the card
                that shows it rather than only from its own page. */}
            {(entry.kind === "review" || entry.kind === "diary") &&
              entry.profile.username && (
                <ReportAction
                  kind={entry.kind === "review" ? "REVIEW" : "DIARY"}
                  id={entry.id}
                  username={entry.profile.username}
                  authorId={entry.profileId}
                  lang={lang}
                  compact
                />
              )}
            {/* Your own post, wherever it is shown. A shot used to be
                  the exception here, so the only way to take one down was to
                  open its page and find the menu; everything of yours now
                  carries the same two controls in the same place. */}
            {/* The author's and staff's controls, after a divider on the
                  same row as everyone's, rather than a second row of their
                  own that doubled the footer for two buttons. */}
            <span className="activity-entry-tools">
              {viewerId === entry.profileId && (
                <ActivityEntryActions
                  entry={entry}
                  lang={lang}
                  onRemoved={
                    onEntryRemoved ? () => onEntryRemoved(entry.id) : undefined
                  }
                />
              )}
              {/* Somebody else's, read by staff. The control decides for
                  itself whether to appear, so every feed that draws a post
                  draws the removal with it rather than each page remembering
                  to pass a flag down to the card. */}
              <StaffRemove
                kind={
                  entry.kind === "review"
                    ? "REVIEW"
                    : entry.kind === "diary"
                      ? "DIARY"
                      : "SCREENSHOT"
                }
                id={entry.id}
                lang={lang}
                authorId={entry.profileId}
                onRemoved={
                  onEntryRemoved ? () => onEntryRemoved(entry.id) : undefined
                }
                compact
              />
            </span>
          </div>
        </article>
      </div>
    );
  });
  // One request for every author in the stream, wrapped around whichever
  // container the caller asked for.
  const authorIds = entries.map((entry) => entry.profileId);
  if (carousel)
    return (
      <StreamLevelProvider profileIds={authorIds}>
        <ShelfCarousel
          label={carousel.label}
          lang={lang}
          autoPlay={carousel.autoPlay}
          className={carousel.className ?? ""}
        >
          {items}
        </ShelfCarousel>
      </StreamLevelProvider>
    );
  // `.activity-stream` stays as the specs' hook; the archive's look is in
  // reviews/styles/workspace.css.
  const streamClass = cn("activity-stream grid", streamGapClass(tight));
  if (!twoColumns)
    return (
      <StreamLevelProvider profileIds={authorIds}>
        <div className={streamClass} data-display={display}>
          {items}
        </div>
      </StreamLevelProvider>
    );
  // Two columns once the stream is 856px wide (stream-classes.ts), each
  // stacking its posts at their own height (stream-columns.ts). Narrower,
  // the columns step aside (`contents`) and `order` draws the posts in the
  // feed's order again.
  // The keyboard and a screen reader follow the markup, the left column's
  // posts and then the right's, at every width: `reading-flow` would fix
  // that in Chromium, but it does not look inside a `contents` box.
  return (
    <StreamLevelProvider profileIds={authorIds}>
      <div className={streamFrameClass}>
        <div
          className={cn(streamClass, streamColumnsClass)}
          data-display={display}
        >
          {streamColumns(entries).map((column, side) => (
            <div
              key={side}
              className={streamColumnClass}
              data-stream-column={side ? "right" : "left"}
            >
              {column.map((index) => items[index])}
            </div>
          ))}
        </div>
      </div>
    </StreamLevelProvider>
  );
}
