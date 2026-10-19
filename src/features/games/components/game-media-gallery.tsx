"use client";

import Image from "next/image";
import { ArrowRight, Images, Play } from "lucide-react";
import { useId, useState } from "react";
import {
  MediaLightbox,
  youtubePosterUrl,
  type LightboxItem,
} from "@/features/media/components/media-lightbox";
import { GameTabTrigger } from "@/features/games/components/game-tab-trigger";
import {
  gamePanelRowClass,
  gameSectionCountClass,
  gameSectionLinkClass,
  gameSectionRowClass,
} from "@/features/games/components/game-ui";
import { sectionTitleClass } from "@/components/shared/page-sections";
import type { GameDetail } from "@/integrations/igdb/igdb";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

type Gallery = GameDetail["gallery"];
type Videos = GameDetail["videos"];

/**
 * Everything a game has to look at, in the one order the viewer walks it:
 * the trailers, then the screenshots and the artwork.
 *
 * IGDB appends a game's videos as they are added, so the last one the page
 * received is the newest and goes first. Pictures keep the numbers they always
 * had ("Captura 1", "Arte 2"), counted across the gallery alone.
 */
export function gameMediaItems(
  gallery: Gallery,
  videos: Videos,
  lang: UiLang,
): LightboxItem[] {
  return [
    ...videos.toReversed().map((video) => ({
      id: `video-${video.id}`,
      url: youtubePosterUrl(video.id),
      alt: video.name,
      label: video.name,
      youtubeId: video.id,
    })),
    ...gallery.map((item, index) => ({
      id: item.id,
      url: item.url,
      alt: `${
        item.kind === "artwork"
          ? tri(lang, "Arte", "Artwork", "Arte")
          : uiText(lang).screenshot
      } ${index + 1}`,
    })),
  ];
}

/**
 * The viewer walks the trailers and the pictures, the game's media. Not
 * "Galeria": that is the members' collection of shots and clips.
 */
function viewerTitle(lang: UiLang) {
  return tri(lang, "Mídia do jogo", "Game media", "Multimedia del juego");
}

function tileLabel(item: LightboxItem, lang: UiLang) {
  return item.youtubeId
    ? `${tri(lang, "Assistir", "Watch", "Ver")} ${item.label}`
    : `${uiText(lang).open} ${item.alt}`;
}

/** The play mark over a video's poster, the same on every tile. */
function PlayBadge({ large }: { large?: boolean }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 z-1 grid place-items-center"
    >
      <span
        className={cn(
          "grid place-items-center rounded-full bg-black/65 text-white ring-1 ring-white/25",
          large ? "size-13" : "size-9",
        )}
      >
        <Play size={large ? 22 : 15} fill="currentColor" />
      </span>
    </span>
  );
}

const tileClass =
  "group relative block min-w-0 cursor-pointer overflow-hidden rounded-7 bg-raised p-0 outline-1 -outline-offset-1 outline-white/8";
const tileImageClass =
  "object-cover transition-[opacity,transform] duration-(--motion-enter) ease-(--ease-out) group-hover:scale-[1.015] group-hover:opacity-80";

/**
 * The media tab: the trailers as posters that play in the viewer, then the
 * gallery grid. One viewer for both, so a trailer and the screenshots after it
 * are a single walk with the arrow keys.
 */
export function GameMediaGallery({
  gallery,
  videos,
  lang,
}: {
  gallery: Gallery;
  videos: Videos;
  lang: UiLang;
}) {
  const [active, setActive] = useState<number | null>(null);
  const items = gameMediaItems(gallery, videos, lang);
  if (!items.length) return null;
  const trailers = items.slice(0, videos.length);
  // Seven fit the phone's grid and five the wider one (the first image takes
  // four cells there), so the last one each layout shows carries its own
  // count of what is left; CSS shows the right one.
  const visible = gallery.slice(0, 7);
  const WIDE = 5;

  return (
    <>
      {trailers.length > 0 && (
        <section className="game-section">
          <header className={gameSectionRowClass}>
            <h2 className={sectionTitleClass}>
              {tri(lang, "Vídeos", "Videos", "Vídeos")}
            </h2>
            <small className={gameSectionCountClass}>{trailers.length}</small>
          </header>
          <div className="grid gap-x-3 gap-y-5 sm:grid-cols-2">
            {trailers.map((item, index) => (
              <article key={item.id} className="min-w-0">
                <button
                  type="button"
                  className={cn(tileClass, "aspect-video w-full rounded-8")}
                  onClick={() => setActive(index)}
                  aria-label={tileLabel(item, lang)}
                  data-ui
                >
                  <Image
                    src={item.url}
                    alt=""
                    fill
                    sizes="(max-width: 620px) 100vw, 420px"
                    unoptimized
                    className={tileImageClass}
                  />
                  <PlayBadge large />
                </button>
                <h3 className="mt-2 flex min-w-0 items-center gap-1.5 text-11 font-medium text-dim">
                  <Play
                    size={12}
                    fill="currentColor"
                    aria-hidden
                    className="flex-none"
                  />
                  <span className="truncate">{item.label}</span>
                </h3>
              </article>
            ))}
          </div>
        </section>
      )}
      {gallery.length > 0 && (
        <section className="game-section game-gallery-section">
          <header className={gameSectionRowClass}>
            {/* The pictures beside the trailers, in the Mídia tab. */}
            <h2 className={sectionTitleClass}>
              {tri(lang, "Imagens", "Images", "Imágenes")}
            </h2>
            <small className={gameSectionCountClass}>{gallery.length}</small>
          </header>
          <div className="game-gallery-grid">
            {visible.map((item, index) => (
              <button
                type="button"
                key={item.id}
                onClick={() => setActive(trailers.length + index)}
                aria-label={`${tri(lang, "Abrir imagem", "Open image", "Abrir imagen")} ${index + 1}`}
              >
                <Image
                  src={item.url}
                  alt=""
                  fill
                  sizes="(max-width: 620px) 50vw, 240px"
                />
                {index === WIDE - 1 && gallery.length > WIDE && (
                  <span className="game-gallery-more" data-layout="wide">
                    <Images size={17} />+{gallery.length - WIDE}
                  </span>
                )}
                {index === visible.length - 1 &&
                  gallery.length > visible.length && (
                    <span className="game-gallery-more" data-layout="narrow">
                      <Images size={17} />+{gallery.length - visible.length}
                    </span>
                  )}
              </button>
            ))}
          </div>
        </section>
      )}
      <MediaLightbox
        items={items}
        active={active}
        onActiveChange={setActive}
        lang={lang}
        title={viewerTitle(lang)}
      />
    </>
  );
}

