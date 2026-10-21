import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  CalendarRange,
  Check,
  Clock3,
  Gamepad2,
  Map,
  Plus,
  Star,
  X,
} from "lucide-react";
import type {
  DiaryRecord,
  JourneyOverview,
  JourneyResponse,
  JourneySessions,
} from "@/features/activity/content-types";
import type { SocialEntry } from "@/features/activity/types";
import { Avatar } from "@/components/shared/avatar";
import { ClipPlayMark } from "@/components/shared/clip-marks";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";
import {
  heroContentClass,
  heroFrameClass,
  heroStatLabelClass,
  heroStatValueClass,
  heroTitleClass,
  workspaceBodyClass,
} from "@/components/shared/workspace-hero";
import { buttonClass } from "@/components/ui/button";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { statusPillClass } from "@/components/ui/status-pill";
import { journeyStatusLabel } from "@/features/games/game-status";
import type { Copy } from "@/features/library/library-copies";
import { getMediaUrl } from "@/features/media/media-url";
import { playtime, playtimeHours } from "@/features/play/playtime";
import type { ProfileLevel } from "@/features/profile/profile-level";
import { ProfileLevelBadge } from "@/features/profile/components/profile-level-badge";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import { formatVerdict } from "@/features/reviews/review-rating";
import { isClip, screenshotPath } from "@/features/screenshots/screenshot-kind";
import type { Game } from "@/integrations/igdb/igdb";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { calendarFormatter } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import {
  journeyCoverClass,
  journeyHeroRowClass,
  journeyIdentityClass,
  journeyLayoutClass,
  journeyPeriodStatClass,
  journeyRailCardClass,
  journeyRailClass,
  journeyStatClass,
  journeyStatsClass,
} from "@/features/journal/journey-page-classes";
import {
  distinctPlayedDays,
  groupJourney,
  journeyIndex,
  journeyPeriodLabel,
  journeySpan,
  JOURNEY_PAGE_SIZE,
  type JourneySessionExtras,
} from "@/features/journal/journey-timeline";
import { JourneyDetails } from "./journey-details";
import { JourneyIndex } from "./journey-index";
import { JourneyPath } from "./journey-path";
import { JourneyShare } from "./journey-share";

type Status = NonNullable<JourneyOverview["status"]>;

/**
 * The run's state beside the word "Jornada", in the colours the profile's
 * runs list gives it: playing (and planned) in the playing colour, finished
 * in the finished one, paused or dropped quiet.
 */
function statusClass(status: Status) {
  return statusPillClass({
    className:
      status === "COMPLETED"
        ? "border-completed-border bg-completed-soft text-completed"
        : status === "PLAYING" || status === "PLANNED"
          ? "border-playing-border bg-playing-soft text-playing"
          : "border-line-strong bg-inset text-muted",
  });
}

export type JourneyPageProfile = {
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  verified: boolean;
};

/**
 * The journey's hero: the game's art behind it as a workspace's banner is,
 * the cover beside the words (the word "Jornada" and the run's state, the
 * title, the game, who it belongs to), what the run says about itself, the
 * owner's "Registrar sessão" and the share, and the counters in the frosted
 * block beside the words from 1024px.
 */
