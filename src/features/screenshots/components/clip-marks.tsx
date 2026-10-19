import { Play } from "lucide-react";
import { clipDuration } from "@/features/screenshots/screenshot-kind";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * What says a picture is a clip's poster: the play mark in its middle and
 * its length in a corner. The same on every tile that draws a clip (the
 * gallery, the feed, a run's moments), and the game page's video tiles'
 * mark (a dark disc with a light ring), so a video reads as one thing
 * wherever it is shown.
 *
 * Black and white rather than the theme's tokens: both sit over the
 * poster, which keeps its colours in every theme. Plain components, so a
 * server page and the browser's gallery draw the same ones.
 */
export function ClipPlayMark({
  size = "md",
  className,
}: {
  /** `sm` on a strip's or a card's small tile, `lg` on a large one. */
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <span
      aria-hidden
      data-clip-mark
      className={cn(
        "pointer-events-none absolute inset-0 z-1 grid place-items-center",
        className,
      )}
    >
      <span
        className={cn(
          "grid place-items-center rounded-full bg-black/65 text-white ring-1 ring-white/25",
          size === "sm" ? "size-7" : size === "lg" ? "size-13" : "size-9",
        )}
      >
        {/* Nudged right by its own weight, as a play glyph is centred by
            eye: the triangle's mass sits left of its box. */}
        <Play
          size={size === "sm" ? 12 : size === "lg" ? 22 : 15}
          fill="currentColor"
          className="translate-x-px"
        />
      </span>
    </span>
  );
}

/**
 * The clip's length, `0:42`, in the poster's bottom right corner, where a
 * video's length is on every site that shows one. Read out with its words
 * ("Duração 0:42"), since a bare "0:42" says nothing to a screen reader.
 */
export function ClipDuration({
  ms,
  lang,
  className,
}: {
  ms: number | null | undefined;
  lang: UiLang;
  className?: string;
}) {
  const label = clipDuration(ms);
  if (!label) return null;
  return (
    <span
      data-clip-duration
      className={cn(
        "pointer-events-none absolute right-1.5 bottom-1.5 z-2 inline-flex items-center rounded-6 bg-black/72 px-1.5 py-0.5 text-10 leading-[normal] font-[650] text-white tabular-nums",
        className,
      )}
    >
      <span className="sr-only">
        {tri(lang, "Duração", "Duration", "Duración")}{" "}
      </span>
      {label}
    </span>
  );
}
