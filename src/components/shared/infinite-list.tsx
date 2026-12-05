"use client";

import { LoaderCircle, Plus, RotateCcw } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { buttonClass } from "@/components/ui/button";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  cameBack,
  dropKept,
  keptKey,
  readKept,
  unseenItems,
  writeKept,
} from "./infinite-list-memory";

/**
 * One page of a list: its items and where the next one starts, a cursor or a
 * page number, whichever the route takes. `next` is null on the last page.
 */
export type InfinitePage<T, C> = { items: readonly T[]; next: C | null };

type State<T, C> = {
  key: string;
  /** The first page, as the caller holds it; null while it is being read. */
  base: readonly T[] | null;
  /** Every page loaded after the first, in order, each row once. */
  extra: T[];
  next: C | null;
  status: "idle" | "loading" | "failed";
  /** Rows taken away while the list is on screen (a deleted draft). */
  hidden: ReadonlySet<string>;
  /** Given back by the browser's back button: kept when the first page lands. */
  restored: boolean;
  /** Where the window goes once the restored pages are drawn. */
  scrollTo: number | null;
};

function startState<T, C>(
  key: string,
  first: InfinitePage<T, C> | null,
): State<T, C> {
  return {
    key,
    base: first?.items ?? null,
    extra: [],
    next: first?.next ?? null,
    status: "idle",
    hidden: new Set(),
    restored: false,
    scrollTo: null,
  };
}

export type InfiniteList<T> = {
  /** The first page and every page after it, each row once. */
  items: T[];
  hasMore: boolean;
  loading: boolean;
  /** The last page asked for did not arrive; what was loaded stays. */
  failed: boolean;
  /** More than the first page is on screen. */
  extended: boolean;
  /** Asks for the next page, unless one is already on its way. */
  loadMore: () => void;
  /** Takes a row off the list without reading it again. */
  remove: (id: string) => void;
};

const noSubscription = () => () => {};

/**
 * Pages the back button gave back to a list, read as it is first drawn.
 * Never while the server's HTML is being hydrated, which drew the first page
 * alone; a document the browser loaded again from history scrolls itself.
 */
function restoredState<T, C>(
  key: string,
  first: InfinitePage<T, C> | null,
  keep: boolean,
  hydrating: boolean,
): State<T, C> {
  const start = startState(key, first);
  if (!keep || hydrating || typeof window === "undefined" || !cameBack())
    return start;
  const kept = readKept<T, C>(keptKey(address(), key));
  if (!kept?.extra.length) return start;
  return {
    ...start,
    extra: kept.extra,
    next: kept.next,
    restored: true,
    scrollTo: kept.y,
  };
}

function address() {
  return `${window.location.pathname}${window.location.search}`;
}

/**
 * A list that grows as the reader scrolls, for feeds and visual browsing
 * where the position does not matter (the rule and the table of pages are in
 * `docs/architecture/frontend-styling.md`, "Lists: scrolling or pages").
 *
 * The caller owns the first page, read on the server or with `useApi`, and
 * says how to read any page after it. The hook asks for one page at a time,
 * draws each row once even when pages overlap, keeps what it loaded when a
 * page fails, and starts again whenever `key` (what the list is: its filters)
 * or the first page changes: `first.items` is compared by identity, so it
 * must be the array the caller holds (a prop, a state, a `useApi` payload or
 * a `useMemo`), never one built again on every render. The address is left alone: a feed has no page
 * to name, and `?page=7` would land a shared link in the middle of nothing.
 *
 * With `keep`, the pages loaded and the scroll position are kept for the
 * browser's back button (`infinite-list-memory.ts`); a list inside a popup,
 * whose position means nothing once it closes, passes `keep: false`.
 */
