import { Play } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * What says a picture is a clip's poster: the play mark in its middle and
 * its length in a corner. One pair for every place a clip is drawn without
 * playing (the gallery's tiles, the feed's card, a run's moments, the home's
 * highlights, the profile's gallery block), so a video reads as one thing
 * wherever it is shown.
 *
 * Black and white rather than the theme's tokens: both sit over the poster,
 * which keeps its colours in every theme. Plain components, so a server page
 * and the browser draw the same ones. Their frame is `relative`; neither
 * takes the pointer, so the link or button under them keeps it.
 */

/**
 * A clip's length as a player writes it, `m:ss` (`0:07`, `1:00`), to the
 * nearest second and never under one, so a clip shorter than half a second
 * does not read as nothing. A clip is at most a minute, so there is never
 * an hour. Empty for a length that is missing or not a number, so a pill is
 * never drawn saying `NaN:NaN`.
 */
export function clipDurationText(ms: number | null | undefined) {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "";
  const seconds = Math.max(1, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The play mark over a clip's poster: the game page's video mark (a dark
 * disc with a light ring), so a clip and a trailer read alike. Left out over
 * a veil, whose pill takes the centre.
 */
export function ClipPlayMark({
  size = "md",
  className,
}: {
  /** `sm` on a strip's small tile, `lg` on a large one such as the feed's. */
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
 * video's length is on every site that shows one, in the same round pill as
 * the other marks over a picture (a tile's visibility, the spoiler veil's).
 * Kept over a veil too: it says the covered thing is a video without showing
 * any of it. Read out with its words ("Duração 0:42"), since a bare "0:42"
 * says nothing to a screen reader.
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
  const label = clipDurationText(ms);
  if (!label) return null;
  return (
    <span
      data-clip-duration
      className={cn(
        "pointer-events-none absolute right-2 bottom-2 z-2 inline-flex items-center rounded-full bg-black/65 px-2 py-0.5 text-10 font-semibold text-white tabular-nums backdrop-blur-[6px]",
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
