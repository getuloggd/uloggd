import { listPreviewFrameClass } from "@/features/lists/components/list-preview-card";
import {
  CardCaptionSkeleton,
  cardLineGapClass,
} from "@/components/shared/card-caption";
import { cn } from "@/shared/utils/utils";

/**
 * The row of featured reviews on the home page, under the popular lists:
 * the lists' grid (`home-highlight-list-grid`, three cards 16px apart, a row
 * that scrolls on a phone) and a review card's room at its tallest, as
 * `HIGHLIGHT_LIST_ROW` keeps a list card's.
 *
 * A `ReviewPreviewCard` is a list card's frame and caption with the name on
 * one line, the game's: so its tallest is the frame (the card's width at
 * 5:2, never under 104px, a third of the row less its two 16px gaps, read
 * from the box around the row), then one line of the name (13.5px on the
 * page's 1.5), the byline (its 18px face, pulled 2px up), the facts at the
 * like's and the comment's 24px (`REACTION_CARD_REM`), two lines of the
 * words (11.5px on 1.5) 2px under them, the frame's 7px and the cards' 4px
 * gaps: 16px and 6.484375rem beside the frame, the shots' tile's lines. A
 * review with no words, or one line of them, is shorter, and the row keeps
 * the room anyway, so the gallery under it on a narrower window lands where
 * it waited.
 */
export const HIGHLIGHT_REVIEW_ROW =
  "auto-rows-[minmax(calc(max((100cqw_-_32px)*2/15,104px)_+_16px_+_6.484375rem),auto)]";

/**
 * The featured reviews, waiting: three cards in that row, each the frame
 * and the caption's lines at their heights (one line of the name, the
 * byline, the time with the buttons at its end, two lines of the words), in
 * the box the row measures. Its lines are the card's 4px apart, in px as the
 * card's are (`cardLineGapClass`), so it is the row's height at every reading
 * size rather than taller at a larger one.
 */
export function HighlightReviewsSkeleton() {
  return (
    <div className="@container" aria-hidden="true">
      <div
        className={cn(
          "home-highlight-list-grid *:self-start",
          HIGHLIGHT_REVIEW_ROW,
        )}
      >
        {Array.from({ length: 3 }, (_, index) => (
          <div
            className={cn("grid min-w-0 content-start", cardLineGapClass)}
            key={index}
          >
            <span className={cn("skeleton-block", listPreviewFrameClass)} />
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
    </div>
  );
}
