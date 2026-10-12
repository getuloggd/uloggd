"use client";

import type { LayoutMediaMap } from "@/features/profile/layout/block-data";
import type { LayoutBackground } from "@/features/profile/layout/profile-layout";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { BackgroundField, type PickImage } from "./studio-controls";

/**
 * The background forms of a section (a flow section's or a canvas's) and of
 * the page: the same field, with the words that say what it sits behind. A
 * block's background is part of its style form (`BlockStyleForm`).
 */

type BackgroundFormProps = {
  background: LayoutBackground | null;
  lang: UiLang;
  /** The owner's uploads by id, for an uploaded image's picture. */
  media?: LayoutMediaMap;
  pickImage: PickImage;
  onChange: (background: LayoutBackground | null) => void;
};

export function SectionBackgroundForm({
  background,
  lang,
  media,
  pickImage,
  canvas = false,
  onChange,
}: BackgroundFormProps & {
  /** A canvas's background, behind its elements rather than columns. */
  canvas?: boolean;
}) {
  return (
    <>
      <p className="text-11 leading-normal text-muted">
        {canvas
          ? tri(
              lang,
              "Atrás de todo o canvas, por baixo dos elementos.",
              "Behind the whole canvas, under its elements.",
              "Detrás de todo el lienzo, debajo de sus elementos.",
            )
          : tri(
              lang,
              "Atrás das colunas desta seção, de borda a borda.",
              "Behind this section's columns, edge to edge.",
              "Detrás de las columnas de esta sección, de borde a borde.",
            )}
      </p>
      <BackgroundField
        value={background}
        lang={lang}
        media={media}
        pickImage={pickImage}
        onChange={onChange}
      />
    </>
  );
}

export function PageBackgroundForm({
  background,
  lang,
  media,
  pickImage,
  onChange,
}: BackgroundFormProps) {
  return (
    <>
      <p className="text-11 leading-normal text-muted">
        {tri(
          lang,
          "Atrás de todo o perfil. Uma imagem escurecida mantém o texto legível.",
          "Behind the whole profile. A darkened image keeps the text readable.",
          "Detrás de todo el perfil. Una imagen oscurecida mantiene el texto legible.",
        )}
      </p>
      <BackgroundField
        value={background}
        lang={lang}
        media={media}
        pickImage={pickImage}
        onChange={onChange}
      />
    </>
  );
}
