"use client";

import { Grid3x3 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import {
  bingoGameCount,
  bingoItemIds,
  markedCells,
  type BingoCells,
} from "@/features/bingo/bingo-lines";
import { forgetBingo, publishBingo } from "@/features/bingo/bingo-snapshot";
import { BingoEditor } from "@/features/bingo/components/bingo-editor";
import { BingoMarking } from "@/features/bingo/components/bingo-marking";
import { useBingoMarks } from "@/features/bingo/use-bingo-marks";
import { useListEditing } from "@/features/lists/components/list-mode";
import {
  listPlayedSummary,
  type ListViewerState,
} from "@/features/lists/components/list-played-stats";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * A bingo card, as the card a reader marks or, for its owner and the people
 * they invited, as the editor, switched by the address as a tier list's
 * board is (`useListEditing`, `TierlistModes`).
 *
 * The card the server drew is the start; the editor's changes are shown on
 * it at once and written behind (`BingoEditor`), so going back to reading
 * shows the card as it was left, and the page asked for again after the
 * last write (`RefreshWhenViewing`) brings the server's own. A newer card
 * from the server replaces the one on screen unless a write is still on
 * its way, which the screen is ahead of: that card may not hold the write
 * either, so it is asked for again once the writes settle rather than
 * shown, and the one that comes then is.
 *
 * The reader's marks belong to this, not to either side
 * (`useBingoMarks`): they stay while the card is edited, and the card and
 * the marks are handed to the header's "Baixar" as they change
 * (`bingo-snapshot.ts`).
 */
export function BingoModes({
  listId,
  initialCells,
  initialMarks,
  viewerStates,
  signedIn,
  canEdit,
  isOwner,
  lang,
}: {
  listId: string;
  /** The card as the server drew it. */
  initialCells: BingoCells;
  /** The signed-in reader's marks (`viewer_marks`). */
  initialMarks: string[];
  /** The reader's library rows for the card's games. */
  viewerStates: ListViewerState[];
  signedIn: boolean;
  /** The owner or a collaborator. */
  canEdit: boolean;
  isOwner: boolean;
  lang: UiLang;
}) {
  const editing = useListEditing() && canEdit;
  const router = useRouter();
  const [cells, setCells] = useState(initialCells);
  const [seenCells, setSeenCells] = useState(initialCells);
  const [writing, setWriting] = useState(0);
  // A card the server sent while a write was out, and so not shown: the
  // editor asked for it because the screen was behind (a full card, a
  // taken cell), and dropping it left the screen behind until the editor
  // was left.
  const [owed, setOwed] = useState(false);
  if (initialCells !== seenCells) {
    setSeenCells(initialCells);
    setOwed(writing > 0);
    if (writing === 0) setCells(initialCells);
  }
  useEffect(() => {
    if (owed && writing === 0) router.refresh();
  }, [owed, writing, router]);

  const cardIds = useMemo(() => bingoItemIds(cells), [cells]);
  const marks = useBingoMarks({
    listId,
    signedIn,
    initial: initialMarks,
    cardIds,
  });
  const marked = useMemo(
    () => markedCells(cells, marks.marks),
    [cells, marks.marks],
  );
  // "Played" as the list's played count reads it: completed, on hold or
  // dropped, the statuses that say a game was played at all.
  const played = useMemo(
    () =>
      new Set(
        viewerStates
          .filter(
            (state) => listPlayedSummary([state.igdb_id], [state]).played > 0,
          )
          .map((state) => state.igdb_id),
      ),
    [viewerStates],
  );

  useEffect(() => {
    const snapshot = { cells, marked };
    publishBingo(listId, snapshot);
    return () => forgetBingo(listId, snapshot);
  }, [listId, cells, marked]);

  if (editing)
    return (
      <BingoEditor
        listId={listId}
        cells={cells}
        onCells={setCells}
        writing={writing}
        onWriting={(change) => setWriting((count) => count + change)}
        isOwner={isOwner}
        lang={lang}
      />
    );

  if (!bingoGameCount(cells))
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

  return (
    <BingoMarking
      cells={cells}
      marks={marks.marks}
      marked={marked}
      played={played}
      signedIn={signedIn}
      save={marks.save}
      onToggle={marks.toggle}
      onAdd={marks.add}
      onRetry={marks.retry}
      lang={lang}
    />
  );
}
