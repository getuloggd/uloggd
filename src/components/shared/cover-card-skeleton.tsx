import { cn } from "@/shared/utils/utils";

/**
 * The two lines under a game's cover (`QuickGameCard`), waiting: the name,
 * then the year and who made it. Drawn at the card's own heights, from the
 * rules that set them (`.quick-game-card h3` and `.quick-card-meta > span`):
 * 9px above the name, the name's 11px line on 1.5, 3px, then the meta's two
 * lines of 1.1 it always keeps. 52.7px in all. The library's placeholder
 * drew 38px of bars and its rows of covers landed 15px apart from the page's.
 */
export function CoverCaptionSkeleton() {
  return (
    <span className="block pt-2.25 text-11">
      <span className="flex h-[1.5em] items-center">
        <span className="skeleton-block h-3 w-[88%] rounded-4" />
      </span>
      <span className="mt-0.75 block h-[2.2em] pt-px">
        <span className="skeleton-block h-2.5 w-[70%] rounded-4" />
      </span>
    </span>
  );
}

/**
 * A whole card, waiting: the cover at 3:4 with the card's corners, and the
 * caption. It takes its width from where it is put, as the card does.
 */
export function CoverCardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <span className="skeleton-block aspect-3/4 rounded-7" />
      <CoverCaptionSkeleton />
    </div>
  );
}
