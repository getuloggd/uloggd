import { Check, Grid3x3 } from "lucide-react";
import Image from "next/image";
import { EmptyState } from "@/components/shared/empty-state";
import { Toggle } from "@/components/ui/toggle";
import { Tooltip } from "@/components/ui/tooltip";
import { BINGO_CELLS, BINGO_FREE_CELL } from "@/features/lists/lists-types";
import { SafeImage } from "@/features/media/components/safe-image";
import {
  bingoCardClass,
  bingoCellClass,
  bingoCountClass,
  bingoEditorActionsClass,
  bingoEditorBarClass,
  bingoEditorHintClass,
  bingoEmptyCellClass,
  bingoFreeCellClass,
  bingoFreeMarkClass,
  bingoFreeWordClass,
  bingoGridClass,
  bingoLineRingClass,
  bingoMarkingBarClass,
  bingoVisitorNoteClass,
} from "@/features/bingo/bingo-classes";
import {
  cellPlace,
  type BingoCells,
  type BingoGame,
} from "@/features/bingo/bingo-lines";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** "Livre", the free centre's word. */
export function freeWord(lang: UiLang) {
  return tri(lang, "Livre", "Free", "Libre");
}

/** Where a cell is, as a screen reader says it: "linha 2, coluna 3". */
export function cellPlaceLabel(cell: number, lang: UiLang) {
  const { row, column } = cellPlace(cell);
  return tri(
    lang,
    `linha ${row}, coluna ${column}`,
    `row ${row}, column ${column}`,
    `fila ${row}, columna ${column}`,
  );
}

/**
 * The free centre: the uloggd mark and "Livre", always marked. The mark is
 * the 96px copy the sidebar draws, at an explicit size that follows the
 * cell. `onLine` edges it with the line it completes.
 */
export function BingoFreeCell({
  lang,
  onLine = false,
}: {
  lang: UiLang;
  onLine?: boolean;
}) {
  return (
    <span
      className={bingoFreeCellClass}
      data-bingo-free
      data-line={onLine || undefined}
    >
      <Image
        className={bingoFreeMarkClass}
        src="/logo-mark.webp"
        alt=""
        width={48}
        height={48}
        draggable={false}
      />
      <span className={bingoFreeWordClass}>{freeWord(lang)}</span>
      {onLine && <span className={bingoLineRingClass} aria-hidden />}
    </span>
  );
}

/**
 * A game's cover filling its cell, or its name on the cell's fill when the
 * catalogue no longer has a picture for it.
 */
export function BingoCover({ game }: { game: BingoGame }) {
  return game.coverUrl ? (
    <SafeImage
      src={game.coverUrl}
      fallbackSrc={game.fallbackUrl}
      alt=""
      fill
      sizes="(min-width: 621px) 112px, 20vw"
      unoptimized
      draggable={false}
      className="object-cover"
    />
  ) : (
    <span className="absolute inset-0 grid place-items-center bg-raised p-1 text-center text-10 leading-tight font-semibold text-dim [overflow-wrap:anywhere] sm:text-11">
      {game.name}
    </span>
  );
}

/**
 * The read-only card, for every reader: the 24 games in their cells around
 * the free centre, each a switch the reader marks on their own card (a
 * `Toggle`, `aria-pressed`), the mark being the accent laid over the cover
 * with a check in its middle. A cell on a completed line, the centre
 * included, is edged in gold. An empty cell is a quiet dashed outline and
 * cannot be marked.
 *
 * Without `onToggle` the games are pictures only. `[data-bingo-board]`,
 * `[data-bingo-cell]` and `[data-bingo-free]` are the specs' hooks; no
 * stylesheet names them.
 */