/**
 * The overview's look at the game: the newest trailer large, four pictures
 * beside it, and the rest one press away in the media tab. Every tile opens
 * the same viewer the tab uses, at that tile.
 */
export function GameMediaPreview({
  gallery,
  videos,
  lang,
}: {
  gallery: Gallery;
  videos: Videos;
  lang: UiLang;
}) {
  const headingId = useId();
  const [active, setActive] = useState<number | null>(null);
  const items = gameMediaItems(gallery, videos, lang);
  if (!items.length) return null;
  const pictures = items.filter((item) => !item.youtubeId);
  const trailers = items.filter((item) => item.youtubeId);
  const featured = trailers[0] ?? pictures[0];
  // Pictures beside a trailer before any second trailer: the preview is
  // meant to show what the game looks like, not a wall of posters.
  const thumbs = [...pictures, ...trailers]
    .filter((item) => item !== featured)
    .slice(0, 4);
  const rest = items.length - 1 - thumbs.length;

  return (
    <section className="game-surface" aria-labelledby={headingId}>
      <header className={gamePanelRowClass}>
        <h2 id={headingId} className={sectionTitleClass}>
          {tri(lang, "Mídia", "Media", "Multimedia")}
        </h2>
        <GameTabTrigger tab="media" data-ui className={gameSectionLinkClass}>
          {tri(lang, "Ver tudo", "See all", "Ver todo")}
          <ArrowRight size={14} aria-hidden />
        </GameTabTrigger>
      </header>
      <div className={cn("grid gap-2", thumbs.length > 0 && "sm:grid-cols-2")}>
        <button
          type="button"
          className={cn(tileClass, "aspect-video w-full rounded-8")}
          onClick={() => setActive(items.indexOf(featured))}
          aria-label={tileLabel(featured, lang)}
          data-ui
        >
          <Image
            src={featured.url}
            alt=""
            fill
            sizes="(max-width: 620px) 100vw, 420px"
            unoptimized={Boolean(featured.youtubeId)}
            className={tileImageClass}
          />
          {featured.youtubeId && (
            <>
              <PlayBadge large />
              <span className="pointer-events-none absolute inset-x-0 bottom-0 z-1 truncate bg-linear-to-t from-black/75 to-transparent px-3 pt-6 pb-2.5 text-left text-12 font-semibold text-white">
                {featured.label}
              </span>
            </>
          )}
        </button>
        {thumbs.length > 0 && (
          <div className="grid grid-cols-2 gap-2 sm:grid-rows-2">
            {thumbs.map((item, index) => (
              <button
                key={item.id}
                type="button"
                className={cn(tileClass, "aspect-video sm:aspect-auto")}
                onClick={() => setActive(items.indexOf(item))}
                aria-label={
                  index === thumbs.length - 1 && rest > 0
                    ? `${tileLabel(item, lang)} (${tri(lang, `mais ${rest}`, `${rest} more`, `${rest} más`)})`
                    : tileLabel(item, lang)
                }
                data-ui
              >
                <Image
                  src={item.url}
                  alt=""
                  fill
                  sizes="(max-width: 620px) 50vw, 200px"
                  unoptimized={Boolean(item.youtubeId)}
                  className={tileImageClass}
                />
                {item.youtubeId && <PlayBadge />}
                {index === thumbs.length - 1 && rest > 0 && (
                  <span className="pointer-events-none absolute inset-0 z-2 flex items-center justify-center gap-1.5 bg-black/60 text-12 font-semibold text-white">
                    <Images size={16} aria-hidden />+{rest}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
      <MediaLightbox
        items={items}
        active={active}
        onActiveChange={setActive}
        lang={lang}
        title={viewerTitle(lang)}
      />
    </section>
  );
}
