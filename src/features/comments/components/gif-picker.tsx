"use client";

import { ArrowLeft, LoaderCircle, Search, TrendingUp, X } from "lucide-react";
import Image from "next/image";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { iconButtonClass } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field";
import { LoadError } from "@/components/ui/load-error";
import { Tooltip } from "@/components/ui/tooltip";
import {
  klipyCategories,
  klipySearch,
  klipyTrending,
} from "@/integrations/klipy/klipy-client";
import {
  tilesOf,
  type KlipyCategory,
  type KlipyPage,
  type KlipyTile,
} from "@/integrations/klipy/klipy-items";
import { useStill } from "@/shared/hooks/use-still";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { PickedGif } from "./gif-button";

/*
 * The GIF picker (docs/architecture/rich-text.md, "GIFs in comments"), in a
 * chunk of its own that the GIF button loads when it is wanted. Discord's
 * shape: the search box with KLIPY's mark beside it (the attribution
 * KLIPY's guideline asks for), then the tiles, trending first and KLIPY's
 * categories in the reader's language after it; a tile, or what is typed,
 * opens a grid of GIFs that goes on as it is scrolled, under a row naming it
 * with the way back to the tiles. Results are drawn in KLIPY's order, as
 * KLIPY's terms ask, and none is sorted out by taste; the only ones left out
 * are those a comment could not carry (`toTile`): an ad, which our key never
 * gets, or an item without the medium MP4, WebP and JPG KLIPY's answers
 * carry.
 */

/**
 * What the picker shows: the tiles, trending, or a search's results. A
 * category is a search in disguise; its view keeps the name its tile shows,
 * for the row over the results (`GifViewBar`).
 */
export type GifView =
  | { kind: "home" }
  | { kind: "trending" }
  | { kind: "search"; q: string; name?: string };

/** Where the reader is in the picker: what the box holds, and what shows. */
export type GifPlace = { term: string; view: GifView };

/**
 * The tiles with the box empty: where the picker opens, and where the way
 * back, the clear button and Escape lead. The box goes empty with it, the
 * term a category's tile put there included, or the search would be asked
 * for again once typing seemed to rest.
 */
export const GIF_HOME: GifPlace = { term: "", view: { kind: "home" } };

/**
 * A tile pressed: trending with the box empty, or a category with its search
 * in the box, as typing it would have put it there.
 */
export function gifTile(view: Exclude<GifView, { kind: "home" }>): GifPlace {
  return { term: view.kind === "search" ? view.q : "", view };
}

/** The box changed: emptied, it is the tiles again at once. */
export function gifTyped(place: GifPlace, value: string): GifPlace {
  return { term: value, view: value.trim() ? place.view : GIF_HOME.view };
}

/**
 * What is typed, asked for (once typing rests, or at once with Enter): the
 * same place when there is nothing new to ask.
 */
export function gifSearch(place: GifPlace): GifPlace {
  const q = place.term.trim();
  if (!q || (place.view.kind === "search" && place.view.q === q)) return place;
  return { term: place.term, view: { kind: "search", q } };
}

/** Whether there is anything to undo before Escape closes the picker. */
export function gifUndoable(place: GifPlace) {
  return place.term !== "" || place.view.kind !== "home";
}

/**
 * The open view's name, over its results: the words of the tile pressed
 * (trending's, or the category's as KLIPY gives it in the reader's
 * language), or what was typed. The tiles have none.
 */
export function gifViewName(view: GifView, lang: UiLang) {
  if (view.kind === "home") return null;
  if (view.kind === "trending")
    return tri(lang, "Em alta", "Trending", "Tendencias");
  return view.name ?? view.q;
}

/** The way back's name, which its tooltip says. */
export function gifBackLabel(lang: UiLang) {
  return tri(
    lang,
    "Voltar às categorias",
    "Back to categories",
    "Volver a las categorías",
  );
}

/** How long typing rests before the search is asked for. */
const SEARCH_DELAY_MS = 350;

/** A row of results before it grows to fill the width, in CSS pixels. */
const ROW = 92;

