import { cn } from "@/shared/utils/utils";
import { CardCaptionSkeleton } from "@/components/shared/card-caption";
import { listPreviewFrameClass } from "./list-preview-card";

/**
 * A shelf of preview cards, waiting: each card's frame (the picture's own,
 * `listPreviewFrameClass`, so it is the size the fan or the board lands
 * at) and the caption's lines at their heights (`CardCaptionSkeleton`): the
 * name, the facts on one line with the like and the comment at its end, at
 * the buttons' 24px whatever the width (the card keeps its facts on one
 * line, so no width wraps them to a second line the placeholder would not
 * know about), and a line of the description.
 *
 * Drawn by the route's `loading.tsx` and again by the collection when a
 * filter is asked for with nothing on screen yet, so the two moments show
 * the same placeholder. Lists and awards share the card, so they share this.
 * It drew a bare fan of five covers, 86% of the card's width and 11px over
 * the name, where the card now has a panel the card's width.
 */
export function ListCardsSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="lists-row" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <ListCardSkeleton key={index} />
      ))}
    </div>
  );
}

/**
 * One preview card, waiting, in whatever row holds the cards (the lists
 * page's, a profile's lists block).
 */
export function ListCardSkeleton() {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <span className={cn("skeleton-block", listPreviewFrameClass)} />
      <CardCaptionSkeleton
        facts={["w-10", "w-12"]}
        reactions
        note={["w-[86%]"]}
      />
    </div>
  );
}
