import { Play } from "lucide-react";
import { cn } from "@/shared/utils/utils";

/**
 * A clip's length as a player writes it, "0:42" or "1:00". A clip is at
 * most a minute, so there are never hours; a clip under half a second still
 * reads "0:01" rather than a length of nothing.
 */
export function clipDurationText(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The play mark over a clip's poster, wherever a clip is drawn outside its
 * own page (the home, the profile, moderation): the same round black mark
 * the game page's trailers carry, so a video reads as one wherever it sits.
 * Its frame is `relative`; the mark never takes the pointer, so the link or
 * button under it keeps it. Left out over a veil, whose pill takes the
 * centre.
 */
export function ClipPlayMark({
  large = false,
  className,
}: {
  large?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 z-1 grid place-items-center",
        className,
      )}
    >
      <span
        className={cn(
          "grid place-items-center rounded-full bg-black/65 text-white ring-1 ring-white/25",
          large ? "size-13" : "size-9",
        )}
      >
        <Play size={large ? 22 : 15} fill="currentColor" />
      </span>
    </span>
  );
}

/**
 * How long a clip is, in the poster's bottom right corner, in the pill the
 * gallery's tiles use for their marks. Kept over a veil too: it says the
 * covered thing is a video without showing any of it. Hidden from assistive
 * technology, whose name for the link says it is a clip.
 */
export function ClipDurationPill({
  ms,
  className,
}: {
  ms: number | null | undefined;
  className?: string;
}) {
  if (!ms || ms <= 0) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute right-2 bottom-2 z-2 rounded-full bg-black/65 px-2 py-0.5 text-10 font-semibold text-white tabular-nums backdrop-blur-[6px]",
        className,
      )}
    >
      {clipDurationText(ms)}
    </span>
  );
}
