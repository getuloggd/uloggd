"use client";

import { readBingo } from "@/features/bingo/bingo-snapshot";
import { BoardDownload } from "@/features/lists/components/board-download";
import {
  bingoLines,
  type BoardImageAuthor,
  type BoardImageBingoModel,
} from "@/features/lists/export/board-image-model";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * A bingo card's "Baixar": the card as this reader sees it, their own marks
 * stamped and their completed lines edged, as the page shows it at the
 * moment the dialog opens (`bingo-snapshot.ts`). The tier lists' loader
 * reads the board from the API; a card's marks live in this browser for a
 * visitor and change faster than they are saved for anybody, so the
 * picture is drawn from the card on screen.
 */
export function BingoDownload({
  listId,
  name,
  author,
  lang,
}: {
  listId: string;
  name: string;
  author: BoardImageAuthor;
  lang: UiLang;
}) {
  async function load(signal: AbortSignal): Promise<BoardImageBingoModel> {
    const { cells, marked } = await readBingo(listId, signal);
    return {
      shape: "bingo",
      title: name,
      author,
      cells: cells.map((game) =>
        game ? { url: game.coverUrl, name: game.name } : null,
      ),
      marked,
      lines: bingoLines(marked),
    };
  }
  return <BoardDownload name={name} lang={lang} load={load} />;
}
