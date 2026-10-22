"use client";

import Image from "next/image";
import { Expand, Eye, ImageOff, VideoOff } from "lucide-react";
import { useRef, useState } from "react";
import { MediaLightbox } from "@/features/media/components/media-lightbox";
import { SafeImage } from "@/features/media/components/safe-image";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";
import { ClipDuration, clipDurationText } from "@/components/shared/clip-marks";
import { ClipHoverPreview } from "./clip-preview";
import { ShotCover, useShotReveal } from "./shot-reveal";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The corner mark that says a picture opens full screen: always there on a
 * phone, where nothing hovers, and under the pointer or the keyboard from
 * 621px, where the zoom cursor already says it.
 */
function ExpandMark() {
  return (
    <span
      aria-hidden
      className="absolute top-2 right-2 grid size-7.5 place-items-center rounded-8 bg-(--image-control) text-white transition-[opacity,translate] duration-(--motion-quick) sm:translate-y-0.5 sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:group-focus-visible:translate-y-0 sm:group-focus-visible:opacity-100"
    >
      <Expand size={15} />
    </span>
  );
}

/**
 * A shot or a clip in the feed, opening full screen. A spoiler is revealed
 * where it is first (the veil goes on the first activation, and the button
 * says so until then); after that the same button opens the viewer. Opening
 * the viewer used to be the only way to see it, and the veil came back when
 * the viewer closed.
 *
 * The card draws the item's small WebP when it has one (`thumbnail`, with
 * the whole picture as its fallback); the viewer always opens the whole one.
 * A clip (`video`) is its poster with the play mark and its length, plays
 * silently under the pointer as the gallery's tiles do (`ClipHoverPreview`:
 * once its veil is gone, never behind the open viewer), and the viewer plays
 * it, with its controls and its sound, from the poster.
 */
