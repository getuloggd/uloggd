"use client";

import Image from "next/image";
import { Expand } from "lucide-react";
import { useState } from "react";
import { MediaLightbox } from "@/features/media/components/media-lightbox";
import { SafeImage } from "@/features/media/components/safe-image";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";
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
      className="absolute top-2 right-2 grid size-7.5 place-items-center rounded-7 bg-(--image-control) text-white transition-[opacity,translate] duration-(--motion-quick) sm:translate-y-0.5 sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:group-focus-visible:translate-y-0 sm:group-focus-visible:opacity-100"
    >
      <Expand size={15} />
    </span>
  );
}

/**
 * A screenshot in the feed, opening full screen. A spoiler is revealed where
 * it is first (the veil goes on the first activation, and the button says so
 * until then); after that the same button opens the viewer. Opening the
 * viewer used to be the only way to see it, and the veil came back when the
 * viewer closed.
 *
 * The card draws the capture's small WebP when it has one (`thumbnail`, with
 * the whole picture as its fallback); the viewer always opens the whole one.
 */
export function ScreenshotLightbox({
  id,
  url,
  thumbnail,
  width,
  height,
  spoilers,
  alt,
  lang,
}: {
  id: string;
  url: string;
  /** The small WebP and its size, when the capture has one. */
  thumbnail?: { url: string; width: number; height: number } | null;
  width: number;
  height: number;
  spoilers: boolean;
  alt: string;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const [active, setActive] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const veiled = spoilers && !revealed;

  return (
    <>
      <button
        type="button"
        data-ui
        data-context-action="image"
        onClick={() => (veiled ? setRevealed(true) : setActive(0))}
        aria-label={
          veiled
            ? tri(
                lang,
                "Revelar captura com spoiler",
                "Reveal spoiler screenshot",
                "Revelar captura con spoiler",
              )
            : tri(
                lang,
                "Abrir captura em tela cheia",
                "Open screenshot full screen",
                "Abrir captura a pantalla completa",
              )
        }
        className={cn(
          "group relative mt-1 block w-full max-w-120 overflow-hidden rounded-10 bg-inset p-0 text-left outline-1 -outline-offset-1 outline-white/9 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
          veiled ? "cursor-pointer" : "cursor-zoom-in",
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
        {veiled ? <SpoilerVeil lang={lang} /> : <ExpandMark />}
      </button>
      <MediaLightbox
        items={[{ id, url, alt }]}
        active={active}
        onActiveChange={setActive}
        lang={lang}
        title={t.screenshot}
        unoptimized
      />
    </>
  );
}

/**
 * The picture on a capture's own page, as large as the column allows, and a
 * press away from the full-screen viewer (zoom from the pointer, pan, the
 * + / - / 0 keys). It was a bare image: nothing opened it on the page, so on
 * a phone there was no way to look closer at all.
 *
 * Any cover is the page's, around this: by the time this is on screen the
 * reader has asked for it.
 */
export function ShotViewer({
  id,
  url,
  width,
  height,
  alt,
  title,
  lang,
}: {
  id: string;
  url: string;
  width: number;
  height: number;
  alt: string;
  /** The viewer's heading: what the picture is of. */
  title: string;
  lang: UiLang;
}) {
  const [active, setActive] = useState<number | null>(null);
  return (
    <>
      <button
        type="button"
        data-ui
        data-context-action="image"
        onClick={() => setActive(0)}
        aria-label={tri(
          lang,
          "Abrir captura em tela cheia",
          "Open screenshot full screen",
          "Abrir captura a pantalla completa",
        )}
        // The ring is drawn inside: the frame around the picture clips
        // anything outside it.
        className="group relative block w-full cursor-zoom-in overflow-hidden bg-page p-0 focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright"
      >
        <Image
          src={url}
          alt={alt}
          width={width || 1920}
          height={height || 1080}
          sizes="(max-width: 880px) 100vw, (max-width: 1100px) 880px, 1020px"
          priority
          unoptimized
          className="mx-auto block h-auto max-h-[78dvh] w-full object-contain min-[1100px]:max-h-[min(82dvh,820px)]"
        />
        <ExpandMark />
      </button>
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
