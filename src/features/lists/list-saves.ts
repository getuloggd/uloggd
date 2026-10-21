/**
 * Writes to a list still on their way, in this tab, so what reads the list
 * back after an edit waits for them rather than racing them.
 *
 * The tierlist editor saves a moment after the last change, and leaving it
 * sends whatever that moment had not sent yet (`TierlistEditor`). The board
 * that replaces it asks for the tiers again, and the page is asked for
 * again for its statistics (`RefreshWhenViewing`); both used to go at once,
 * so they could read the list from before the last save. They wait on
 * `whenListSaved` now. Writes to one list are chained, each starting after
 * the one before has settled, because a tierlist's save replaces the whole
 * board and an older one landing last would undo the newer.
 *
 * Only ever touched from effects and event handlers, never while rendering,
 * so a server render, which imports the module too, holds nothing here.
 */
const pending = new Map<string, Promise<void>>();

/**
 * Sends `write` after the list's earlier writes have settled, and returns
 * its own answer; whatever reads the list next waits for it too.
 */
export function queueListSave<T>(
  listId: string,
  write: () => Promise<T>,
): Promise<T> {
  const before = pending.get(listId) ?? Promise.resolve();
  const answer = before.then(write);
  const settled = answer.then(
    () => undefined,
    () => undefined,
  );
  pending.set(listId, settled);
  void settled.then(() => {
    if (pending.get(listId) === settled) pending.delete(listId);
  });
  return answer;
}

/** Resolves once every write to the list sent so far has settled. */
export function whenListSaved(listId: string): Promise<void> {
  return pending.get(listId) ?? Promise.resolve();
}

/** Whether a write to the list is still on its way. */
export function isListSaving(listId: string) {
  return pending.has(listId);
}
