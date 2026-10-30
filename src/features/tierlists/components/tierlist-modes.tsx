"use client";

import { useEffect, useState } from "react";
import { isListSaving, whenListSaved } from "@/features/lists/list-saves";
import { LayoutGrid } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { useApi } from "@/shared/hooks/use-api";
import { LoadError } from "@/components/ui/load-error";
import { useListEditing } from "@/features/lists/components/list-mode";
import { TierlistBoard, TierlistSkeleton } from "./tierlist-board";
import { TierlistEditor } from "./tierlist-editor";
import type { TierlistResponse } from "@/features/activity/content-types";

type TierlistData = TierlistResponse["data"];
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Where the board asks for its tiers on a visit: `visit` makes each visit
 * a question of its own, and `saved` the one asked once a save that was on
 * its way has landed, so it never joins a read sent before the save.
 */
export function boardTiersPath(listId: string, visit: number, saved: boolean) {
  return `/lists/${listId}/tiers?pool=0&visit=${visit}${saved ? "&saved=1" : ""}`;
}

/**
 * A tierlist, as a board or, for its owner, as the editor.
 *
 * The switch between them was a link the server answered by drawing the page
 * again, the tiers and every cover included, although the board on screen
 * already held all of it. The switch is a change of address now (see
 * useListEditing), and this answers it with what it has:
 *
 * - the editor also needs the games that are not on the board yet (the pool),
 *   so opening it asks for the tiers with the pool, and shows the board's
 *   skeleton only until that arrives;
 * - going back shows the board again at once, dimmed, while it is asked for
 *   afresh, so whatever was saved in the editor is what it ends up showing.
 *
 * Each visit to either side asks again, rather than reusing an answer from
 * before the last edit.
 */
export function TierlistModes({
  listId,
  initial,
  initialHasPool,
  isOwner,
  lang,
}: {
  listId: string;
  /** What the server drew the page with. */
  initial: TierlistData;
  /** Whether that already carries the pool, because the page opened editing. */
  initialHasPool: boolean;
  isOwner: boolean;
  lang: UiLang;
}) {
  const editRequested = useListEditing();
  const editing = isOwner && editRequested;
  const [seen, setSeen] = useState(editing);
  const [visits, setVisits] = useState({ edit: 0, view: 0 });
  if (seen !== editing) {
    setSeen(editing);
    setVisits((current) =>
      editing
        ? { ...current, edit: current.edit + 1 }
        : { ...current, view: current.view + 1 },
    );
  }

  // The API reads `pool` and nothing else; `visit` only makes each visit a
  // question of its own.
  const usesInitialEditor = visits.edit === 0 && initialHasPool;
  const editor = useApi<TierlistResponse>(
    editing && !usesInitialEditor
      ? `/lists/${listId}/tiers?pool=1&visit=${visits.edit}`
      : null,
  );
  // Leaving the editor sends what its autosave had not sent yet
  // (`list-saves.ts`), and the board is asked for at once, so the answer can
  // be the board from before that save. When one was on its way, the board
  // is asked for again once it has landed, at an address of its own
  // (`boardTiersPath`): asked again at the same one, the read joined the
  // first, still on its way (`api.get` shares a read in flight), and kept
  // the board from before the save, once in three on a phone.
  const [savedVisit, setSavedVisit] = useState(0);
  useEffect(() => {
    if (editing || visits.view === 0 || !isListSaving(listId)) return;
    const visit = visits.view;
    let live = true;
    void whenListSaved(listId).then(() => {
      if (live) setSavedVisit(visit);
    });
    return () => {
      live = false;
    };
  }, [editing, visits.view, listId]);
  const board = useApi<TierlistResponse>(
    !editing && visits.view > 0
      ? boardTiersPath(listId, visits.view, savedVisit === visits.view)
      : null,
    { keepPrevious: true },
  );

  if (editing) {
    if (editor.error != null)
      return <LoadError lang={lang} onRetry={editor.reload} />;
    const data = usesInitialEditor ? initial : editor.payload?.data;
    if (!data) return <TierlistSkeleton shape={initial.tierShape} />;
    return (
      <TierlistEditor
        key={visits.edit}
        listId={listId}
        initial={data}
        shape={data.tierShape ?? initial.tierShape}
        lang={lang}
      />
    );
  }

  const data = board.payload?.data ?? initial;
  // The shape is fixed when the list is made; a read answered by a replica
  // still on the build before pyramids says none, so the page's stands.
  const shape = data.tierShape ?? initial.tierShape;
  if (board.invalidated)
    return <LoadError lang={lang} onRetry={board.reload} />;
  const refreshing = visits.view > 0 && (board.loading || board.stale);
  if (!data.items.length && !refreshing && board.error == null)
    return (
      <EmptyState
        icon={LayoutGrid}
        title={tri(lang, "Tierlist vazia", "Empty tierlist", "Tierlist vacía")}
        lead={tri(
          lang,
          "Nenhum jogo classificado ainda.",
          "No games ranked yet.",
          "Ningún juego clasificado todavía.",
        )}
      />
    );
  return (
    <>
      {board.error != null && <LoadError lang={lang} onRetry={board.reload} />}
      {(data.items.length > 0 || board.error == null) && (
        <div data-stale={refreshing || undefined}>
          <TierlistBoard
            tiers={data.tiers}
            items={data.items}
            lang={lang}
            linkGames
            shape={shape}
          />
        </div>
      )}
    </>
  );
}
