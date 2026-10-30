import Image from "next/image";
import { BINGO_CELLS, BINGO_FREE_CELL } from "@/features/lists/lists-types";
import { SafeImage } from "@/features/media/components/safe-image";
import { cn } from "@/shared/utils/utils";

/**
 * A bingo card in a list card's frame: its five columns across the frame's
 * whole width, the free centre (the uloggd mark on the accent's wash) in
 * the frame's middle, and the card cut above and below by the frame, so
 * the middle row shows whole between halves of the rows over and under it.
 * The cells are square here, where the board's are a cover's 3:4: at 5:2 a
 * frame holds two rows of squares, which shows the card as a grid going on
 * past its edges, where 3:4 cells showed one row and slivers, a strip of
 * covers more than a card.
 *
 * It fills the frame, as the owner asked of the miniatures (2026-10-20,
 * "claramente tem espaço para preencher mais"): about 50px a cell in a
 * 266px card and 30px in a phone's two to a row. A cell without a game is
 * the raised fill, as a blank in a collection's fan is; a card with no
 * games at all still draws its grid and its centre, which is what says
 * "bingo" before any game does.
 *
 * `cells` are the preview's (`ListPreview.bingoCells`, 25 in order, the
 * centre null); an answer without them draws an empty card. `className` is
 * the card's frame (`listPreviewFrameClass`), handed in by the card, which
 * imports this file, so the frame stays the one every card's picture shares.
 */
export function ListPreviewBingo({
  cells,
  className,
  draft = false,
}: {
  cells: readonly ({
    url: string;
    fallbackUrl?: string;
    name?: string;
  } | null)[];
  className: string;
  /** Being made: dimmed, as a draft's fan and board are. */
  draft?: boolean;
}) {
  return (
    <span
      className={cn(
        className,
        "relative block bg-inset",
        draft && "opacity-72",
      )}
      aria-hidden
      data-bingo-preview
    >
      <span className="absolute inset-x-1 top-1/2 grid -translate-y-1/2 grid-cols-5 gap-0.5">
        {Array.from({ length: BINGO_CELLS }, (_, index) => {
          if (index === BINGO_FREE_CELL)
            return (
              <span
                key={index}
                className="grid aspect-square min-w-0 place-items-center rounded-4 border border-brand/30 bg-brand-wash"
              >
                <Image
                  className="block aspect-square h-auto w-1/2 rounded-[22%] object-cover"
                  src="/logo-mark.webp"
                  alt=""
                  width={48}
                  height={48}
                />
              </span>
            );
          const cover = cells[index];
          return cover ? (
            <span
              key={index}
              className="relative aspect-square min-w-0 overflow-hidden rounded-4 bg-raised"
            >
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
            <span
              key={index}
              className="list-preview-blank aspect-square min-w-0 rounded-4 border border-edge bg-raised"
            />
          );
        })}
      </span>
    </span>
  );
}