export function ScreenshotLightbox({
  id,
  url,
  thumbnail,
  width,
  height,
  spoilers,
  alt,
  video,
  lang,
}: {
  id: string;
  url: string;
  /** The small WebP and its size, when the item has one. */
  thumbnail?: { url: string; width: number; height: number } | null;
  width: number;
  height: number;
  spoilers: boolean;
  alt: string;
  /** A clip's video and its length; `url` is then its poster. */
  video?: { url: string; durationMs?: number | null } | null;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const [active, setActive] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const veiled = spoilers && !revealed;
  const clip = Boolean(video);
  // The label replaces what the button holds, so the length pill's own
  // words ("Duração 0:42") are said here or not at all.
  const duration = clipDurationText(video?.durationMs);
  const length = duration
    ? tri(
        lang,
        `, duração ${duration}`,
        `, duration ${duration}`,
        `, duración ${duration}`,
      )
    : "";

  return (
    <>
      <button
        type="button"
        data-ui
        data-context-action="image"
        onClick={() => (veiled ? setRevealed(true) : setActive(0))}
        aria-haspopup={veiled ? undefined : "dialog"}
        aria-label={`${
          veiled
            ? clip
              ? tri(
                  lang,
                  "Revelar clip com spoiler",
                  "Reveal spoiler clip",
                  "Revelar clip con spoiler",
                )
              : tri(
                  lang,
                  "Revelar shot com spoiler",
                  "Reveal spoiler shot",
                  "Revelar shot con spoiler",
                )
            : clip
              ? tri(
                  lang,
                  "Assistir ao clip em tela cheia",
                  "Watch the clip full screen",
                  "Ver el clip a pantalla completa",
                )
              : tri(
                  lang,
                  "Abrir shot em tela cheia",
                  "Open shot full screen",
                  "Abrir shot a pantalla completa",
                )
        }${length}`}
        className={cn(
          "group relative mt-1 block w-full max-w-120 overflow-hidden rounded-10 bg-inset p-0 text-left outline-1 -outline-offset-1 outline-white/9 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
          veiled || clip ? "cursor-pointer" : "cursor-zoom-in",
        )}
      >
        <SafeImage
          src={thumbnail?.url ?? url}
          fallbackSrc={thumbnail ? url : undefined}
          alt={alt}
          width={thumbnail?.width ?? width}
          height={thumbnail?.height ?? height}
          sizes="(max-width: 620px) calc(100vw - 112px), 480px"
          unoptimized
          className={cn(
            "block h-auto max-h-55 w-full object-contain transition-[scale,filter] duration-(--motion-enter) sm:max-h-70",
            veiled ? veiledPictureClass : "group-hover:scale-[1.015]",
          )}
        />
        {veiled ? (
          <SpoilerVeil lang={lang} />
        ) : video ? (
          <ClipHoverPreview
            src={video.url}
            mark="lg"
            paused={active !== null}
            // Contained and grown under the pointer as the poster is, so it
            // covers the poster exactly, bands and all.
            className="object-contain group-hover:scale-[1.015]"
          />
        ) : (
          <ExpandMark />
        )}
        {video && <ClipDuration ms={video.durationMs} lang={lang} />}
      </button>
      <MediaLightbox
        items={[
          {
            id,
            url,
            alt,
            videoUrl: video?.url,
            durationMs: video?.durationMs,
            width,
            height,
          },
        ]}
        active={active}
        onActiveChange={setActive}
        lang={lang}
        title={clip ? t.clip : t.shot}
        unoptimized
      />
    </>
  );
}

/**
 * What an item's page shows in its picture's or its player's place when the
 * file is gone: the row has no picture (or no video), or what it names could
 * not be loaded. The author, the game, the words and the thread are all
 * still there. A clip's is the player's 16:9 frame, which its page's
 * placeholder draws, so a clip that turns out to be gone moves nothing.
 */
export function ShotUnavailable({
  lang,
  clip = false,
}: {
  lang: UiLang;
  clip?: boolean;
}) {
  const Icon = clip ? VideoOff : ImageOff;
  return (
    <div
      className={cn(
        "grid min-h-60 place-content-center justify-items-center gap-2 bg-page p-6 text-center text-12 text-muted",
        clip && "aspect-video min-h-0",
      )}
    >
      <Icon size={22} aria-hidden />
      <p className="m-0">
        {clip
          ? tri(
              lang,
              "Este clip não está mais disponível.",
              "This clip is no longer available.",
              "Este clip ya no está disponible.",
            )
          : tri(
              lang,
              "Esta imagem não está mais disponível.",
              "This image is no longer available.",
              "Esta imagen ya no está disponible.",
            )}
      </p>
    </div>
  );
}

/**
 * The picture on a shot's own page, as large as the column allows, and a
 * press away from the full-screen viewer (zoom from the pointer, pan, the
 * + / - / 0 keys). It was a bare image: nothing opened it on the page, so on
 * a phone there was no way to look closer at all.
 *
 * A sensitive shot's cover is the page's, around this: by the time this is
 * on screen the reader has asked for it. A spoiler (`spoilers`) is veiled
 * here instead, where the picture is: blurred in its own box under the veil,
 * which says what it covers, so revealing it moves nothing. The first press
 * reveals it, the next opens the viewer, as in the feed; "Ocultar spoilers"
 * covers it again. Inside the page's `ShotRevealScope` the reveal is the
 * page's, so the description in the card comes and goes with the picture.
 *
 * A file that cannot be loaded is the page's "no longer available" state, as
 * a row with no file is, behind the spoiler row when it is a spoiler; the
 * frame used to stay black with the browser's broken-image glyph in a corner.
 */
export function ShotViewer({
  id,
  url,
  width,
  height,
  alt,
  title,
  lang,
  spoilers = false,
}: {
  id: string;
  url: string;
  width: number;
  height: number;
  alt: string;
  /** The viewer's heading: what the picture is of. */
  title: string;
  lang: UiLang;
  spoilers?: boolean;
}) {
  const [active, setActive] = useState<number | null>(null);
  const scope = useShotReveal();
  const [own, setOwn] = useState(false);
  const revealed = scope ? scope.revealed : own;
  const setRevealed = scope ? scope.setRevealed : setOwn;
  const [failed, setFailed] = useState(false);
  const picture = useRef<HTMLButtonElement>(null);
  const veiled = spoilers && !revealed;
  if (failed) {
    const gone = <ShotUnavailable lang={lang} />;
    // The row starts closed and tells the page so, whatever the veil said.
    return spoilers ? (
      <ShotCover sensitive={false} spoilers lang={lang}>
        {gone}
      </ShotCover>
    ) : (
      gone
    );
  }
  return (
    <>
      <div className="relative">
        <button
          ref={picture}
          type="button"
          data-ui
          data-context-action="image"
          // Kept from the context menu's "Ver imagem" while it is covered.
          data-spoilers={veiled || undefined}
          onClick={() => (veiled ? setRevealed(true) : setActive(0))}
          aria-label={
            veiled
              ? tri(
                  lang,
                  "Revelar shot com spoiler",
                  "Reveal spoiler shot",
                  "Revelar shot con spoiler",
                )
              : tri(
                  lang,
                  "Abrir shot em tela cheia",
                  "Open shot full screen",
                  "Abrir shot a pantalla completa",
                )
          }
          // The ring is drawn inside: the frame around the picture clips
          // anything outside it.
          className={cn(
            "group relative block w-full overflow-hidden bg-page p-0 focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
            veiled ? "cursor-pointer" : "cursor-zoom-in",
          )}
        >
          <Image
            src={url}
            alt={alt}
            width={width || 1920}
            height={height || 1080}
            sizes="(max-width: 880px) 100vw, (max-width: 1100px) 880px, 1020px"
            priority
            unoptimized
            onError={() => setFailed(true)}
            className={cn(
              "mx-auto block h-auto max-h-[78dvh] w-full object-contain transition-[scale,filter] duration-(--motion-enter) min-[1100px]:max-h-[min(82dvh,820px)]",
              veiled && veiledPictureClass,
            )}
          />
          {veiled ? (
            <SpoilerVeil
              lang={lang}
              title={tri(
                lang,
                "Este shot contém spoilers",
                "This shot contains spoilers",
                "Este shot contiene spoilers",
              )}
            />
          ) : (
            <ExpandMark />
          )}
        </button>
        {spoilers && revealed && (
          <button
            type="button"
            data-ui
            onClick={() => {
              setRevealed(false);
              // The button goes with the cover; the keyboard stays on the
              // picture rather than falling back to the top of the page.
              picture.current?.focus();
            }}
            className="absolute top-2 left-2 inline-flex min-h-8 items-center gap-1.5 rounded-8 border border-(--image-control-strong) bg-(--image-control) px-2.5 text-11 font-semibold text-(--image-foreground) transition-colors duration-(--motion-quick) hover:border-brand-bright hover:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-10"
          >
            <Eye size={13} aria-hidden />
            {tri(lang, "Ocultar spoilers", "Hide spoilers", "Ocultar spoilers")}
          </button>
        )}
      </div>
      <MediaLightbox
        items={[{ id, url, alt }]}
        active={active}
        onActiveChange={setActive}
        lang={lang}
        title={title}
        unoptimized
      />
    </>
  );
}
