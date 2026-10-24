"use client";
import { getMediaUrl } from "@/features/media/media-url";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ListPreviewCard } from "@/features/lists/components/list-preview-card";
import type { SocialEntry } from "@/features/activity/types";
import { SafeImage } from "@/features/media/components/safe-image";
import { ClipDuration } from "@/components/shared/clip-marks";
import { ClipHoverPreview } from "@/features/screenshots/components/clip-preview";
import { shotNoteFlowClass } from "@/features/screenshots/screenshot-classes";
import { useDescriptionRenderer } from "@/features/screenshots/use-description-renderer";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import { LoadError } from "@/components/ui/load-error";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { RelativeTime } from "@/components/shared/relative-time";
import { RichText } from "@/components/shared/rich-text/lazy-rich-text";
import {
  CardFacts,
  cardFactTimeClass,
  cardNoteClass,
  cardPictureSpaceClass,
  cardTitleLinkClass,
} from "@/components/shared/card-caption";
import { Reactions } from "@/components/shared/reactions";
import type { ListPreview } from "@/features/lists/lists-types";
import { ReviewPreviewCard } from "@/features/reviews/components/review-preview-card";
import {
  FEATURED_REVIEWS_PATH,
  pickFeaturedReviews,
} from "@/features/home/featured-reviews";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { useApi } from "@/shared/hooks/use-api";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";
import {
  HIGHLIGHT_LIST_ROW,
  HighlightListsSkeleton,
} from "./highlight-lists-skeleton";
import {
  HIGHLIGHT_SHOT_TILE,
  HighlightShotsSkeleton,
  highlightShotGridClass,
} from "./highlight-shots-skeleton";
import {
  HIGHLIGHT_REVIEW_ROW,
  HighlightReviewsSkeleton,
} from "./highlight-reviews-skeleton";
import { homeSectionLinkClass, homeSectionRowClass } from "./home-ui";

/**
 * What the community made, at the top of the home: the popular lists and,
 * under them, the featured reviews, in a column beside the community
 * gallery. One column under 1101px, in that order.
 *
 * The owner (2026-10-20): "essa parte na home que ta meio vazia, bora
 * enriquecer mais". The lists were one row of three cards beside a gallery
 * of two rows, so the half under the lists was empty; the reviews are the
 * second row, the same cards' frame and caption (`ReviewPreviewCard`), and
 * the site's most written thing, which the home only showed further down,
 * four at a time as they arrive. These are not those four
 * (`pickFeaturedReviews`).
 */
