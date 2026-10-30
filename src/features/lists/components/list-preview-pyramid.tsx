import type { ReactNode } from "react";
import { SafeImage } from "@/features/media/components/safe-image";
import { PYRAMID_ROWS } from "@/features/lists/lists-types";
import { pyramidCapacity } from "@/features/tierlists/pyramid";
import {
  tierColorStyle,
  tierNameClass,
} from "@/features/tierlists/tier-board-classes";
import { cn } from "@/shared/utils/utils";

/**
 * Where each row of the pyramid sits in the frame's twelve columns, top
 * first: the k-th row is k + 1 places of two columns each (its colour
 * block and its k games), centred, so the bottom row spans the frame and
 * the rows step in by one column a side. Literal, for Tailwind.
 */
const ROW_SPANS = [
  "col-start-5 col-span-4",
  "col-start-4 col-span-6",
  "col-start-3 col-span-8",
  "col-start-2 col-span-10",
  "col-start-1 col-span-12",
];

/** The row's own columns: its block and its places, all one width. */
const ROW_PLACES = [
  "grid-cols-2",
  "grid-cols-3",
  "grid-cols-4",
  "grid-cols-5",
  "grid-cols-6",
];

/**
 * A pyramid tier list in a list card's frame: its five rows, top to
 * bottom, each the board's row in miniature (the tint, the colour block
 * with the name sized by the row's height, `tierNameClass(…, "card")`) and
 * exactly its places, the empty ones outlined, so the card shows the shape
 * however few games it holds (`getTierlistPreviews` sends all five rows,
 * the empty ones included).
 *
 * It fills the frame, as the owner asked of the miniatures (2026-10-20,
 * "claramente tem espaço para preencher mais"): the bottom row spans its
 * whole width and the five rows share its height, so a place is a sixth of
 * the frame wide, about 42 by 17px in a 266px card and 26 by 16px in a
 * phone's two to a row. A cover at 3:4 in rows that short was 13px wide,
 * a third of the frame, so each cover fills its place and is cropped to
 * it, as the fan's covers are cropped to theirs.
 *
 * `className` is the card's frame (`listPreviewFrameClass`), handed in by
 * the card, which imports this file, so the frame stays the one every
 * card's picture shares.
 */
export function ListPreviewPyramid({
  rows,
  className,
  empty,
  draft = false,
}: {
  rows: {
    label: string;
    color: string;
    covers: { url: string; fallbackUrl?: string }[];
  }[];
  className: string;
  /** The kind's mark, across the frame, for a pyramid with no rows. */
  empty: ReactNode;
  /** Being made: dimmed, as a draft's fan and board are. */
  draft?: boolean;
}) {
  const shown = rows.slice(0, PYRAMID_ROWS);
  return (
    <span
      className={cn(
        className,
        "grid grid-cols-12 grid-rows-5 gap-y-0.75 bg-inset p-1",
        draft && "opacity-72",
      )}
      aria-hidden
      data-pyramid
    >
      {shown.length ? (
        shown.map((row, index) => {
          const capacity = pyramidCapacity(index);
          const covers = row.covers.slice(0, capacity);
          return (
            <span
              className={cn(
                "grid min-h-0 min-w-0 overflow-hidden rounded-5 bg-[color-mix(in_srgb,var(--tier)_10%,var(--color-panel))] [container-type:size]",
                ROW_SPANS[index],
                ROW_PLACES[index],
              )}
              style={tierColorStyle(row.color)}
              key={index}
            >
              <span className="flex min-w-0 items-center justify-center overflow-hidden bg-(--tier) px-0.5 text-center text-(--tier-ink)">
                <span className={tierNameClass(row.label, "card")}>
                  {row.label}
                </span>
              </span>
              {Array.from({ length: capacity }, (_, place) => {
                const cover = covers[place];
                return (
                  <span className="min-h-0 min-w-0 p-px" key={place}>
                    {cover ? (
                      <span className="relative block size-full overflow-hidden rounded-2 bg-raised">
                        <SafeImage
                          src={cover.url}
                          fallbackSrc={cover.fallbackUrl}
                          alt=""
                          fill
                          sizes="64px"
                          className="object-cover"
                        />
                      </span>
                    ) : (
                      <span className="block size-full rounded-2 border border-dashed border-[color-mix(in_srgb,var(--tier)_45%,var(--color-edge))]" />
                    )}
                  </span>
                );
              })}
            </span>
          );
        })
      ) : (
        <span className="list-preview-blank col-span-full row-span-full grid place-items-center rounded-6 bg-raised text-muted">
          {empty}
        </span>
      )}
    </span>
  );
}
