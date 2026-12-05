import { useMemo, useSyncExternalStore } from "react";
import type { TierlistGame } from "@/features/tierlists/tierlists";

/**
 * The shelves of the editor's library a tierlist's pool can leave out. The
 * owner (2026-12-05, from a friend): "um filtrozinho na pool da tierlist pra
 * esconder coisa que ta no backlog ou no pausados". A shelf means what the
 * library's shelf of the same name means (`library-collection.tsx`): the
 * backlog and the wishlist are flags beside the status, the others the
 * status itself.
 */
export const POOL_SHELVES = [
  "BACKLOG",
  "ON_HOLD",
  "DROPPED",
  "WISHLIST",
] as const;
export type PoolShelf = (typeof POOL_SHELVES)[number];

/** Whether one of `hidden` holds the game; a game with no shelf never is. */
export function hiddenByShelf(
  game: TierlistGame,
  hidden: readonly PoolShelf[],
) {
  const shelf = game.shelf;
  if (!shelf) return false;
  return hidden.some((one) =>
    one === "BACKLOG"
      ? shelf.backlog
      : one === "WISHLIST"
        ? shelf.wishlist || shelf.status === "WISHLIST"
        : shelf.status === one,
  );
}

const KEY = "uloggd:tierlist-pool-hidden-shelves";
const EVENT = "uloggd:tierlist-pool-hidden-shelves";

function readRaw() {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(EVENT, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(EVENT, notify);
  };
}

/** Only known shelves, once each, whatever the stored text holds. */
export function parsePoolShelves(raw: string): PoolShelf[] {
  try {
    const value: unknown = JSON.parse(raw || "[]");
    if (!Array.isArray(value)) return [];
    return POOL_SHELVES.filter((shelf) => value.includes(shelf));
  } catch {
    return [];
  }
}

/**
 * The shelves the pool leaves out, kept in this browser's localStorage for
 * every board, as a filter the editor set once. The server and the first
 * paint leave nothing out; the kept choice takes over in the browser.
 */
export function usePoolShelves() {
  const raw = useSyncExternalStore(subscribe, readRaw, () => "");
  const shelves = useMemo(() => parsePoolShelves(raw), [raw]);
  const setShelf = (shelf: PoolShelf, on: boolean) => {
    const next = on
      ? POOL_SHELVES.filter((one) => one === shelf || shelves.includes(one))
      : shelves.filter((one) => one !== shelf);
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // A browser that keeps nothing filters nothing, as before.
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [shelves, setShelf] as const;
}
