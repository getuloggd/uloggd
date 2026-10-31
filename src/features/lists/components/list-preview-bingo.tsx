import Image from "next/image";
import { BINGO_CELLS, BINGO_FREE_CELL } from "@/features/lists/lists-types";
import { SafeImage } from "@/features/media/components/safe-image";
import { cn } from "@/shared/utils/utils";

/**
 * A bingo card in a list card's frame: the whole card, its five columns
 * across the frame's width and its five rows down its height, the free
 * centre (the uloggd mark on the accent's wash) in the middle.
 *
 * It fills the frame, as the owner asked of the miniatures (2026-10-20,
 * "claramente tem espaço para preencher mais"), and every cell is in it: a
 * place is a fifth of the frame each way, about 50 by 18px in a 266px card
 * and 31 by 17px in a phone's two to a row, so each cover fills its place
 * and is cropped to it, as the pyramid's are. Square cells centred in the
 * frame made a card up to two and a half frames tall: the first and last
 * rows fell outside it, and a card with its first three games, which is
 * where "Adicionar jogos" puts them, looked like an empty one. The mark is
 * sized by its cell (a size container, three quarters of its height), so it
 * stays inside it at any card's width.
 *
 * A cell without a game is the raised fill, as a blank in a collection's
 * fan is; a card with no games at all still draws its grid and its centre,
 * which is what says "bingo" before any game does.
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
        "grid grid-cols-5 grid-rows-5 gap-0.5 bg-inset p-1",
        draft && "opacity-72",
      )}
      aria-hidden
      data-bingo-preview
    >
      {Array.from({ length: BINGO_CELLS }, (_, index) => {
        if (index === BINGO_FREE_CELL)
          return (
            <span
              key={index}
              className="grid min-h-0 min-w-0 place-items-center rounded-4 border border-brand/30 bg-brand-wash [container-type:size]"
            >
              <Image
                className="block size-[min(75cqh,75cqw)] rounded-[22%] object-cover"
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
            className="relative min-h-0 min-w-0 overflow-hidden rounded-4 bg-raised"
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
            className="list-preview-blank min-h-0 min-w-0 rounded-4 border border-edge bg-raised"
          />
        );
      })}
    </span>
  );
}