export function BingoBoard({
  cells,
  marked,
  onLine,
  onToggle,
  lang,
}: {
  cells: BingoCells;
  /** The reader's marks by cell (`markedCells`). */
  marked?: readonly boolean[];
  /** The cells on a completed line (`bingoStatus`). */
  onLine?: ReadonlySet<number>;
  onToggle?: (cell: number) => void;
  lang: UiLang;
}) {
  return (
    <div className={bingoCardClass} data-bingo-board>
      <div className={bingoGridClass}>
        {Array.from({ length: BINGO_CELLS }, (_, cell) => {
          if (cell === BINGO_FREE_CELL)
            return (
              <BingoFreeCell
                key={cell}
                lang={lang}
                onLine={onLine?.has(cell)}
              />
            );
          const game = cells[cell];
          if (!game)
            return (
              <span
                key={cell}
                className={bingoEmptyCellClass}
                data-bingo-cell={cell}
              />
            );
          const line = onLine?.has(cell) ?? false;
          const label = `${game.name} (${cellPlaceLabel(cell, lang)})`;
          return (
            <Tooltip key={cell} label={game.name}>
              {onToggle ? (
                <Toggle
                  pressed={Boolean(marked?.[cell])}
                  onPressedChange={() => onToggle(cell)}
                  aria-label={label}
                  data-bingo-cell={cell}
                  data-line={line || undefined}
                  className={cn(
                    bingoCellClass,
                    "group/cell bg-raised p-0 select-none [-webkit-touch-callout:none]",
                  )}
                >
                  <BingoCover game={game} />
                  <BingoStamp />
                  {line && <span className={bingoLineRingClass} aria-hidden />}
                </Toggle>
              ) : (
                <span
                  className={cn(bingoCellClass, "bg-raised")}
                  data-bingo-cell={cell}
                  data-line={line || undefined}
                  role="img"
                  aria-label={label}
                >
                  <BingoCover game={game} />
                  {line && <span className={bingoLineRingClass} aria-hidden />}
                </span>
              )}
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}

/**
 * A marked cell's stamp: the accent over the cover and a check in a disc,
 * shown while the toggle around it is pressed. It settles in as the press
 * lands (a press state, which the reduced-motion stop leaves still).
 */
function BingoStamp() {
  return (
    <>
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-brand/45 opacity-0 transition-opacity duration-(--motion-quick) ease-(--ease-out) group-data-pressed/cell:opacity-100"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 grid size-7 -translate-1/2 scale-75 place-items-center rounded-full bg-brand text-white opacity-0 shadow-[0_2px_10px_rgb(0_0_0/0.35)] transition-[opacity,scale] duration-(--motion-quick) ease-(--ease-out) group-data-pressed/cell:scale-100 group-data-pressed/cell:opacity-100 sm:size-10"
      >
        <Check className="size-4 sm:size-5.5" strokeWidth={3} />
      </span>
    </>
  );
}

/**
 * What a card without games says to its readers, in place of the card. The
 * page draws it as the card's placeholder too when the list says it holds
 * no games, so nothing moves when the card arrives.
 */
export function BingoEmpty({ lang }: { lang: UiLang }) {
  return (
    <EmptyState
      icon={Grid3x3}
      title={tri(lang, "Bingo vazio", "Empty bingo", "Bingo vacío")}
      lead={tri(
        lang,
        "Nenhum jogo na cartela ainda.",
        "No games on the card yet.",
        "Ningún juego en el cartón todavía.",
      )}
    />
  );
}

/**
 * The card while its games load, in the board's own classes: the reader's
 * row over it (the count's line, then the button a signed-in reader has or
 * the visitor's line, under it on a phone), then 25 cells as tall as the
 * card's, so nothing moves when the games arrive. Opened to be edited (a
 * new card always is, from the create form), it is the editor's frame
 * instead: the hint's panel over the card and the "Adicionar jogos" row
 * under it, in the editor's classes.
 */
export function BingoSkeleton({
  signedIn = false,
  editing = false,
}: {
  signedIn?: boolean;
  /** Drawn for the editor (`?edit=1` and the reader may edit). */
  editing?: boolean;
}) {
  return (
    <div aria-busy="true" aria-hidden data-bingo-board>
      {editing ? (
        <div className={bingoEditorBarClass}>
          <span
            className={cn(
              bingoEditorHintClass,
              "flex flex-col justify-center gap-1.5",
            )}
          >
            <span className="skeleton-block h-3 w-full max-w-80 rounded-4" />
            <span className="skeleton-block h-3 w-2/3 max-w-52 rounded-4" />
          </span>
          <span className="skeleton-block h-3.5 w-10 flex-none rounded-4" />
        </div>
      ) : (
        <div className={bingoMarkingBarClass}>
          <span className={bingoCountClass}>
            <span className="skeleton-block h-4 w-28 rounded-4" />
          </span>
          {signedIn ? (
            <span className="skeleton-block h-8 w-44 rounded-8 pointer-coarse:h-10" />
          ) : (
            <span
              className={cn(bingoVisitorNoteClass, "flex h-4 items-center")}
            >
              <span className="skeleton-block h-3 w-52 rounded-4" />
            </span>
          )}
        </div>
      )}
      <div className={bingoCardClass}>
        <div className={bingoGridClass}>
          {Array.from({ length: BINGO_CELLS }, (_, cell) => (
            <span
              key={cell}
              className={cn(bingoCellClass, "skeleton-block rounded-6")}
            />
          ))}
        </div>
      </div>
      {editing && (
        <div className={bingoEditorActionsClass}>
          <span className="skeleton-block h-10 w-36 rounded-8" />
        </div>
      )}
    </div>
  );
}
