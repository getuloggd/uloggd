"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { whenListSaved } from "@/features/lists/list-saves";

/**
 * Whether a list is being edited, read from the address.
 *
 * Switching between viewing and editing used to be a link to `?edit=1` that
 * the server answered by drawing the whole page again: the list, every cover
 * from IGDB and the owner's library, all of it already on screen. The switch
 * moves the address without the server now (see ListViewMode), and everything
 * that differs between the two modes reads it from here, so a reload or a
 * shared link still opens in the mode it was left in.
 */
export function useListEditing() {
  // Null outside the app router, when the component is drawn on its own.
  return useSearchParams()?.get("edit") === "1";
}

/** Draws its children only while the list is being edited. */
export function WhenListEditing({ children }: { children: ReactNode }) {
  return useListEditing() ? children : null;
}

/**
 * Draws its children only while the list is being read: what describes the
 * list as it stands (its statistics) steps aside while it is rearranged.
 * Only for somebody who can rearrange it (`canEdit`): a visitor who follows
 * a link with `?edit=1` is shown the board, and the server draws them the
 * page for reading, so the address alone hid what it had drawn.
 */
export function WhenListViewing({
  canEdit,
  children,
}: {
  canEdit: boolean;
  children: ReactNode;
}) {
  const editing = useListEditing();
  return canEdit && editing ? null : children;
}

/**
 * For somebody who can edit the list: asks the server for the page again
 * when the list is read after being edited, since the statistics are left
 * out of a page drawn for editing and were drawn before the edits.
 *
 * The switch back to reading only moves the address, so the page in hand
 * can be either drawing, and the server's mode comes in as
 * `drawnForEditing` (the page's own test, `canEdit && ?edit=1`, which is
 * this address's test too). It asks once the address says reading and
 * either the page was drawn for editing, or the address said editing
 * before. The first covers a save's refresh that lands after the switch
 * (Next keeps the address the switch set, so the answer drawn for editing
 * arrives on a page being read) and a page opened with `?edit=1`; the
 * second covers a switch from a page drawn for reading. Its own answer is
 * drawn for reading, so it does not ask again. It waits for the list's
 * writes on their way (`whenListSaved`), so the page it gets has them.
 */
export function RefreshWhenViewing({
  listId,
  drawnForEditing,
}: {
  listId: string;
  drawnForEditing: boolean;
}) {
  const editing = useListEditing();
  const router = useRouter();
  const wasEditing = useRef(drawnForEditing);
  useEffect(() => {
    const ask = !editing && (drawnForEditing || wasEditing.current);
    wasEditing.current = editing;
    if (!ask) return;
    let live = true;
    void whenListSaved(listId).then(() => {
      if (live) router.refresh();
    });
    return () => {
      live = false;
    };
  }, [editing, drawnForEditing, listId, router]);
  return null;
}
