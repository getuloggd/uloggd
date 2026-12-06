"use client";

import { PictureDownload } from "@/components/shared/picture/picture-download";
import {
  pictureFileName,
  type PictureFormat,
} from "@/components/shared/picture/picture-layout";
import type { AwardImageModel } from "@/features/awards/export/award-image-layout";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/** "Baixar imagem" in an edition's like and share row. */
export function AwardImageDownload({
  model,
  lang,
}: {
  model: AwardImageModel;
  lang: UiLang;
}) {
  async function render(format: PictureFormat, signal: AbortSignal) {
    // The drawing is loaded when somebody asks for it, not with the page.
    const { renderAwardImage } =
      await import("@/features/awards/export/award-image");
    return renderAwardImage(model, { format, lang, signal });
  }
  return (
    <PictureDownload
      name={model.title}
      fileName={(format) => pictureFileName(`${model.title} ${format}`)}
      lang={lang}
      description={
        model.mode === "PREDICTIONS"
          ? tri(
              lang,
              "As previsões desta premiação em uma imagem com o endereço do uloggd, para postar no feed ou nos stories.",
              "This edition's predictions in one image with uloggd's address, to post in a feed or a story.",
              "Las predicciones de esta edición en una imagen con la dirección de uloggd, para publicar en el feed o en historias.",
            )
          : tri(
              lang,
              "Os vencedores desta premiação em uma imagem com o endereço do uloggd, para postar no feed ou nos stories.",
              "This edition's winners in one image with uloggd's address, to post in a feed or a story.",
              "Los ganadores de esta edición en una imagen con la dirección de uloggd, para publicar en el feed o en historias.",
            )
      }
      render={render}
      className="content-share-action"
    />
  );
}
