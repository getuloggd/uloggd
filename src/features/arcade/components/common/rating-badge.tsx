import Image from "next/image";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

const RATINGS = new Set(["L", "10", "12", "14", "16", "18"]);

/** The rating in words, for the mark's name and the line beside it. */
export function arcadeRatingText(rating: string, lang: UiLang) {
  if (rating === "L")
    return tri(
      lang,
      "Livre para todos os públicos",
      "Suitable for all ages",
      "Apto para todos los públicos",
    );
  return tri(
    lang,
    `Não recomendado para menores de ${rating} anos`,
    `Not recommended for under ${rating}`,
    `No recomendado para menores de ${rating} años`,
  );
}

/**
 * The game's Classificação Indicativa mark, from the same files the
 * catalogue's age gate draws. A developer rates their own game (L to 16
 * during the preview) and the rating is reviewed like the rest of the
 * listing; launches enforce it.
 */
export function ArcadeRatingBadge({
  rating,
  lang,
  size = 28,
  decorative = false,
  className,
}: {
  rating: string;
  lang: UiLang;
  size?: number;
  /** The rating is written in words beside it: the mark has no name. */
  decorative?: boolean;
  className?: string;
}) {
  if (!RATINGS.has(rating)) return null;
  return (
    <Image
      src={`/age-ratings/class_ind/class_ind_${rating.toLowerCase()}.png`}
      alt={
        decorative
          ? ""
          : tri(
              lang,
              `Classificação indicativa: ${arcadeRatingText(rating, lang)}`,
              `Age rating: ${arcadeRatingText(rating, lang)}`,
              `Clasificación por edad: ${arcadeRatingText(rating, lang)}`,
            )
      }
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={cn("flex-none rounded-4 object-contain", className)}
    />
  );
}
