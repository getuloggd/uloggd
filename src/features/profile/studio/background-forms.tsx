"use client";

import type { LayoutMediaMap } from "@/features/profile/layout/block-data";
import type { LayoutBackground } from "@/features/profile/layout/profile-layout";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { BackgroundField, type PickImage } from "./studio-controls";

/**
 * A section's background form: the field, with the words that say what it
 * sits behind. A block's background is part of its style form
 * (`BlockStyleForm`).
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
  onChange,
}: BackgroundFormProps) {
  return (
    <>
      <p className="text-11 leading-normal text-muted">
        {tri(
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
