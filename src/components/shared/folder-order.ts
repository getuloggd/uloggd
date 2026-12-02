/**
 * The positions to write after a folder moves one place earlier or later in
 * its owner's order, renumbered from zero, so a shelf that was never ordered
 * (every folder at 0, the order of their making) does not keep whatever its
 * rows held; only the folders whose number changes are returned. Nothing,
 * when the move would leave the ends.
 *
 * A plain module, beside the file browser that offers the move, for both the
 * lists' folders and the gallery's and for its unit test.
 */
export function folderOrderAfterMove<
  T extends { id: string; position: number },
>(folders: readonly T[], index: number, by: -1 | 1) {
  const target = index + by;
  if (index < 0 || target < 0 || target >= folders.length) return [];
  const next = [...folders];
  [next[index], next[target]] = [next[target], next[index]];
  return next.flatMap((folder, at) =>
    folder.position === at ? [] : [{ id: folder.id, position: at }],
  );
}
