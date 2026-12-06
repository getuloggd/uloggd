"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { isListSaving, whenListSaved } from "@/features/lists/list-saves";
import { useApi } from "@/shared/hooks/use-api";
import { LoadError } from "@/components/ui/load-error";
import { useListEditing } from "@/features/lists/components/list-mode";
import {
  TierlistBoard,
  TierlistEmpty,
  TierlistSkeleton,
} from "./tierlist-board";
import { TierlistEditor } from "./tierlist-editor";
import type { TierlistResponse } from "@/features/activity/content-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

type TierlistData = TierlistResponse["data"];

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
 *   so opening it asks for the tiers with the pool, and shows the editor's
 *   placeholder (`TierlistSkeleton editing`) only until that arrives;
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
  // Somebody else saved the board while this editor had it open (0157): it
  // is read again and said so, until the reader closes the notice or leaves
  // the editor.
  const [changed, setChanged] = useState(false);
  if (seen !== editing) {
    setSeen(editing);
    setChanged(false);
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
    const notice = changed && (
      <div
        className="mb-3 flex items-start justify-between gap-3 rounded-8 border border-warning/30 bg-warning/10 py-2 pr-1 pl-3 text-12 leading-[1.45] text-fg"
        role="status"
        data-board-changed
      >
        <p className="m-0 py-1">
          <strong className="font-[650]">
            {tri(
              lang,
              "Outra pessoa mudou este quadro.",
              "Somebody else changed this board.",
              "Otra persona cambió este tablero.",
            )}
          </strong>{" "}
          {tri(
            lang,
            "Ele foi recarregado com a versão mais recente; refaça a sua última mudança.",
            "It was reloaded with the latest version; make your last change again.",
            "Se recargó con la versión más reciente; vuelve a hacer tu último cambio.",
          )}
        </p>
        <button
          type="button"
          className="grid size-8 flex-none place-items-center rounded-6 text-dim hover:bg-hover hover:text-fg pointer-coarse:size-10"
          onClick={() => setChanged(false)}
          aria-label={uiText(lang).close}
        >
          <X size={14} aria-hidden />
        </button>
      </div>
    );
    if (editor.error != null)
      return (
        <>
          {notice}
          <LoadError lang={lang} onRetry={editor.reload} />
        </>
      );
    const data = usesInitialEditor ? initial : editor.payload?.data;
    if (!data)
      return (
        <>
          {notice}
          <TierlistSkeleton
            shape={initial.tierShape}
            editing
            empty={!initial.items.length}
          />
        </>
      );
    return (
      <>
        {notice}
        <TierlistEditor
          key={visits.edit}
          listId={listId}
          initial={data}
          shape={data.tierShape ?? initial.tierShape}
          lang={lang}
          onBoardChanged={() => {
            setChanged(true);
            setVisits((current) => ({ ...current, edit: current.edit + 1 }));
          }}
        />
      </>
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
    return <TierlistEmpty shape={shape} lang={lang} />;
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
