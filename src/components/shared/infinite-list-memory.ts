/**
 * What an infinite list remembers between visits, kept apart from the hook so
 * the rules can be tested without a browser.
 *
 * A list that grows as somebody scrolls loses everything it loaded the moment
 * they open one of its items: the component unmounts, and the browser's back
 * button brings back a first page and a scroll position the page is no longer
 * tall enough to reach. The pages loaded and where the reader was are kept in
 * `sessionStorage`, by address and list, and given back only when the reader
 * returns with back or forward. Arriving any other way (a link, a reload)
 * starts at the top, as a fresh visit should.
 */

/** Entries older than this are a different visit and are not restored. */
const KEPT_FOR_MS = 30 * 60 * 1000;
const PREFIX = "uloggd:list:";

export type KeptList<T, C> = {
  /** The pages loaded after the first one, in order. */
  extra: T[];
  /** Where the next page starts, or null at the end. */
  next: C | null;
  /** The window's scroll position when the reader left. */
  y: number;
  at: number;
};

/**
 * The items of `incoming` that `shown` does not already hold, each once.
 *
 * Offset pages shift when rows arrive while somebody scrolls, so the next
 * page can start with the last rows of the one before; a cursor page can
 * repeat a row whose time it shares. Either way a row is drawn once, where it
 * was first drawn.
 */
export function unseenItems<T>(
  shown: readonly T[],
  incoming: readonly T[],
  idOf: (item: T) => string,
): T[] {
  const seen = new Set(shown.map(idOf));
  const added: T[] = [];
  for (const item of incoming) {
    const id = idOf(item);
    if (seen.has(id)) continue;
    seen.add(id);
    added.push(item);
  }
  return added;
}

/** `shown` followed by the items of `incoming` it does not already hold. */
export function appendUnique<T>(
  shown: readonly T[],
  incoming: readonly T[],
  idOf: (item: T) => string,
): T[] {
  return [...shown, ...unseenItems(shown, incoming, idOf)];
}

export function keptKey(address: string, list: string) {
  return `${PREFIX}${address}|${list}`;
}

function storage() {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    // Storage refused (a privacy mode, a sandboxed frame): nothing is kept.
    return null;
  }
}

export function readKept<T, C>(
  key: string,
  now = Date.now(),
): KeptList<T, C> | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    const kept = JSON.parse(raw) as KeptList<T, C>;
    if (
      !Array.isArray(kept.extra) ||
      typeof kept.y !== "number" ||
      typeof kept.at !== "number" ||
      now - kept.at > KEPT_FOR_MS
    )
      return null;
    return kept;
  } catch {
    return null;
  }
}

export function writeKept<T, C>(key: string, kept: KeptList<T, C>) {
  const store = storage();
  if (!store) return;
  const value = JSON.stringify(kept);
  try {
    store.setItem(key, value);
  } catch {
    // Full: the other lists' entries go first, then this one is tried again.
    try {
      for (let index = store.length - 1; index >= 0; index -= 1) {
        const name = store.key(index);
        if (name?.startsWith(PREFIX) && name !== key) store.removeItem(name);
      }
      store.setItem(key, value);
    } catch {
      store.removeItem(key);
    }
  }
}

export function dropKept(key: string) {
  try {
    storage()?.removeItem(key);
  } catch {
    // Nothing to forget.
  }
}

/**
 * Whether the page being drawn was reached with back or forward.
 *
 * Inside the app that is a `popstate` for this very address, a moment ago;
 * for a document the browser loaded again from history, its navigation entry
 * says `back_forward`. The address is part of it so that a link followed
 * right after going back does not restore a list of its own.
 */
let traversal: { href: string; at: number } | null = null;
const TRAVERSAL_WINDOW_MS = 10_000;

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    traversal = { href: window.location.href, at: performance.now() };
  });
  try {
    const [entry] = performance.getEntriesByType(
      "navigation",
    ) as PerformanceNavigationTiming[];
    if (entry?.type === "back_forward")
      traversal = { href: window.location.href, at: performance.now() };
  } catch {
    // No navigation timing: a reload from history starts at the top.
  }
}

export function cameBack() {
  return (
    traversal !== null &&
    traversal.href === window.location.href &&
    performance.now() - traversal.at < TRAVERSAL_WINDOW_MS
  );
}
