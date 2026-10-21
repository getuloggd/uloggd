import {
  CardCaptionSkeleton,
  cardLineGapClass,
  cardPictureSpaceClass,
} from "@/components/shared/card-caption";
import { cn } from "@/shared/utils/utils";

/**
 * One tile of the community gallery on the home page: the picture, then the
 * caption every card about a picture wears (`card-caption.tsx`), the game's
 * name, the byline, when and how it was received, and the words, 4px apart
 * and 11px under the picture. `home-highlight-shot` stays as the specs' hook
 * and for the phone's rule that hides the tiles past the second
 * (`.home-highlight-shot:nth-child(n + 3)`).
 */
export const HIGHLIGHT_SHOT_TILE = cn(
  "home-highlight-shot grid min-w-0 content-start",
  cardLineGapClass,
);

/**
 * The gallery's grid, and the room it keeps whatever the shots are: its
 * tiles at their tallest. A tile is the picture's height
 * (`.home-highlight-photo-loading` and `.home-highlight-shot-image`,
 * clamp(104px, 9vw, 160px)), the 7px under it, a line of the name (13.5px
 * type on the page's 1.5), the byline (its 18px face, which 1.125rem holds,
 * pulled 2px up as `.list-preview-owner` pulls it), the facts with the like
 * and the comment at their end (the buttons' 24px, `REACTION_CARD_REM`), two
 * lines of the words (11.5px on 1.5) 2px under them, and its four
 * 4px gaps: the px parts in px, the type and the 7px in rem, so it follows
 * the reading size. Two rows of them 12px apart from 621px, one on a phone,
 * which shows the first two; a gallery of two shots or fewer fills one row
 * and keeps the room of one.
 *
 * The words are none, one or two lines. The room is the grid's, a minimum
 * with its rows packed at the top (`content-start`), so the recent reviews
 * under the band land where they waited and what is left over sits under
 * the last row: kept by each row instead, a row of tiles without words had
 * an empty band between it and the next one.
 */
export function highlightShotGridClass(count = 4) {
  return cn(
    "home-highlight-photo-grid content-start min-h-[calc(clamp(104px,9vw,160px)_+_16px_+_6.484375rem)]",
    count > 2 &&
      "sm:min-h-[calc(2*(clamp(104px,9vw,160px)_+_16px_+_6.484375rem)_+_12px)]",
  );
}

/**
 * The community gallery on the home page, waiting: four tiles in the grid,
 * each the picture's own frame (the same class) and the caption's lines at
 * their tallest, in the room the grid keeps. On a phone the grid shows the
 * first two, by the same rule that hides the real tiles past the second.
 */
export function HighlightShotsSkeleton() {
  return (
    <div className={highlightShotGridClass()} aria-hidden="true">
      {Array.from({ length: 4 }, (_, index) => (
        <div className={HIGHLIGHT_SHOT_TILE} key={index}>
          <span
            className={cn(
              "skeleton-block home-highlight-photo-loading",
              cardPictureSpaceClass,
            )}
          />
          <CardCaptionSkeleton
            title="w-3/4"
            byline
            facts={["w-12"]}
            reactions
            note={["w-full", "w-3/5"]}
          />
        </div>
      ))}
    </div>
  );
}