export function JourneyHero({
  journey,
  profile,
  standing,
  overview,
  game,
  gameName,
  copies,
  summary,
  isOwner,
  lang,
}: {
  journey: JourneyResponse["data"];
  profile: JourneyPageProfile;
  standing: ProfileLevel | null;
  overview: JourneyOverview | null;
  game: Game | null;
  gameName: string;
  copies: Copy[];
  summary: JourneySessions["summary"];
  isOwner: boolean;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const gameHref = `/${lang}/game/${journey.game_slug}`;
  const profileHref = `/${lang}/u/${profile.username}`;
  const status = overview?.status ?? null;
  const minutes = summary.reduce(
    (total, session) => total + (session.minutes ?? 0),
    0,
  );
  const days = distinctPlayedDays(summary);
  const span = journeySpan(summary);
  return (
    <header className={heroFrameClass} data-journey-hero>
      {game?.heroUrl && (
        <Image
          src={game.heroUrl}
          alt=""
          fill
          preload
          sizes="100vw"
          className="object-cover object-[center_32%] opacity-34 saturate-62"
        />
      )}
      {/* The scrims of every workspace's hero: from the bottom into the
          page, and from the left, where the words are. */}
      <span
        aria-hidden
        className="absolute inset-0 bg-linear-to-t from-canvas to-transparent to-72%"
      />
      <span
        aria-hidden
        className="absolute inset-0 bg-linear-to-r from-canvas/96 via-canvas/62 via-55% to-canvas/24"
      />
      <div className={heroContentClass}>
        <div className={journeyIdentityClass}>
          <Link
            href={gameHref}
            className={cn(
              journeyCoverClass,
              "transition-colors duration-(--motion-quick) hover:border-line-strong focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
            )}
            aria-label={gameName}
            data-ui
          >
            {game?.coverUrl ? (
              <Image
                src={game.coverUrl}
                alt=""
                fill
                preload
                sizes="(max-width: 620px) 88px, 120px"
                className="object-cover"
              />
            ) : (
              <Gamepad2 size={26} aria-hidden />
            )}
          </Link>
          <div className="min-w-0">
            <p className="m-0 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1">
              <span
                className={cn(eyebrowClass, "inline-flex items-center gap-1.5")}
              >
                <Map size={12} aria-hidden />
                {tri(lang, "Jornada", "Journey", "Recorrido")}
              </span>
              {status && (
                <span className={statusClass(status)} data-journey-status>
                  {journeyStatusLabel(status, lang)}
                </span>
              )}
            </p>
            <h1 className={cn(heroTitleClass, "mt-1.5")}>{journey.title}</h1>
            <Link
              href={gameHref}
              className="mt-1.5 inline-flex max-w-full min-w-0 items-center gap-1 rounded-4 text-13 font-semibold text-dim no-underline transition-colors duration-(--motion-quick) hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
              data-ui
            >
              <span className="truncate">{gameName}</span>
              <ArrowRight size={13} aria-hidden className="flex-none" />
            </Link>
            <div className="mt-3 flex min-w-0 items-center gap-2">
              {/* The picture and the name are one link; the picture is left
                  out of the keyboard's way, the name is the stop. On the
                  panel colour with the line around it, so a circle without
                  a picture still reads over the game's art. One line, the
                  name cut rather than the picture left on a line alone. */}
              <Link
                href={profileHref}
                className="flex-none rounded-full"
                tabIndex={-1}
                aria-hidden
              >
                <Avatar
                  person={profile}
                  size="sm"
                  eager
                  className="size-7 border border-line bg-panel text-11"
                />
              </Link>
              <Link
                href={profileHref}
                className="min-w-0 shrink truncate rounded-4 text-13 font-semibold text-fg no-underline hover:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
                data-ui
              >
                {profile.display_name || `@${profile.username}`}
              </Link>
              {(standing || profile.verified) && (
                <div className="flex flex-none items-center gap-2">
                  {standing && (
                    <ProfileLevelBadge lang={lang} standing={standing} />
                  )}
                  {profile.verified && (
                    <VerifiedBadge lang={lang} profileId={journey.profile_id} />
                  )}
                </div>
              )}
            </div>
          </div>
          {/* What the run says about itself, then the owner's actions:
              under the words from 621px, across the row on a phone. */}
          <div className={cn(journeyHeroRowClass, "empty:hidden")}>
            <JourneyDetails
              journeyId={journey.id}
              overview={overview}
              copies={copies}
              platforms={game?.platformList ?? []}
              game={{ id: journey.igdb_id, slug: journey.game_slug }}
              isOwner={isOwner}
              lang={lang}
            />
          </div>
          <div className={journeyHeroRowClass}>
            {isOwner && (
              /* Straight to the game page's log form with this journey
                 already chosen: continuing it is what somebody reading their
                 own journey most wants to do. */
              <Link
                href={`${gameHref}?session=1&journey=${journey.id}`}
                className={buttonClass({ tone: "primary", size: "md" })}
                data-ui
                data-journey-log
              >
                <Plus size={15} aria-hidden />
                {tri(
                  lang,
                  "Registrar sessão",
                  "Log a session",
                  "Registrar sesión",
                )}
              </Link>
            )}
            <JourneyShare
              title={`${journey.title} · ${gameName}`}
              text={tri(
                lang,
                `Jornada de ${gameName} por @${profile.username}`,
                `${gameName} journey by @${profile.username}`,
                `Recorrido de ${gameName} por @${profile.username}`,
              )}
              label={t.share}
              copiedLabel={t.linkCopied}
              lang={lang}
            />
          </div>
        </div>
        <dl className={journeyStatsClass} data-journey-stats>
          <div className={journeyStatClass}>
            <dt className={heroStatLabelClass}>
              <Gamepad2 size={12} aria-hidden />
              {t.sessions}
            </dt>
            <dd className={heroStatValueClass}>
              {summary.length.toLocaleString(lang)}
            </dd>
          </div>
          <div className={journeyStatClass}>
            <dt className={heroStatLabelClass}>
              <CalendarDays size={12} aria-hidden />
              {tri(lang, "Dias", "Days", "Días")}
            </dt>
            <dd className={heroStatValueClass}>
              {days ? days.toLocaleString(lang) : "-"}
            </dd>
          </div>
          <div className={journeyStatClass}>
            <dt className={heroStatLabelClass}>
              <Clock3 size={12} aria-hidden />
              {tri(lang, "Tempo", "Time", "Tiempo")}
            </dt>
            <dd className={heroStatValueClass}>
              {/* The headline form past a hundred hours, where the minutes
                  are noise and the sentence form outgrew its tile. */}
              {minutes
                ? minutes >= 6000
                  ? playtimeHours(minutes, lang)
                  : playtime(minutes)
                : "-"}
            </dd>
          </div>
          <div className={journeyPeriodStatClass}>
            <dt className={heroStatLabelClass}>
              <CalendarRange size={12} aria-hidden />
              {tri(lang, "Período", "Period", "Período")}
            </dt>
            {/* The span the sessions cover, first to last. The dates the
                run was declared to start and end on are its facts, under
                the byline, so a session logged outside them is not hidden
                by them, and neither is taken for the other. */}
            <dd className={cn(heroStatValueClass, "text-balance")}>
              {span ? journeyPeriodLabel(span, lang) : "-"}
            </dd>
          </div>
        </dl>
      </div>
    </header>
  );
}

/**
 * The run's first moments, in one row that slides sideways, beside how many
 * it has in all: the answer carries 24 and counts the rest, and a replica on
 * the build before the count says only what it carries.
 */
function JourneyMoments({
  shots,
  total,
  lang,
}: {
  shots: JourneyResponse["shots"];
  total?: number;
  lang: UiLang;
}) {
  return (
    <section
      className={journeyRailCardClass}
      aria-labelledby="journey-moments-title"
      data-journey-shots
    >
      <header className="mb-3 flex min-w-0 items-baseline justify-between gap-3">
        <h2 id="journey-moments-title" className={cn(eyebrowClass, "m-0")}>
          {tri(
            lang,
            "Momentos desta jornada",
            "Moments from this run",
            "Momentos de este recorrido",
          )}
        </h2>
        <span className="flex-none text-11 text-muted tabular-nums">
          {(total ?? shots.length).toLocaleString(lang)}
        </span>
      </header>
      <ul className="m-0 grid list-none auto-cols-[7.5rem] grid-flow-col gap-2 overflow-x-auto p-0 pb-1 [scrollbar-width:thin] sm:auto-cols-[8.5rem]">
        {shots.map((shot) => {
          // Covered when it is marked, as the galleries cover one.
          const veiled = shot.contains_spoilers || shot.sensitive;
          const clip = isClip(shot);
          return (
            <li key={shot.public_id}>
              <Link
                href={screenshotPath(lang, shot)}
                data-ui
                aria-label={
                  clip
                    ? tri(lang, "Abrir clip", "Open clip", "Abrir clip")
                    : tri(lang, "Abrir shot", "Open shot", "Abrir shot")
                }
                className="relative block aspect-video overflow-hidden rounded-8 border border-edge bg-page transition-colors duration-(--motion-quick) hover:border-brand focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright"
              >
                <Image
                  src={getMediaUrl(shot.image_url)}
                  alt=""
                  fill
                  sizes="136px"
                  className={cn("object-cover", veiled && veiledPictureClass)}
                />
                {veiled ? (
                  <SpoilerVeil lang={lang} sensitive={shot.sensitive} compact />
                ) : (
                  clip && <ClipPlayMark size="sm" />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The reviews that came out of the run, each with its verdict. */
function JourneyReviews({
  reviews,
  lang,
}: {
  reviews: JourneySessions["reviews"];
  lang: UiLang;
}) {
  const date = calendarFormatter(lang);
  return (
    <section className={journeyRailCardClass} data-journey-reviews>
      <h2 className={cn(eyebrowClass, "m-0")}>
        {tri(
          lang,
          "Avaliações vinculadas",
          "Linked reviews",
          "Reseñas vinculadas",
        )}
      </h2>
      <ul className="m-0 mt-3 grid list-none gap-1.5 p-0">
        {reviews.map((review) => {
          const score = formatVerdict(
            review.rating,
            review.rating_mode,
            review.recommended,
            lang,
          );
          return (
            <li key={review.public_id}>
              <Link
                href={`/${lang}/review/${review.public_id}`}
                data-ui
                className="flex min-w-0 items-center gap-3 rounded-9 border border-line bg-raised px-3 py-2.5 no-underline transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
              >
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <strong className="truncate text-12 font-semibold text-fg">
                    {review.title ||
                      tri(
                        lang,
                        "Avaliação da jornada",
                        "Journey review",
                        "Reseña del recorrido",
                      )}
                  </strong>
                  <small className="text-10 text-muted">
                    {date.format(new Date(review.created_at))}
                  </small>
                </span>
                {score && (
                  <span
                    className={cn(
                      "inline-flex flex-none items-center gap-1 text-11 font-semibold tabular-nums",
                      review.rating_mode === "recommend"
                        ? review.recommended
                          ? "text-success"
                          : "text-danger"
                        : "text-gold",
                    )}
                  >
                    {review.rating_mode === "recommend" ? (
                      review.recommended ? (
                        <Check size={12} aria-hidden />
                      ) : (
                        <X size={12} aria-hidden />
                      )
                    ) : (
                      <Star size={12} fill="currentColor" aria-hidden />
                    )}
                    {score}
                  </span>
                )}
                <ArrowRight
                  size={14}
                  aria-hidden
                  className="flex-none text-muted"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Under the hero: the path of sessions and, beside it from 1024px, the
 * rail (the run's moments, its reviews, and the index of its months, which
 * stays while the path scrolls). Below 1024px the index is a row over the
 * path and the rest follows it.
 */
export function JourneyBody({
  journey,
  sessions,
  shots,
  momentCount,
  page,
  viewerId,
  isOwner,
  ownerEntry,
  gameName,
  lang,
}: {
  journey: JourneyResponse["data"];
  sessions: JourneySessions & JourneySessionExtras;
  shots: JourneyResponse["shots"];
  /** How many moments the run has in all; `shots` is the first of them. */
  momentCount?: number;
  page: number;
  viewerId: string | null;
  isOwner: boolean;
  ownerEntry: (session: DiaryRecord) => SocialEntry | null;
  gameName: string;
  lang: UiLang;
}) {
  const summary = sessions.summary;
  const reviews = sessions.reviews ?? [];
  const index = journeyIndex(summary);
  const monthCount = index.reduce((sum, year) => sum + year.months.length, 0);
  const showIndex = monthCount > 1;
  const pageCount = Math.max(1, Math.ceil(summary.length / JOURNEY_PAGE_SIZE));
  const base = `/${lang}/journal/${journey.public_id}`;
  const pageHref = (next: number) =>
    next === 1 ? base : `${base}?page=${next}`;
  // The session just before this page, so a pause across the boundary is
  // still told on this side of it.
  const before =
    page > 1 ? (summary[(page - 1) * JOURNEY_PAGE_SIZE - 1] ?? null) : null;
  const months = groupJourney(sessions.data, before);
  const asides = shots.length > 0 || reviews.length > 0;
  const rail = showIndex || asides;
  return (
    <div className={workspaceBodyClass}>
      <div className={journeyLayoutClass(rail)}>
        <JourneyPath
          months={months}
          index={index}
          showIndex={showIndex}
          monthHref={(month) =>
            month.page === page
              ? `#month-${month.key}`
              : `${pageHref(month.page)}#month-${month.key}`
          }
          total={summary.length}
          page={page}
          pageCount={pageCount}
          pageHref={pageHref}
          isOwner={isOwner}
          parts={{
            images: sessions.images ?? {},
            moments: sessions.moments,
            momentCounts: sessions.moment_counts,
            reactions: sessions.reactions,
            viewerId,
            ownerEntry,
            gameName,
            lang,
          }}
        />
        {rail && (
          <aside
            className={cn(journeyRailClass, !asides && "max-lg:hidden")}
            data-journey-rail
          >
            {shots.length > 0 && (
              <JourneyMoments shots={shots} total={momentCount} lang={lang} />
            )}
            {reviews.length > 0 && (
              <JourneyReviews reviews={reviews} lang={lang} />
            )}
            {showIndex && (
              <JourneyIndex
                years={index}
                hrefFor={(month) =>
                  month.page === page
                    ? `#month-${month.key}`
                    : `${pageHref(month.page)}#month-${month.key}`
                }
                lang={lang}
                variant="rail"
              />
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
