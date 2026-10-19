import { EyeOff } from "lucide-react";
import type { ReactEventHandler, ReactNode } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { CoverDisclosure } from "./cover-disclosure";

/**
 * What is covered. `screenshot` is a shot (the Galeria's picture, the name
 * the row has kept); `clip` is its video.
 */
export type SpoilerCoverKind =
  "review" | "session" | "comment" | "images" | "screenshot" | "clip";

function coverTitle(kind: SpoilerCoverKind, lang: UiLang) {
  switch (kind) {
    case "review":
      return tri(
        lang,
        "Esta avaliação contém spoilers",
        "This review contains spoilers",
        "Esta reseña contiene spoilers",
      );
    case "session":
      return tri(
        lang,
        "Esta sessão contém spoilers",
        "This session contains spoilers",
        "Esta sesión contiene spoilers",
      );
    case "comment":
      return tri(
        lang,
        "Este comentário contém spoilers",
        "This comment contains spoilers",
        "Este comentario contiene spoilers",
      );
    case "images":
      return tri(
        lang,
        "Imagens com spoilers",
        "Spoiler images",
        "Imágenes con spoilers",
      );
    case "screenshot":
      return tri(
        lang,
        "Este shot contém spoilers",
        "This shot contains spoilers",
        "Este shot contiene spoilers",
      );
    case "clip":
      return tri(
        lang,
        "Este clip contém spoilers",
        "This clip contains spoilers",
        "Este clip contiene spoilers",
      );
  }
}

/**
 * Whole content its author (or staff) marked as a spoiler: a review's body,
 * a session's note and pictures, a comment, a gallery. The words wait behind
 * one closed row that says what kind of thing is covered, in the warning tone
 * the moderation console already uses for "Marcado como spoiler", and opens
 * with one click. Nothing is remembered: every page load starts covered.
 *
 * Inline `||texto||` inside a text is `SpoilerMark`; a picture in a grid is
 * `SpoilerVeil`. When the same content is also sensitive, `SensitiveCover`
 * is the only cover (with `spoilers`), so the reader is asked once.
 */
export function SpoilerCover({
  kind,
  lang,
  size = "compact",
  className,
  onToggle,
  children,
}: {
  kind: SpoilerCoverKind;
  lang: UiLang;
  size?: "compact" | "page";
  className?: string;
  onToggle?: ReactEventHandler<HTMLDetailsElement>;
  children: ReactNode;
}) {
  return (
    <CoverDisclosure
      tone="spoiler"
      size={size}
      icon={EyeOff}
      title={coverTitle(kind, lang)}
      touchHint={tri(
        lang,
        "Toque para revelar",
        "Tap to reveal",
        "Toca para revelar",
      )}
      pointerHint={tri(
        lang,
        "Clique para revelar",
        "Click to reveal",
        "Haz clic para revelar",
      )}
      hide={tri(lang, "Ocultar spoilers", "Hide spoilers", "Ocultar spoilers")}
      className={className}
      onToggle={onToggle}
    >
      {children}
    </CoverDisclosure>
  );
}
