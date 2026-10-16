import { EyeOff } from "lucide-react";
import type { ReactNode } from "react";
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
 * On the picture's own page (`title`), the pill is followed by what is
 * covered and how to reveal it for the pointer in hand, the words a cover
 * says: the picture keeps its place and its shape behind them, so nothing
 * moves when it is revealed. The scrim is darker there, so the words outside
 * the pill read over the brightest picture.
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
  title,
  className,
}: {
  lang: UiLang;
  sensitive?: boolean;
  /** For thumbnails too small for the full wording. */
  compact?: boolean;
  /** What is covered, under the pill, with the hint to reveal it. */
  title?: ReactNode;
  className?: string;
}) {
  return (
    <span
      data-veil={sensitive ? "sensitive" : "spoiler"}
      className={cn(
        "absolute inset-0 grid place-items-center bg-black/40 font-semibold text-white",
        compact ? "p-1 text-10" : "p-2 text-11",
        title && "content-center gap-2.5 bg-black/60 p-4 text-center",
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
      {title && (
        <span className="grid max-w-full min-w-0 gap-1">
          <span className="text-14 leading-snug text-balance sm:text-15">
            {title}
          </span>
          <span className="text-11 leading-snug font-medium text-white/90">
            <span className="pointer-fine:hidden">
              {tri(
                lang,
                "Toque para revelar",
                "Tap to reveal",
                "Toca para revelar",
              )}
            </span>
            <span className="hidden pointer-fine:inline">
              {tri(
                lang,
                "Clique para revelar",
                "Click to reveal",
                "Haz clic para revelar",
              )}
            </span>
          </span>
        </span>
      )}
    </span>
  );
}