export function useInfiniteList<T, C>({
  key,
  first,
  load,
  idOf,
  keep = true,
}: {
  key: string;
  first: InfinitePage<T, C> | null;
  load: (next: C, signal: AbortSignal) => Promise<InfinitePage<T, C>>;
  idOf: (item: T) => string;
  keep?: boolean;
}): InfiniteList<T> {
  const hydrating = useSyncExternalStore(
    noSubscription,
    () => false,
    () => true,
  );
  const [state, setState] = useState(() =>
    restoredState(key, first, keep, hydrating),
  );
  const firstItems = first?.items ?? null;
  let current = state;
  if (state.key !== key) {
    current = startState(key, first);
    setState(current);
  } else if (state.base !== firstItems) {
    // A first page read again describes the list anew, and the pages after
    // the old one may not follow it; the exception is the first page landing
    // under pages the back button restored, which were read after it.
    current =
      state.restored && state.base === null
        ? { ...state, base: firstItems }
        : startState(key, first);
    setState(current);
  }

  const latest = useRef(current);
  const loader = useRef(load);
  const identify = useRef(idOf);
  const inflight = useRef<{
    key: string;
    base: readonly T[] | null;
    controller: AbortController;
  } | null>(null);
  const keptAt = useRef<string | null>(null);
  const lastY = useRef(0);
  useEffect(() => {
    latest.current = current;
    loader.current = load;
    identify.current = idOf;
  });

  // A read for a list that has since changed is not wanted any more.
  useEffect(
    () => () => {
      inflight.current?.controller.abort();
      inflight.current = null;
    },
    [current.key, current.base],
  );

  const loadMore = useCallback(() => {
    const now = latest.current;
    if (now.next === null || now.base === null) return;
    const busy = inflight.current;
    if (busy && busy.key === now.key && busy.base === now.base) return;
    const controller = new AbortController();
    const ticket = { key: now.key, base: now.base, controller };
    inflight.current = ticket;
    const asked = now.next;
    const same = (s: State<T, C>) =>
      s.key === ticket.key && s.base === ticket.base && s.next === asked;
    setState((s) => (same(s) ? { ...s, status: "loading" } : s));
    loader
      .current(asked, controller.signal)
      .then(
        (page) => {
          if (controller.signal.aborted) return;
          const idOf = identify.current;
          setState((s) => {
            if (!same(s)) return s;
            const added = unseenItems(
              [...(s.base ?? []), ...s.extra],
              page.items,
              idOf,
            );
            return {
              ...s,
              extra: added.length ? [...s.extra, ...added] : s.extra,
              // A route that answers with the cursor it was asked for would
              // be asked for it forever: that is the end.
              next: page.next === asked ? null : page.next,
              status: "idle",
            };
          });
        },
        () => {
          if (controller.signal.aborted) return;
          setState((s) => (same(s) ? { ...s, status: "failed" } : s));
        },
      )
      .finally(() => {
        if (inflight.current === ticket) inflight.current = null;
      });
  }, []);

  const remove = useCallback((id: string) => {
    const idOf = identify.current;
    setState((s) => ({
      ...s,
      extra: s.extra.filter((item) => idOf(item) !== id),
      hidden: new Set(s.hidden).add(id),
    }));
  }, []);

  // Back to this list with the browser's back button: where the reader
  // was, once the pages are drawn and before paint.
  const scrolled = useRef(false);
  useLayoutEffect(() => {
    if (scrolled.current || current.scrollTo === null || current.base === null)
      return;
    scrolled.current = true;
    const y = current.scrollTo;
    window.scrollTo({ top: y, behavior: "instant" });
    lastY.current = y;
    // Pictures above can still be settling; one more frame puts it right.
    const frame = window.requestAnimationFrame(() => {
      if (Math.abs(window.scrollY - y) > 2)
        window.scrollTo({ top: y, behavior: "instant" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [current.scrollTo, current.base]);

  // What is loaded is written down as it grows, by the address it is at now.
  useEffect(() => {
    if (!keep) return;
    const name = keptKey(address(), current.key);
    keptAt.current = name;
    if (current.extra.length)
      writeKept(name, {
        extra: current.extra,
        next: current.next,
        y: lastY.current,
        at: Date.now(),
      });
    else dropKept(name);
  }, [keep, current.key, current.extra, current.next]);

  // And where the reader was, when they leave. A layout effect, so its
  // cleanup runs while the page is still this one: by the time a passive
  // cleanup ran, the next page could already have moved the scroll.
  useLayoutEffect(() => {
    if (!keep) return;
    const track = () => {
      lastY.current = window.scrollY;
    };
    const save = () => {
      const s = latest.current;
      if (keptAt.current && s.extra.length)
        writeKept(keptAt.current, {
          extra: s.extra,
          next: s.next,
          y: lastY.current,
          at: Date.now(),
        });
    };
    track();
    window.addEventListener("scroll", track, { passive: true });
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("scroll", track);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [keep]);

  const base = current.base ?? [];
  const all = current.extra.length
    ? [...base, ...unseenItems(base, current.extra, idOf)]
    : [...base];
  const items = current.hidden.size
    ? all.filter((item) => !current.hidden.has(idOf(item)))
    : all;
  return {
    items,
    hasMore: current.base !== null && current.next !== null,
    loading: current.status === "loading",
    failed: current.status === "failed",
    extended: current.extra.length > 0,
    loadMore,
    remove,
  };
}

/**
 * The box that scrolls around a node, or null for the window: a list inside
 * a popup grows as that popup scrolls, and the observer's margin only
 * stretches the box it watches.
 */
function scrollingBox(node: HTMLElement): HTMLElement | null {
  for (let box = node.parentElement; box; box = box.parentElement) {
    if (box === document.body || box === document.documentElement) return null;
    const { overflowY } = getComputedStyle(box);
    // A box clipped sideways computes as `auto` downwards too, yet grows
    // with what it holds: only one shorter than its content scrolls.
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      box.scrollHeight > box.clientHeight
    )
      return box;
  }
  return null;
}

function DefaultSkeleton() {
  return (
    <div className="grid gap-3">
      {[0, 1, 2].map((row) => (
        <span key={row} className="skeleton-block block h-20 rounded-12" />
      ))}
    </div>
  );
}

/**
 * The end of an infinite list: where the next page is asked for, and what
 * the reader sees there.
 *
 * An observer asks for the next page well before the end comes into view
 * (`rootMargin`), and again after each page while the end is still near, so a
 * short page is followed at once. The "Carregar mais" button stays for a
 * keyboard, for a browser without the observer, and for anybody who reaches
 * the end first; it keeps its focus while the page loads. Placeholders in the
 * list's own shape stand where the rows will arrive, a failure keeps the
 * rows and offers to try again, and the end is said once more than one page
 * was read.
 */
export function InfiniteListFooter<T>({
  list,
  lang,
  skeleton,
  endNote,
  root,
  rootMargin = "1200px 0px",
  className,
}: {
  list: InfiniteList<T>;
  lang: UiLang;
  /** Placeholder rows in the list's own layout, drawn while a page loads. */
  skeleton?: ReactNode;
  /** What the end of the list says; `null` says nothing. */
  endNote?: ReactNode | null;
  /**
   * The box that scrolls the list. Found by itself when left out: the
   * nearest scrolling box around the list, or the window.
   */
  root?: RefObject<HTMLElement | null>;
  rootMargin?: string;
  className?: string;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  const { hasMore, loading, failed, loadMore, extended } = list;
  const count = list.items.length;
  const watching = hasMore && !loading && !failed;

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !watching || typeof IntersectionObserver === "undefined")
      return;
    // Made again after every page (`count`): a new observer reports at once,
    // so an end that is still near asks for the next page straight away.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { root: root ? root.current : scrollingBox(node), rootMargin },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [watching, count, loadMore, root, rootMargin]);

  const ending = !hasMore && extended && endNote !== null;
  if (!hasMore && !ending) return null;
  return (
    <div className={cn("mt-4", className)} aria-busy={loading || undefined}>
      {loading && (
        <div aria-hidden className="mb-4">
          {skeleton ?? <DefaultSkeleton />}
        </div>
      )}
      <div ref={sentinel} aria-hidden className="h-px" />
      <div className="flex flex-col items-center gap-2 pt-2">
        {hasMore && !failed && (
          <button
            type="button"
            data-ui
            aria-disabled={loading || undefined}
            onClick={() => {
              if (!loading) loadMore();
            }}
            className={buttonClass({
              className: "min-w-40 aria-disabled:cursor-default",
            })}
          >
            {loading ? (
              <LoaderCircle className="animate-spin" size={15} aria-hidden />
            ) : (
              <Plus size={15} aria-hidden />
            )}
            {loading ? uiText(lang).loading : uiText(lang).loadMore}
          </button>
        )}
        {failed && (
          <>
            <p role="alert" className="m-0 text-11 text-danger">
              {tri(
                lang,
                "Não foi possível carregar mais.",
                "Could not load more.",
                "No se pudo cargar más.",
              )}
            </p>
            <button
              type="button"
              data-ui
              onClick={loadMore}
              className={buttonClass({ className: "min-w-40" })}
            >
              <RotateCcw size={14} aria-hidden />
              {tri(lang, "Tentar de novo", "Try again", "Intentar de nuevo")}
            </button>
          </>
        )}
        {ending && (
          <p className="m-0 text-11 text-muted">
            {endNote ??
              tri(
                lang,
                "Você chegou ao fim.",
                "You have reached the end.",
                "Llegaste al final.",
              )}
          </p>
        )}
      </div>
    </div>
  );
}
