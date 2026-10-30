import type { BingoCells } from "@/features/bingo/bingo-lines";

/**
 * The card on screen and the reader's marks on it, for the "Baixar" in the
 * page's header to draw.
 *
 * The header goes out before the card: the card waits for the catalogue's
 * covers under its own Suspense, and the editor and the reader's marks then
 * change it in the browser without the server. So the button does not read
 * the card from the page's props; the card hands over what it shows each
 * time it changes, and the picture is drawn from the newest. Opened before
 * the card has arrived, the button waits for it.
 *
 * Only ever touched from effects and event handlers, never while rendering,
 * so a server render, which imports the module too, holds nothing here.
 */
export type BingoSnapshot = { cells: BingoCells; marked: boolean[] };

const snapshots = new Map<string, BingoSnapshot>();
const waiting = new Map<string, Set<(snapshot: BingoSnapshot) => void>>();

/** The card as it is on screen now. */
export function publishBingo(listId: string, snapshot: BingoSnapshot) {
  snapshots.set(listId, snapshot);
  const waiters = waiting.get(listId);
  if (!waiters) return;
  waiting.delete(listId);
  for (const resolve of waiters) resolve(snapshot);
}

/** The card has left the page: what it showed is not the card any more. */
export function forgetBingo(listId: string, snapshot: BingoSnapshot) {
  if (snapshots.get(listId) === snapshot) snapshots.delete(listId);
}

/**
 * The newest card on screen, or the first one to arrive; rejects when
 * `signal` aborts first (the dialog was closed).
 */
export function readBingo(
  listId: string,
  signal: AbortSignal,
): Promise<BingoSnapshot> {
  const current = snapshots.get(listId);
  if (current) return Promise.resolve(current);
  return new Promise((resolve, reject) => {
    const waiters = waiting.get(listId) ?? new Set();
    waiting.set(listId, waiters);
    const settle = (snapshot: BingoSnapshot) => {
      signal.removeEventListener("abort", abort);
      resolve(snapshot);
    };
    const abort = () => {
      waiters.delete(settle);
      reject(signal.reason);
    };
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    waiters.add(settle);
  });
}
