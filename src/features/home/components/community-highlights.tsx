"use client";
import { getMediaUrl } from "@/features/media/media-url";

import Link from "next/link";
import { ArrowRight, Heart, MessageCircle } from "lucide-react";
import { ListPreviewCard } from "@/features/lists/components/list-preview-card";
import type { SocialEntry } from "@/features/activity/types";
import { SafeImage } from "@/features/media/components/safe-image";
import { ClipDuration, ClipPlayMark } from "@/components/shared/clip-marks";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import { LoadError } from "@/components/ui/load-error";
import { sectionTitleClass } from "@/components/shared/page-sections";
import type { ListPreview } from "@/features/lists/lists-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { useApi } from "@/shared/hooks/use-api";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";
import {
  HIGHLIGHT_LIST_ROW,
  HighlightListsSkeleton,
} from "./highlight-lists-skeleton";
import { HighlightShotsSkeleton } from "./highlight-shots-skeleton";
import { homeSectionLinkClass, homeSectionRowClass } from "./home-ui";

export function CommunityHighlights({ lang }: { lang: UiLang }) {
  const t = uiText(lang);
  const popular = useApi<{ data: ListPreview[] }>(
    "/search/lists?kind=ALL&sort=likes&limit=3",
  );
  const gallery = useApi<{ data: SocialEntry[] }>(
    // Six for four slots: the spoilers and sensitive ones are dropped below,
    // and asking for eight hydrated eight games from the catalogue to draw
    // four pictures.
    "/activity?kinds=screenshot&spoilers=hide&limit=6",
  );
  const lists = popular.payload?.data ?? [];
  const shots = (gallery.payload?.data ?? [])
    .filter((entry) => entry.imageUrl && !entry.spoilers && !entry.sensitive)
    .slice(0, 4);

  if (
    !popular.loading &&
    !gallery.loading &&
    !popular.error &&
    !gallery.error &&
    lists.length === 0 &&
    shots.length === 0
  )
    return null;

  return (
    <div
      className="home-community-highlights"
      data-single={
        !popular.loading && !popular.error && lists.length === 0
          ? "shots"
          : !gallery.loading && !gallery.error && shots.length === 0
            ? "lists"
            : undefined
      }
    >
      {(popular.loading || popular.error || lists.length > 0) && (
        <section
          className="home-highlight-lists"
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
                  />
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {(gallery.loading || gallery.error || shots.length > 0) && (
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
          {gallery.loading ? (
            <HighlightShotsSkeleton />
          ) : gallery.error ? (
            <LoadError lang={lang} onRetry={gallery.reload} />
          ) : (
            <div className="home-highlight-photo-grid">
              {shots.map((shot, index) => {
                // A clip is drawn by its poster (its `imageUrl`) with the
                // play mark and its length, and plays on its own page: the
                // home never starts a video by itself.
                const clip = shot.mediaKind === "clip";
                const href = `/${lang}/${clip ? "clip" : "shot"}/${shot.publicId ?? shot.id}`;
                const game = shot.game?.name ?? slugTitle(shot.gameSlug);
                return (
                  <div
                    key={shot.id}
                    className="home-highlight-shot"
                    data-context-kind="screenshot"
                    data-context-title={game}
                  >
                    <Link
                      prefetch={false}
                      className="home-highlight-shot-image"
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
                        alt={shot.content || shot.game?.name || shot.gameSlug}
                        fill
                        sizes="(max-width: 620px) 45vw, (max-width: 1200px) 19vw, 240px"
                        loading={index < 2 ? "eager" : "lazy"}
                        unoptimized
                      />
                      {clip && (
                        <>
                          <ClipPlayMark />
                          <ClipDuration ms={shot.durationMs} lang={lang} />
                        </>
                      )}
                    </Link>
                    <Link
                      prefetch={false}
                      className="home-highlight-shot-game"
                      data-context-link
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
                    <span className="home-highlight-shot-meta">
                      <Link
                        prefetch={false}
                        href={href}
                        aria-label={
                          clip
                            ? tri(
                                lang,
                                "Ver curtidas do clip",
                                "View clip likes",
                                "Ver me gusta del clip",
                              )
                            : tri(
                                lang,
                                "Ver curtidas do shot",
                                "View shot likes",
                                "Ver me gusta del shot",
                              )
                        }
                        className="list-preview-likes"
                        data-mine={shot.likedByViewer || undefined}
                      >
                        <Heart
                          size={11}
                          fill={shot.likedByViewer ? "currentColor" : "none"}
                        />
                        {(shot.likes ?? 0).toLocaleString(lang)}
                      </Link>
                      <Link
                        prefetch={false}
                        href={`${href}#content-comments-title`}
                        className="list-preview-likes"
                        aria-label={
                          clip
                            ? tri(
                                lang,
                                "Ver comentários do clip",
                                "View clip comments",
                                "Ver comentarios del clip",
                              )
                            : tri(
                                lang,
                                "Ver comentários do shot",
                                "View shot comments",
                                "Ver comentarios del shot",
                              )
                        }
                      >
                        <MessageCircle size={11} />
                        {(shot.comments ?? 0).toLocaleString(lang)}
                      </Link>
                    </span>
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