/** The words for "GIFs are unavailable", the test key's limit included. */
function unavailable(lang: UiLang) {
  return tri(
    lang,
    "GIFs indisponíveis agora, tente mais tarde.",
    "GIFs are unavailable right now, try again later.",
    "Los GIF no están disponibles ahora, inténtalo más tarde.",
  );
}

const viewKey = (view: GifView) =>
  view.kind === "search" ? `search:${view.q}` : view.kind;

/** One view's results so far, and whether more is on its way. */
type Results = {
  key: string;
  tiles: KlipyTile[];
  page: number;
  hasNext: boolean;
  failed: boolean;
  more: "idle" | "loading" | "failed";
};

const NOTHING: Results = {
  key: "",
  tiles: [],
  page: 0,
  hasNext: false,
  failed: false,
  more: "idle",
};

/** The tiles' look, trending's and each category's. */
const tileClass =
  "relative grid h-22 min-w-0 cursor-pointer place-items-center overflow-hidden rounded-8 px-2 text-center focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

/**
 * KLIPY's "Powered by KLIPY" mark, as KLIPY drew it (public/klipy, from
 * its attribution guideline), at the end of the search row so it stays in
 * sight while the results scroll: white on the dark themes, black on the
 * light one. The one not shown is not drawn, so it is read once. 16px tall,
 * where its "POWERED BY" is about 5px; on a row of its own it keeps to the
 * end (`ml-auto`).
 */
function PoweredByKlipy() {
  const mark = "ml-auto h-4 w-auto flex-none";
  return (
    <>
      <Image
        src="/klipy/powered-by-klipy-white.svg"
        alt="Powered by KLIPY"
        width={2336}
        height={397}
        draggable={false}
        data-klipy-mark="white"
        className={cn(mark, "[[data-theme=light]_&]:hidden")}
      />
      <Image
        src="/klipy/powered-by-klipy-black.svg"
        alt="Powered by KLIPY"
        width={2336}
        height={397}
        draggable={false}
        data-klipy-mark="black"
        className={cn(mark, "hidden [[data-theme=light]_&]:block")}
      />
    </>
  );
}

function TilesSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-1.5" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <span key={index} className="skeleton-block h-22 rounded-8" />
      ))}
    </div>
  );
}

/**
 * The row over an open view's results, Discord's ("← Favoritos" in its
 * picker): the way back to the tiles, and the view's name, cut short
 * rather than wrapped. Outside what scrolls, so it stays in reach down the
 * results; the tiles draw none. It is a step inside the picker, which the
 * owner asked for (2026-10-26), not the "Voltar" a page leaves out: going
 * back between pages stays the browser's.
 */
export function GifViewBar({
  view,
  lang,
  onBack,
}: {
  view: GifView;
  lang: UiLang;
  onBack: () => void;
}) {
  const name = gifViewName(view, lang);
  if (name === null) return null;
  const back = gifBackLabel(lang);
  return (
    <div
      className="flex flex-none items-center gap-1.5 px-2.5 pb-1.5"
      data-gif-view=""
    >
      <Tooltip label={back}>
        <button
          type="button"
          data-ui
          aria-label={back}
          onClick={onBack}
          className={iconButtonClass({ size: "sm" })}
        >
          <ArrowLeft size={16} aria-hidden />
        </button>
      </Tooltip>
      <h3 className="m-0 flex min-w-0 items-center gap-1.5 text-13 font-semibold text-fg">
        {view.kind === "trending" && (
          <TrendingUp size={14} aria-hidden className="flex-none" />
        )}
        <span className="min-w-0 truncate">{name}</span>
      </h3>
    </div>
  );
}

