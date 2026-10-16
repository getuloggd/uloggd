import { EyeOff } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The blur a veiled picture takes under `SpoilerVeil`. Scaled a little so
 * the blur's soft edge falls outside the frame (which clips it) rather than
 * drawing a pale halo inside it.
 */
export const veiledPictureClass = "scale-110 blur-xl";

/**
 * A picture marked as a spoiler, or as sensitive, in a grid, a strip or a
 * text: the picture blurred (`veiledPictureClass` on the image), a scrim and
 * one centred pill saying why. Its frame is `relative overflow-hidden`; the
 * picture's own page, or the control around it, is where it is revealed.
 *
 * Black and white rather than the theme's tokens: it sits over artwork, and
 * the theme's "white" is near-black in the light theme, which made the old
 * overlays' label dark on dark there.
 *
 * Sensitive wins when both apply: it is the stronger reason, and the reader
 * is asked once.
 */
export function SpoilerVeil({
  lang,
  sensitive = false,
  compact = false,
  className,
}: {
  lang: UiLang;
  sensitive?: boolean;
  /** For thumbnails too small for the full wording. */
  compact?: boolean;
  className?: string;
}) {
  return (
    <span
      data-veil={sensitive ? "sensitive" : "spoiler"}
      className={cn(
        "absolute inset-0 grid place-items-center bg-black/40 font-semibold text-white",
        compact ? "p-1 text-10" : "p-2 text-11",
        className,
      )}
    >
      <span
        className={cn(
          "inline-flex max-w-full min-w-0 items-center rounded-full bg-black/60",
          compact ? "gap-1 px-2 py-0.5" : "gap-1.5 px-2.5 py-1",
        )}
      >
        <EyeOff size={compact ? 12 : 14} aria-hidden className="flex-none" />
        <span className="truncate">
          {sensitive
            ? compact
              ? tri(lang, "Sensível", "Sensitive", "Sensible")
              : tri(
                  lang,
                  "Conteúdo sensível",
                  "Sensitive content",
                  "Contenido sensible",
                )
            : tri(lang, "Spoiler", "Spoiler", "Spoiler")}
        </span>
      </span>
    </span>
  );
}