export function CommunityHighlights({ lang }: { lang: UiLang }) {
  const t = uiText(lang);
  const popular = useApi<{ data: ListPreview[] }>(
    "/search/lists?kind=ALL&sort=likes&limit=3",
  );
  const featured = useApi<{ data: SocialEntry[] }>(FEATURED_REVIEWS_PATH);
  const gallery = useApi<{ data: SocialEntry[] }>(
    // Six for four slots: the spoilers and sensitive ones are dropped below,
    // and asking for eight hydrated eight games from the catalogue to draw
    // four pictures.
    "/activity?kinds=screenshot&spoilers=hide&limit=6",
  );
  const lists = popular.payload?.data ?? [];
  const reviews = pickFeaturedReviews(featured.payload?.data ?? []);
  const shots = (gallery.payload?.data ?? [])
    .filter((entry) => entry.imageUrl && !entry.spoilers && !entry.sensitive)
    .slice(0, 4);
  // The words under the pictures are drawn by the descriptions' renderer,
  // asked for beside the gallery's read; the gallery keeps its placeholder
  // until both are here.
  const texts = useDescriptionRenderer();
  const shotsWaiting =
    gallery.loading ||
    (texts === "loading" && shots.some((shot) => shot.content?.trim()));
  // Each part while it waits, when it failed (with its retry) and when it
  // has something to show; none of them when it came back empty.
  const showLists =
    popular.loading || Boolean(popular.error) || lists.length > 0;
  const showReviews =
    featured.loading || Boolean(featured.error) || reviews.length > 0;
  const showShots =
    gallery.loading || Boolean(gallery.error) || shots.length > 0;

  if (!showLists && !showReviews && !showShots) return null;

  return (
    <div
      className="home-community-highlights"
      data-single={
        !showLists && !showReviews ? "shots" : !showShots ? "lists" : undefined
      }
    >
      {/* One column for the lists and the reviews, the cell beside the
          gallery (`.home-highlight-lists`: its padding, its edge and its
          canvas), the two sections 28px apart; the lists' row keeps room
          for two lines of a name, so a row of short names reads further
          from the next title than that. */}
      {(showLists || showReviews) && (
        <div className="home-highlight-lists flex flex-col gap-7">
          {showLists && (
            <section
              className="min-w-0"
              aria-labelledby="home-popular-lists-title"
            >
              <div className={homeSectionRowClass}>
                <h2 id="home-popular-lists-title" className={sectionTitleClass}>
                  {tri(
                    lang,
                    "Listas populares",
                    "Popular lists",
                    "Listas populares",
                  )}
                </h2>
                {/* `home-highlight-links` is a hook for the discovery spec. */}
                <nav
                  className="home-highlight-links flex flex-none items-center gap-3"
                  aria-label={tri(
                    lang,
                    "Explorar listas",
                    "Explore lists",
                    "Explorar listas",
                  )}
                >
                  <Link
                    href={`/${lang}/search?scope=lists`}
                    className={homeSectionLinkClass}
                    data-ui
                  >
                    {t.lists}
                  </Link>
                  <Link
                    href={`/${lang}/search?scope=tierlists`}
                    className={homeSectionLinkClass}
                    data-ui
                  >
                    Tierlists <ArrowRight size={14} aria-hidden />
                  </Link>
                </nav>
              </div>
              {popular.loading ? (
                <HighlightListsSkeleton />
              ) : popular.error ? (
                <LoadError lang={lang} onRetry={popular.reload} />
              ) : (
                // As tall as the tallest card whatever the lists are, so the
                // gallery and the reviews under it land where they waited;
                // the box around the row is what its minimum measures the
                // cards' width by. Each card is as tall as its own content, at
                // the top of the row: stretched to the row, the room under a
                // short card was part of its link (the link's layer covers the
                // whole card).
                <div className="@container">
                  <div
                    className={cn(
                      "home-highlight-list-grid *:self-start",
                      HIGHLIGHT_LIST_ROW,
                    )}
                  >
                    {/* Names of two lines at most, and as few as the name
                        needs. It used to reserve both whatever the name was,
                        which left a card called "all game come" with an empty
                        line between it and its author: the name and who made it
                        read as one thing, and a blank line is what takes that
                        apart. */}
                    {lists.map((list) => (
                      <ListPreviewCard
                        key={list.id}
                        list={list}
                        covers={list.covers}
                        tierRows={list.tierRows}
                        lang={lang}
                        likes={list.likes}
                        likedByViewer={list.likedByViewer}
                        comments={list.comments}
                        nameLines={2}
                      />
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
          {showReviews && (
            <section
              className="min-w-0"
              aria-labelledby="home-featured-reviews-title"
            >
              <div className={homeSectionRowClass}>
                <h2
                  id="home-featured-reviews-title"
                  className={sectionTitleClass}
                >
                  {tri(
                    lang,
                    "Avaliações em destaque",
                    "Featured reviews",
                    "Reseñas destacadas",
                  )}
                </h2>
                <Link
                  href={`/${lang}/search?scope=reviews`}
                  className={homeSectionLinkClass}
                  data-ui
                >
                  {tri(lang, "Ver todas", "See all", "Ver todas")}
                  <ArrowRight size={14} aria-hidden />
                </Link>
              </div>
              {featured.loading ? (
                <HighlightReviewsSkeleton />
              ) : featured.error ? (
                <LoadError lang={lang} onRetry={featured.reload} />
              ) : (
                // The lists' grid and box, with a review card's room at its
                // tallest (HIGHLIGHT_REVIEW_ROW), each card at its own height
                // at the top of the row, as the lists' are.
                <div className="@container">
                  <div
                    className={cn(
                      "home-highlight-list-grid *:self-start",
                      HIGHLIGHT_REVIEW_ROW,
                    )}
                  >
                    {reviews.map((review) => (
                      <ReviewPreviewCard
                        key={review.id}
                        review={review}
                        lang={lang}
                      />
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {showShots && (
        <section
          className="home-highlight-shots"
          aria-labelledby="home-gallery-title"
        >
          <div className={homeSectionRowClass}>
            <h2 id="home-gallery-title" className={sectionTitleClass}>
              {tri(
                lang,
                "Galeria da comunidade",
                "Community gallery",
                "Galería de la comunidad",
              )}
            </h2>
          </div>
          {shotsWaiting ? (
            <HighlightShotsSkeleton />
          ) : gallery.error ? (
            <LoadError lang={lang} onRetry={gallery.reload} />
          ) : (
            // The room of the tiles at their tallest, whatever the shots
            // are (highlightShotGridClass), so the reviews under the band
            // land where they waited.
            <div className={highlightShotGridClass(shots.length)}>
              {shots.map((shot, index) => {
                // A clip is drawn by its poster (its `imageUrl`) with the
                // play mark and its length, plays silently under the pointer
                // as the gallery's tiles do, and with its sound on its own
                // page: the home never starts a video by itself. The
                // spoilers and the sensitive ones are not here at all.
                const clip = shot.mediaKind === "clip";
                const href = `/${lang}/${clip ? "clip" : "shot"}/${shot.publicId ?? shot.id}`;
                const game = shot.game?.name ?? slugTitle(shot.gameSlug);
                // Under the picture, the list cards' caption
                // (`card-caption.tsx`): the game, who posted it, when and
                // how it was received, then its words. The
                // `home-highlight-shot-*` classes stay as the specs' hooks.
                return (
                  <div
                    key={shot.id}
                    className={HIGHLIGHT_SHOT_TILE}
                    data-context-kind="screenshot"
                    data-context-title={game}
                  >
                    <Link
                      prefetch={false}
                      className={cn(
                        "home-highlight-shot-image",
                        cardPictureSpaceClass,
                      )}
                      data-context-link
                      href={href}
                      aria-label={
                        clip
                          ? tri(
                              lang,
                              `Abrir clip de ${game}`,
                              `Open clip from ${game}`,
                              `Abrir clip de ${game}`,
                            )
                          : tri(
                              lang,
                              `Abrir shot de ${game}`,
                              `Open shot from ${game}`,
                              `Abrir shot de ${game}`,
                            )
                      }
                    >
                      <SafeImage
                        // The shot's (or the clip poster's) small WebP when it
                        // has one, falling back to the whole picture, and to
                        // the game's cover when there is no small one to fall
                        // back from.
                        src={getMediaUrl(shot.thumbnailUrl || shot.imageUrl)!}
                        fallbackSrc={
                          shot.thumbnailUrl
                            ? getMediaUrl(shot.imageUrl)
                            : shot.game?.coverUrl
                        }
                        // The description's words, read on the server: never
                        // its Markdown markers (an answer without them, from
                        // a replica on the build before, gives the game).
                        alt={
                          shot.contentText || shot.game?.name || shot.gameSlug
                        }
                        fill
                        sizes="(max-width: 620px) 45vw, (max-width: 1200px) 19vw, 240px"
                        loading={index < 2 ? "eager" : "lazy"}
                        unoptimized
                      />
                      {clip && (
                        <>
                          <ClipHoverPreview src={getMediaUrl(shot.videoUrl)} />
                          <ClipDuration ms={shot.durationMs} lang={lang} />
                        </>
                      )}
                    </Link>
                    <Link
                      prefetch={false}
                      className={cn(
                        "home-highlight-shot-game",
                        cardTitleLinkClass,
                      )}
                      data-context-link
                      data-ui
                      href={`/${lang}/game/${shot.gameSlug}`}
                    >
                      {game}
                    </Link>
                    {/* The same byline the list cards use, class and all: one
                      way of naming a person, wherever they are named. */}
                    <Link
                      prefetch={false}
                      className="list-preview-owner home-highlight-shot-author"
                      href={`/${lang}/u/${shot.profile.username}`}
                    >
                      <span className="list-preview-owner-avatar" aria-hidden>
                        {shot.profile.avatar_url ? (
                          <SafeImage
                            src={getMediaUrl(shot.profile.avatar_url)}
                            alt=""
                            fill
                            sizes="18px"
                            unoptimized
                          />
                        ) : (
                          (shot.profile.display_name || shot.profile.username)
                            .slice(0, 1)
                            .toUpperCase()
                        )}
                      </span>
                      <b>
                        {shot.profile.display_name || shot.profile.username}
                      </b>
                      {shot.profile.verified && <VerifiedMark size={11} />}
                      <small>@{shot.profile.username}</small>
                    </Link>
                    {/* When, then the like and the comment, the review
                        card's buttons at the card's size: liked from the
                        home, and a press from the conversation. */}
                    <CardFacts
                      line
                      className="home-highlight-shot-meta"
                      reactions={
                        <Reactions
                          like={{
                            on: "screenshot",
                            id: shot.id,
                            count: shot.likes ?? 0,
                            liked: Boolean(shot.likedByViewer),
                          }}
                          comments={{ href, count: shot.comments ?? 0 }}
                          subject={{ kind: clip ? "clip" : "shot", name: game }}
                          lang={lang}
                        />
                      }
                    >
                      <RelativeTime
                        value={shot.createdAt}
                        lang={lang}
                        className={cardFactTimeClass}
                      />
                    </CardFacts>
                    {shot.content?.trim() && (
                      <RichText
                        text={shot.content}
                        dialect="caption"
                        lang={lang}
                        className={cn(cardNoteClass, shotNoteFlowClass)}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