export function GifPicker({
  lang,
  autoFocus,
  onPick,
  onReady,
}: {
  lang: UiLang;
  /** Focus the search box on opening; not under a finger, where the keyboard would cover the GIFs. */
  autoFocus: boolean;
  onPick: (picked: PickedGif) => void;
  /** Told once the picker is drawn, so the button's placeholder goes. */
  onReady: () => void;
}) {
  const still = useStill();
  const [place, setPlace] = useState<GifPlace>(GIF_HOME);
  const { term, view } = place;
  const [results, setResults] = useState<Results>(NOTHING);
  const [categories, setCategories] = useState<{
    list: KlipyCategory[] | null;
    failed: boolean;
  }>({ list: null, failed: false });
  // Asked again after a failure: each press reads the view anew.
  const [attempt, setAttempt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  // Where the tiles were scrolled to, kept as they scroll.
  const homeScroll = useRef(0);
  const key = viewKey(view);
  const q = view.kind === "search" ? view.q : "";
  // What the reader typed or chose can be undone with Escape before it closes.
  const undoable = gifUndoable(place);

  const ready = useEffectEvent(() => onReady());
  useEffect(() => {
    ready();
  }, []);

  // The search box takes focus once the popover has placed its own, which
  // would otherwise take it back (not under a finger: `autoFocus`).
  useEffect(() => {
    if (!autoFocus) return;
    const frame = window.requestAnimationFrame(() =>
      input.current?.focus({ preventScroll: true }),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [autoFocus]);

  // The categories, asked for once (and kept by the client while the page
  // is open): going back to the tiles draws the list already held, without
  // a call to KLIPY, whose test key allows a hundred an hour.
  useEffect(() => {
    let active = true;
    klipyCategories({ lang })
      .then((list) => {
        if (active) setCategories({ list, failed: false });
      })
      .catch(() => {
        if (active) setCategories({ list: null, failed: true });
      });
    return () => {
      active = false;
    };
  }, [lang, attempt]);

  // Typing searches once it rests; emptying the box is handled as it
  // happens (`change`).
  useEffect(() => {
    const next = gifSearch(place);
    if (next === place) return;
    const timer = window.setTimeout(() => setPlace(next), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [place]);

  // A view opens at its top; the tiles come back where they were left.
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box) box.scrollTop = key === "home" ? homeScroll.current : 0;
  }, [key]);

  // A view's first page; what it holds until then is another view's, which
  // reads as loading (`fresh` below).
  useEffect(() => {
    if (view.kind === "home") return;
    const request = new AbortController();
    const ask = { lang, page: 1, signal: request.signal };
    (view.kind === "trending"
      ? klipyTrending(ask)
      : klipySearch({ ...ask, q: view.q })
    )
      .then((page) => {
        if (request.signal.aborted) return;
        setResults({
          key: viewKey(view),
          tiles: tilesOf(page),
          page: 1,
          hasNext: page.has_next === true,
          failed: false,
          more: "idle",
        });
      })
      .catch(() => {
        if (request.signal.aborted) return;
        setResults({ ...NOTHING, key: viewKey(view), failed: true });
      });
    return () => request.abort();
  }, [view, lang, attempt]);

  const fresh = results.key === key;
  const failed = fresh && results.failed;
  const tiles = fresh ? results.tiles : [];

  // The next page, when the end of the grid comes near.
  const loadMore = useEffectEvent(() => {
    if (view.kind === "home" || !fresh || failed) return;
    if (!results.hasNext || results.more === "loading") return;
    const next = results.page + 1;
    const ask = { lang, page: next };
    setResults((now) => ({ ...now, more: "loading" }));
    const asking: Promise<KlipyPage> =
      view.kind === "trending"
        ? klipyTrending(ask)
        : klipySearch({ ...ask, q: view.q });
    asking
      .then((page) =>
        setResults((now) =>
          now.key !== key
            ? now
            : {
                ...now,
                tiles: [...now.tiles, ...tilesOf(page)],
                page: next,
                hasNext: page.has_next === true,
                more: "idle",
              },
        ),
      )
      .catch(() =>
        setResults((now) =>
          now.key !== key ? now : { ...now, more: "failed" },
        ),
      );
  });

  // Watched again whenever a page has settled, so a page that does not fill
  // the picker is followed by the next at once.
  const idle = results.more === "idle";
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !idle) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { root: scroller.current, rootMargin: "240px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [key, fresh, idle]);

  function show(next: GifPlace) {
    setPlace(next);
    // The control pressed is gone (a tile, the way back): focus goes where
    // the reader goes on, the search box with a keyboard, the results under
    // a finger.
    (autoFocus ? input.current : scroller.current)?.focus({
      preventScroll: true,
    });
  }

  function change(value: string) {
    setPlace((now) => gifTyped(now, value));
  }

  // Escape anywhere in the picker first goes back to the tiles with the box
  // empty, as Discord's does, and only then closes it.
  function escapeHome(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape" || !undoable) return;
    // The popover keeps itself open for this one (`data-gif-escape`).
    event.preventDefault();
    setPlace(GIF_HOME);
    // The way back or a result held the focus and goes with the view: a key
    // was pressed, so the search box takes it.
    if (event.target !== input.current)
      input.current?.focus({ preventScroll: true });
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      // At once, without waiting for the typing to rest.
      event.preventDefault();
      setPlace(gifSearch);
    }
  }

  function retry() {
    setResults(NOTHING);
    setCategories((now) => (now.failed ? { list: null, failed: false } : now));
    setAttempt((now) => now + 1);
  }

  const searchLabel = tri(
    lang,
    "Buscar GIFs no KLIPY",
    "Search GIFs on KLIPY",
    "Buscar GIF en KLIPY",
  );

  return (
    <div
      // A click on what holds no focus (the view's name, the gaps, KLIPY's
      // mark) would give it to the popup, outside the picker, and Escape
      // would close a view instead of going back: the frame takes it.
      tabIndex={-1}
      className="col-start-1 row-start-1 flex min-h-0 flex-col focus:outline-none"
      data-gif-escape={undoable ? "" : undefined}
      onKeyDown={escapeHome}
    >
      {/* The search row: the box, and KLIPY's mark at its end, the shape
          of KLIPY's own picker in its attribution guideline. The box keeps
          12rem of the row (`basis-48`, 192px at the default size), what
          the longest placeholder needs beside the icon and the clear
          button: "Buscar no KLIPY" is 102px in Inter at 13px (103px in
          Source Serif 4, the widest of the faces the site loads), and
          the box leaves it 114px there, where 10.5rem left 90px, enough
          for "Search KLIPY" (84px) alone. The mark goes under the box
          when the row has less: a phone under about 342px, or the larger
          reading sizes, whose rem grow while the popup stays the window's
          width. */}
      <div className="flex flex-none flex-wrap items-center gap-2.5 p-2.5">
        <div className="relative min-w-0 grow basis-48">
          <Search
            size={15}
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
          />
          <input
            ref={input}
            type="search"
            value={term}
            // KLIPY's attribution asks for "Search KLIPY" in the search box,
            // KLIPY in capitals; the owner chose to say it in the reader's
            // language (2026-10-30). The box's name is ours.
            placeholder={tri(
              lang,
              "Buscar no KLIPY",
              "Search KLIPY",
              "Buscar en KLIPY",
            )}
            aria-label={searchLabel}
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => change(event.target.value)}
            onKeyDown={keyDown}
            // The clear button's room only while it is there.
            className={fieldClass({
              size: "md",
              className: cn(
                "pl-9 [&::-webkit-search-cancel-button]:appearance-none",
                undoable && "pr-10",
              ),
            })}
          />
          {undoable && (
            <button
              type="button"
              data-ui
              aria-label={tri(
                lang,
                "Limpar busca",
                "Clear search",
                "Borrar búsqueda",
              )}
              onClick={() => show(GIF_HOME)}
              className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-6 text-muted hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
            >
              <X size={14} aria-hidden />
            </button>
          )}
        </div>
        <PoweredByKlipy />
      </div>

      <GifViewBar view={view} lang={lang} onBack={() => show(GIF_HOME)} />

      <div
        ref={scroller}
        tabIndex={-1}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-2.5 focus:outline-none"
        aria-busy={view.kind !== "home" && !fresh ? true : undefined}
        onScroll={
          key === "home"
            ? (event) => {
                homeScroll.current = event.currentTarget.scrollTop;
              }
            : undefined
        }
      >
        {view.kind === "home" ? (
          categories.failed ? (
            <LoadError
              lang={lang}
              message={unavailable(lang)}
              onRetry={retry}
            />
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-ui
                className={cn(tileClass, "bg-brand text-white")}
                onClick={() => show(gifTile({ kind: "trending" }))}
              >
                <span className="flex items-center gap-1.5 text-12 font-semibold">
                  <TrendingUp size={15} aria-hidden />
                  {tri(lang, "Em alta", "Trending", "Tendencias")}
                </span>
              </button>
              {categories.list === null
                ? Array.from({ length: 7 }, (_, index) => (
                    <span
                      key={index}
                      aria-hidden
                      className="skeleton-block h-22 rounded-8"
                    />
                  ))
                : categories.list.map((category) => (
                    <button
                      key={category.query}
                      type="button"
                      data-ui
                      className={cn(tileClass, "bg-inset text-fg")}
                      onClick={() =>
                        show(
                          gifTile({
                            kind: "search",
                            q: category.query,
                            name: category.category,
                          }),
                        )
                      }
                    >
                      {/* A category's picture is a GIF, which an image
                          cannot hold still: under less motion the tile is
                          its name alone. */}
                      {!still && category.preview_url && (
                        <>
                          {/* eslint-disable-next-line @next/next/no-img-element -- KLIPY's picture, loaded from KLIPY as its terms require */}
                          <img
                            src={category.preview_url}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            draggable={false}
                            className="absolute inset-0 size-full object-cover"
                          />
                          <span
                            aria-hidden
                            className="absolute inset-0 bg-black/45"
                          />
                        </>
                      )}
                      <span
                        className={cn(
                          "relative line-clamp-2 text-12 font-semibold",
                          !still && category.preview_url && "text-white",
                        )}
                      >
                        {category.category}
                      </span>
                    </button>
                  ))}
            </div>
          )
        ) : failed ? (
          <LoadError lang={lang} message={unavailable(lang)} onRetry={retry} />
        ) : !fresh ? (
          <TilesSkeleton />
        ) : tiles.length === 0 ? (
          <p className="m-0 py-10 text-center text-12 text-muted" role="status">
            {tri(
              lang,
              "Nenhum GIF encontrado.",
              "No GIFs found.",
              "No se encontraron GIF.",
            )}
          </p>
        ) : (
          <>
            {/* Rows of one height, each GIF as wide as its proportions
                make it, growing together to fill the row; the last row
                keeps its own size (the filler after it takes the rest). In
                KLIPY's order, left to right. */}
            <div className="flex flex-wrap gap-1">
              {tiles.map((tile, index) => {
                const ratio = tile.preview.width / tile.preview.height;
                return (
                  <button
                    key={`${tile.slug}-${index}`}
                    type="button"
                    data-ui
                    data-gif-tile=""
                    aria-label={tile.title || "GIF"}
                    onClick={() => onPick({ gif: tile.gif, q })}
                    className="relative max-w-full min-w-0 cursor-pointer overflow-hidden rounded-6 bg-inset focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-bright"
                    style={
                      {
                        flexGrow: ratio,
                        flexBasis: `${Math.round(ratio * ROW)}px`,
                        aspectRatio: `${tile.preview.width} / ${tile.preview.height}`,
                      } as CSSProperties
                    }
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- KLIPY's preview, loaded from KLIPY as its terms require */}
                    <img
                      src={still ? tile.preview.still : tile.preview.url}
                      alt=""
                      width={tile.preview.width}
                      height={tile.preview.height}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      draggable={false}
                      className="size-full object-cover"
                    />
                  </button>
                );
              })}
              <span aria-hidden className="grow-[1000] basis-0" />
            </div>
            {results.more === "loading" && (
              <p
                className="m-0 flex justify-center py-3 text-muted"
                role="status"
              >
                <LoaderCircle className="animate-spin" size={16} aria-hidden />
                <span className="sr-only">
                  {tri(
                    lang,
                    "Carregando mais GIFs…",
                    "Loading more GIFs…",
                    "Cargando más GIF…",
                  )}
                </span>
              </p>
            )}
            {results.more === "failed" && (
              <LoadError
                lang={lang}
                message={unavailable(lang)}
                // Back to waiting: the end of the grid, still in view, asks
                // for the page again.
                onRetry={() => setResults((now) => ({ ...now, more: "idle" }))}
              />
            )}
          </>
        )}
        <div ref={sentinel} aria-hidden className="h-px" />
      </div>
    </div>
  );
}
