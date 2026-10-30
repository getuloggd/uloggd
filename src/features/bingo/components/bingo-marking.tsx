"use client";

import { ListChecks, RotateCcw } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { statusPillClass } from "@/components/ui/status-pill";
import {
  bingoStatus,
  playedItems,
  type BingoCells,
} from "@/features/bingo/bingo-lines";
import {
  bingoCountClass,
  bingoMarkingBarClass,
  bingoVisitorNoteClass,
} from "@/features/bingo/bingo-classes";
import { BingoBoard } from "@/features/bingo/components/bingo-board";
import type { BingoMarksSave } from "@/features/bingo/use-bingo-marks";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The card for reading, with the reader's own marks: the count of games
 * they marked out of 24 ("12/24 marcados") over the card, "BINGO!" in gold
 * once a row, a column or a diagonal is complete (and how many, past one),
 * and the board, each game a switch.
 *
 * A signed-in reader has "Marcar os que joguei", which marks every game on
 * the card they have played, as the list's played count reads their library
 * (completed, on hold or dropped); it waits, switched off, while there is
 * nothing more it would mark. A visitor is told their marks stay in this
 * browser. A refused save says so under the row, with a way to send the
 * marks again; they stay on the card meanwhile.
 */
export function BingoMarking({
  cells,
  marks,
  marked,
  played,
  signedIn,
  save,
  onToggle,
  onAdd,
  onRetry,
  lang,
}: {
  cells: BingoCells;
  marks: ReadonlySet<string>;
  /** The marks by cell (`markedCells`). */
  marked: readonly boolean[];
  /** The games the reader has played, by igdb id. */
  played: ReadonlySet<number>;
  signedIn: boolean;
  save: BingoMarksSave;
  onToggle: (itemId: string) => void;
  onAdd: (itemIds: string[]) => void;
  onRetry: () => void;
  lang: UiLang;
}) {
  const status = bingoStatus(cells, marked);
  const unmarked = signedIn
    ? playedItems(cells, played).filter((id) => !marks.has(id))
    : [];
  const lines = status.lines.length;
  return (
    <section
      aria-label={tri(lang, "Sua cartela", "Your card", "Tu cartón")}
      data-bingo-marking
    >
      <div className={bingoMarkingBarClass}>
        <p className={bingoCountClass} role="status" data-bingo-count>
          <span>
            <strong className="font-semibold text-fg tabular-nums">
              {status.count}/{status.total}
            </strong>{" "}
            {tri(lang, "marcados", "marked", "marcados")}
          </span>
          {lines > 0 && (
            <span
              className={statusPillClass({
                className:
                  "h-6 border-gold/40 bg-gold/10 px-2.5 text-11 text-gold",
              })}
              data-bingo-win
            >
              BINGO!
            </span>
          )}
          {lines > 1 && (
            <span className="text-12 text-muted">
              {tri(
                lang,
                `${lines} linhas completas`,
                `${lines} lines complete`,
                `${lines} líneas completas`,
              )}
            </span>
          )}
        </p>
        {signedIn ? (
          <button
            type="button"
            data-ui
            className={buttonClass({ size: "sm" })}
            disabled={!unmarked.length}
            onClick={() => onAdd(unmarked)}
          >
            <ListChecks size={14} aria-hidden />
            {tri(
              lang,
              "Marcar os que joguei",
              "Mark the ones I played",
              "Marcar los que jugué",
            )}
          </button>
        ) : (
          <span className={bingoVisitorNoteClass}>
            {tri(
              lang,
              "Suas marcações ficam só neste navegador.",
              "Your marks stay in this browser only.",
              "Tus marcas quedan solo en este navegador.",
            )}
          </span>
        )}
      </div>
      {(save === "failed" || save === "limited") && (
        <p
          className="mx-auto mb-2.5 flex w-full max-w-145 min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-10 border border-danger/30 bg-danger/10 px-3 py-2 text-12 text-danger"
          role="alert"
        >
          <span className="min-w-0 flex-1">
            {save === "limited"
              ? tri(
                  lang,
                  "Muitas marcações em pouco tempo. Espere um pouco e tente de novo.",
                  "Too many marks in a short time. Wait a moment and try again.",
                  "Demasiadas marcas en poco tiempo. Espera un momento e inténtalo de nuevo.",
                )
              : tri(
                  lang,
                  "Não foi possível salvar suas marcações.",
                  "Could not save your marks.",
                  "No se pudieron guardar tus marcas.",
                )}
          </span>
          <button
            type="button"
            data-ui
            className={buttonClass({
              tone: "danger",
              size: "sm",
              className: "flex-none",
            })}
            onClick={onRetry}
          >
            <RotateCcw size={13} aria-hidden />
            {tri(lang, "Tentar de novo", "Try again", "Intentar de nuevo")}
          </button>
        </p>
      )}
      <BingoBoard
        cells={cells}
        marked={marked}
        onLine={status.onLine}
        onToggle={(cell) => {
          const game = cells[cell];
          if (game && !game.pending) onToggle(game.itemId);
        }}
        lang={lang}
      />
    </section>
  );
}
