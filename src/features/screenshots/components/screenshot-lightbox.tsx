"use client";

import Image from "next/image";
import { Expand } from "lucide-react";
import { useState } from "react";
import { MediaLightbox } from "@/features/media/components/media-lightbox";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * A screenshot in the feed, opening full screen. A spoiler is revealed where
 * it is first (the veil goes on the first activation, and the button says so
 * until then); after that the same button opens the viewer. Opening the
 * viewer used to be the only way to see it, and the veil came back when the
 * viewer closed.
 */
export function ScreenshotLightbox({
  id,
  url,
  width,
  height,
  spoilers,
  alt,
  lang,
}: {
  id: string;
  url: string;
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
        <Image
          src={url}
          alt={alt}
          width={width}
          height={height}
          sizes="(max-width: 620px) calc(100vw - 112px), 480px"
          unoptimized
          className={cn(
            "block h-auto max-h-55 w-full object-contain transition-[scale,filter] duration-(--motion-enter) sm:max-h-70",
            veiled ? veiledPictureClass : "group-hover:scale-[1.015]",
          )}
        />
        {veiled ? (
          <SpoilerVeil lang={lang} />
        ) : (
          <span
            aria-hidden
            className="absolute top-2 right-2 grid size-7.5 place-items-center rounded-7 bg-(--image-control) text-white transition-[opacity,translate] duration-(--motion-quick) sm:translate-y-0.5 sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:group-focus-visible:translate-y-0 sm:group-focus-visible:opacity-100"
          >
            <Expand size={15} />
          </span>
        )}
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
