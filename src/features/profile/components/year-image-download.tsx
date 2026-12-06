"use client";

import { PictureDownload } from "@/components/shared/picture/picture-download";
import {
  pictureFileName,
  type PictureFormat,
} from "@/components/shared/picture/picture-layout";
import type { YearImageModel } from "@/features/profile/export/year-image-layout";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * "Baixar imagem" beside a year in games' share button: the year's
 * headline numbers, its game and what it finished, as the page shows them
 * to this reader (the page builds `model` from its own reads).
 */
export function YearImageDownload({
  name,
  model,
  lang,
  className,
}: {
  /** The page's title, "2026 em jogos de Nome". */
  name: string;
  model: YearImageModel;
  lang: UiLang;
  className?: string;
}) {
  async function render(format: PictureFormat, signal: AbortSignal) {
    // The drawing is loaded when somebody asks for it, not with the page.
    const { renderYearImage } =
      await import("@/features/profile/export/year-image");
    return renderYearImage(model, { format, signal });
  }
  return (
    <PictureDownload
      name={name}
      fileName={(format) => pictureFileName(`${name} ${format}`)}
      lang={lang}
      description={tri(
        lang,
        "O ano em uma imagem com o endereço do uloggd, para postar no feed ou nos stories.",
        "The year in one image with uloggd's address, to post in a feed or a story.",
        "El año en una imagen con la dirección de uloggd, para publicar en el feed o en historias.",
      )}
      render={render}
      className={className}
      wordOnPhone
    />
  );
}
