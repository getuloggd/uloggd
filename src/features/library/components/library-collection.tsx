"use client";

import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import type { ReactNode } from "react";
import {
  ArrowDownAZ,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  CalendarDays,
  LayoutGrid,
  LibraryBig,
  List,
  Search,
  Star,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { usePathname, useSearchParams } from "next/navigation";
import { useLayoutEffect, useMemo, useState } from "react";
import { FilterSelect } from "@/components/shared/filter-select";
import { useScrollFade } from "@/shared/hooks/use-scroll-fade";
import { cn } from "@/shared/utils/utils";
import type { Game } from "@/integrations/igdb/igdb";
import { QuickGameCard } from "./quick-game-card";
import { Pagination } from "@/components/shared/pagination";
import { CollectionSearch } from "@/features/lists/components/collection-toolbar";
import {
  collectionFiltersClass,
  collectionToolbarClass,
} from "@/features/lists/collection-toolbar-classes";
import { ViewSwitch } from "@/components/shared/view-switch";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { LibraryCopies } from "./library-copies";
import { LibraryViews } from "./library-views";
import { AnimatePresence } from "motion/react";
import { matchesLibraryQuery } from "@/features/library/library-search";

export type LibraryRecord = {
  igdb_id: number;
  status:
    "WISHLIST" | "BACKLOG" | "PLAYING" | "COMPLETED" | "DROPPED" | "ON_HOLD";
  playing: boolean;
  backlog: boolean;
  wishlist: boolean;
  liked: boolean;
  quick_rating: number | null;
  custom_cover_url: string | null;
  updated_at: string;
};

/**
 * `ALL` is the state with no filter, not a tab.
 *
 * It leads the row: every other chip narrows the shelf and this one widens it
 * back to all of them, which is the thing people look for first when they
 * have finished with a filter.
 */
const filters = [
  "ALL",
  // First, and the one the page opens on: a library is mostly consulted to
  // answer "what am I on right now", and that answer was two chips in.
  "PLAYING",
  "UNCLASSIFIED",
  "BACKLOG",
  "WISHLIST",
  "COMPLETED",
  // Both are statuses the app can set and neither had a shelf, so a game put
  // on hold or dropped could only be found by scrolling everything.
  "ON_HOLD",
  "DROPPED",
  "LIKED",
  "RATED",
] as const;
type Filter = (typeof filters)[number];
/**
 * Every shelf, "all" included.
 *
 * It was dropped once on the grounds that clicking the active chip already
 * clears the filter, which is true and is not discoverable: somebody looking
 * for everything looks for a chip that says everything. It is back, and
 * clicking the active one still clears it.
 */
const SHELVES = filters;
type Sort = "recent" | "oldest" | "rating" | "title" | "year";

/**
 * One per sort, so the menu does not mix rows that have an icon with rows that
 * do not. That mix reads as unfinished even when each row is fine on its own.
 */
const SORT_ICONS: Record<Sort, ReactNode> = {
  recent: <ArrowDownWideNarrow size={13} />,
  oldest: <ArrowUpNarrowWide size={13} />,
  rating: <Star size={13} />,
  title: <ArrowDownAZ size={13} />,
  year: <CalendarDays size={13} />,
};
type View = "grid" | "list";

export function LibraryCollection({
  games,
  records,
  lang,
  owner,
}: {
  games: Game[];
  records: LibraryRecord[];
  lang: UiLang;
  owner: boolean;
}) {
  const t = uiText(lang);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [removedIds, setRemovedIds] = useState<Set<number>>(() => new Set());
  const [liveRecords, setLiveRecords] = useState(records);
  // The library arrives a page at a time now, and each page hands this a longer
  // list. State seeded once from the first one would have kept anybody with more
  // than two hundred games looking at their first two hundred forever, so a new
  // list from above replaces the local copy. Edits made here are optimistic and
  // already written through, so the next list carries them too.
  const [seenRecords, setSeenRecords] = useState(records);
  if (seenRecords !== records) {
    setSeenRecords(records);
    setLiveRecords(records);
  }
  // Which shelf an address without one opens on. The shelf people came for,
  // unless nobody is on it: a visitor opening a collection of forty games
  // landed on "Playing", which held none, and read "no games found" about a
  // library that is full. Decided once, from the first page that arrived, so a
  // later page finding something being played cannot move the view underneath
  // whoever is reading it. `ALL` remains reachable by clicking the active
  // chip; it is a state, not a destination.
  const [fallbackFilter] = useState<Filter>(() =>
    records.some((record) => matchesFilter(record, "PLAYING"))
      ? "PLAYING"
      : "ALL",
  );
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const requestedFilter = searchParams.get("filter")?.toUpperCase() as Filter;
  const filter: Filter = filters.includes(requestedFilter)
    ? requestedFilter
    : fallbackFilter;
  const requestedSort = searchParams.get("sort") as Sort;
  const sort: Sort = ["recent", "oldest", "rating", "title", "year"].includes(
    requestedSort,
  )
    ? requestedSort
    : "recent";
  const view: View = searchParams.get("view") === "list" ? "list" : "grid";
  const requestedPage = Number(searchParams.get("page"));
  const page =
    Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const byId = useMemo(
    () => new Map(games.map((game) => [game.id, game])),
    [games],
  );
  const activeRecords = useMemo(
    () =>
      liveRecords.filter(
        (record) => byId.has(record.igdb_id) && !removedIds.has(record.igdb_id),
      ),
    [liveRecords, byId, removedIds],
  );
  const counts = useMemo(
    () =>
      Object.fromEntries(
        filters.map((item) => [
          item,
          activeRecords.filter((record) => matchesFilter(record, item)).length,
        ]),
      ) as Record<Filter, number>,
    [activeRecords],
  );
  const visibleRecords = useMemo(() => {
    // Accents and case folded, as the catalogue search does: "pokemon"
    // finds "Pokémon" here too.
    const typed = searchParams.get("q") ?? "";
    return activeRecords
      .filter(
        (record) =>
          matchesFilter(record, filter) &&
          matchesLibraryQuery(byId.get(record.igdb_id)!, typed),
      )
      .sort((a, b) => compareRecords(a, b, byId, sort));
  }, [activeRecords, byId, filter, searchParams, sort]);
  const pageSize = 24;
  const totalPages = Math.max(1, Math.ceil(visibleRecords.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRecords = visibleRecords.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  // Ten shelves are wider than the column from a phone up to a laptop. The
  // row scrolls inside itself and fades at the edge with more beyond it, and
  // opens with the current shelf in view: "Avaliados" was cut to "Avalia..."
  // at 1440 with nothing saying there was more. The tabs are 10px in at
  // every width, with nothing between them but that (they were 12px in
  // from 621px, 4px apart), so at 1440 with the sidebar open the ten fit
  // the column (about 1114 of its 1128px) and the fade is for narrower
  // windows and larger counts.
  const { ref: shelfRow, fade: shelfFade } = useScrollFade<HTMLElement>(counts);
  useLayoutEffect(() => {
    const node = shelfRow.current;
    const current = node?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!node || !current) return;
    const left = current.offsetLeft - 28;
    const right = current.offsetLeft + current.offsetWidth + 28;
    const target =
      left < node.scrollLeft
        ? Math.max(0, left)
        : right > node.scrollLeft + node.clientWidth
          ? right - node.clientWidth
          : null;
    if (target !== null) node.scrollTo({ left: target, behavior: "instant" });
  }, [filter, shelfRow]);

  function update(
    values: Record<string, string | null>,
    options: { push?: boolean } = {},
  ) {
    const params = new URLSearchParams(searchParams.toString());
    Object.entries(values).forEach(([key, value]) =>
      value ? params.set(key, value) : params.delete(key),
    );
    if (!("page" in values)) params.delete("page");
    // The URL is only a record of the view: every filter, sort and page is
    // worked out here from records already in memory. `router.replace` asked
    // the server to render the page again just to update it, so every chip
    // waited on a round trip for an answer it already had. The native history
    // call updates the address and `useSearchParams` together, and nothing
    // else. (Next documents this in guides/single-page-applications.)
    //
    // `push` for the moves somebody would expect the back button to undo:
    // changing shelf, and everything in the copies view, where a filter is a
    // question asked of the server rather than a slice of what is already
    // here. The games view replaces, because walking back through nine chip
    // clicks to leave a page is not what the button is for.
    window.history[options.push ? "pushState" : "replaceState"](
      null,
      "",
      `${pathname}${params.size ? `?${params}` : ""}`,
    );
  }
  function updateRecord(igdbId: number, next: Partial<LibraryRecord>) {
    runLayoutTransition(() =>
      setLiveRecords((current) =>
        current.map((record) =>
          record.igdb_id === igdbId
            ? { ...record, ...next, updated_at: new Date().toISOString() }
            : record,
        ),
      ),
    );
  }

  function removeRecord(igdbId: number) {
    const commit = () =>
      setRemovedIds((current) => new Set(current).add(igdbId));
    runLayoutTransition(commit);
  }

  function runLayoutTransition(commit: () => void) {
    const transitionDocument = document as Document & {
      startViewTransition?: (callback: () => void) => void;
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) commit();
    else if (transitionDocument.startViewTransition)
      transitionDocument.startViewTransition(commit);
    else commit();
  }

  // Games or copies: the same shelf counted two ways. A game can hold three
  // copies, so the copies view has rows the games view cannot, which is why
  // it is a view rather than another filter: the number of games has to keep
  // meaning games.
  const shelf = searchParams.get("shelf") === "copies" ? "copies" : "games";
  const views = (here: "games" | "copies") =>
    owner ? <LibraryViews here={here} lang={lang} /> : null;

  // Before the empty state, not after it: a shelf of copies is not the same
  // shelf as a shelf of games, and somebody who recorded a disc without
  // putting the game in their library still owns the disc. Deciding this
  // after "your library is empty" is how that person loses the only view
  // their rows appear in.
  if (owner && shelf === "copies")
    return (
      <div className="library-workspace" data-pagination-scope>
        {views("copies")}
        <LibraryCopies lang={lang} update={update} />
      </div>
    );

  if (!activeRecords.length)
    return (
      <div className="library-workspace" data-pagination-scope>
        {views("games")}
        <EmptyState
          icon={LibraryBig}
          title={
            owner
              ? tri(
                  lang,
                  "Sua biblioteca está vazia",
                  "Your library is empty",
                  "Tu biblioteca está vacía",
                )
              : tri(
                  lang,
                  "Nenhum jogo nesta biblioteca",
                  "No games in this library",
                  "Ningún juego en esta biblioteca",
                )
          }
          lead={
            owner
              ? tri(
                  lang,
                  "Adicione jogos pelo catálogo para montar sua primeira prateleira.",
                  "Add games from the catalog to build your first shelf.",
                  "Añade juegos desde el catálogo para armar tu primer estante.",
                )
              : tri(
                  lang,
                  "Esta coleção ainda não tem jogos públicos.",
                  "This collection has no public games yet.",
                  "Esta colección todavía no tiene juegos públicos.",
                )
          }
          role="status"
        />
      </div>
    );

  // The shelves in the words the status menu, the game page and the card
  // use for the same states (features/games/game-status.ts), in the plural.
  // They said "Concluídos" for what everything else calls "Jogado".
  const labels: Record<Filter, string> = {
    ALL: t.all,
    UNCLASSIFIED: tri(
      lang,
      "Não classificados",
      "Unclassified",
      "Sin clasificar",
    ),
    PLAYING: t.playing,
    BACKLOG: "Backlog",
    WISHLIST: t.wishlist,
    COMPLETED: tri(lang, "Jogados", "Played", "Jugados"),
    ON_HOLD: tri(lang, "Pausados", "Shelved", "En pausa"),
    DROPPED: tri(lang, "Abandonados", "Abandoned", "Abandonados"),
    LIKED: tri(lang, "Favoritos", "Favorites", "Favoritos"),
    RATED: t.rated,
  };
  return (
    <div className="library-workspace" data-pagination-scope>
      {views("games")}
      <nav
        ref={shelfRow}
        className={tabBarClass({
          className: cn(
            "mb-4 snap-x snap-proximity max-sm:-mx-0.5 max-sm:px-0.5",
            shelfFade,
          ),
        })}
        role="tablist"
        aria-label={tri(
          lang,
          "Filtros da biblioteca",
          "Library filters",
          "Filtros de la biblioteca",
        )}
      >
        {SHELVES.map((item) => (
          <button
            type="button"
            role="tab"
            key={item}
            aria-selected={filter === item}
            className={tabClass({
              className: "min-h-9.5 snap-start px-2.5 aria-selected:font-[620]",
            })}
            data-ui
            // Clicking the active shelf clears it, which is the way back to
            // everything now that there is no chip for it.
            onClick={() =>
              update({
                // `all` explicitly, because the absent parameter now means
                // PLAYING; without it clicking the active chip would land back
                // on the shelf it was meant to leave.
                filter: filter === item ? "all" : item.toLowerCase(),
              })
            }
          >
            <span>{labels[item]}</span>
            <strong className={tabCountClass({ count: counts[item] })}>
              {counts[item]}
            </strong>
          </button>
        ))}
      </nav>
      {/* The panel every shelf draws (`collectionToolbarClass`, the
          lists', the awards' and the captures'): the search on a row of its
          own below 1024px, then the order and the view. */}
      <div className={collectionToolbarClass}>
        <CollectionSearch
          lang={lang}
          value={query}
          onChange={setQuery}
          onSubmit={() => update({ q: query.trim() || null })}
          onClear={() => {
            setQuery("");
            update({ q: null });
          }}
          label={tri(
            lang,
            "Buscar na biblioteca",
            "Search library",
            "Buscar en la biblioteca",
          )}
          placeholder={tri(
            lang,
            "Buscar por título ou gênero",
            "Search title or genre",
            "Buscar por título o género",
          )}
        />
        {/* The filter row every workspace draws (the captures', the
            lists'): what it orders by named inside it, kept on a phone,
            where it used to be hidden, and a row of its own there, where
            beside the view switch it was cut ("Atualizados recent..."). */}
        <div className={collectionFiltersClass}>
          <FilterSelect
            className="max-sm:basis-full"
            icon={SORT_ICONS[sort]}
            label={t.sort}
            value={sort}
            options={(
              [
                [
                  "recent",
                  tri(
                    lang,
                    "Atualizados recentemente",
                    "Recently updated",
                    "Actualizados recientemente",
                  ),
                ],
                [
                  "oldest",
                  tri(
                    lang,
                    "Mais antigos primeiro",
                    "Oldest first",
                    "Más antiguos primero",
                  ),
                ],
                [
                  "rating",
                  tri(
                    lang,
                    "Minha maior nota",
                    "My highest rating",
                    "Mi nota más alta",
                  ),
                ],
                ["title", "A–Z"],
                [
                  "year",
                  tri(
                    lang,
                    "Ano de lançamento",
                    "Release year",
                    "Año de lanzamiento",
                  ),
                ],
              ] as [Sort, string][]
            ).map(([value, label]) => ({
              value,
              label,
              icon: SORT_ICONS[value],
            }))}
            onChange={(value) =>
              update({
                sort: value === "recent" ? null : value,
              })
            }
          />
          <ViewSwitch
            value={view}
            label={tri(
              lang,
              "Modo de visualização",
              "View mode",
              "Modo de visualización",
            )}
            items={[
              {
                value: "grid",
                label: tri(
                  lang,
                  "Visualizar em grade",
                  "Grid view",
                  "Vista de cuadrícula",
                ),
                icon: <LayoutGrid size={15} />,
              },
              {
                value: "list",
                label: tri(
                  lang,
                  "Visualizar em lista",
                  "List view",
                  "Vista de lista",
                ),
                icon: <List size={15} />,
              },
            ]}
            onChange={(next) => update({ view: next === "grid" ? null : next })}
          />
        </div>
      </div>
      <div className="library-results-meta" data-pagination-start>
        <span>
          {visibleRecords.length.toLocaleString(lang)}{" "}
          {visibleRecords.length === 1 ? t.gameLower : t.gamesLower}
        </span>
        {totalPages > 1 && (
          <span>
            {tri(lang, "Página", "Page", "Página")} {currentPage} / {totalPages}
          </span>
        )}
      </div>
      {!pageRecords.length ? (
        <div className="library-filter-empty">
          <span aria-hidden>
            <Search size={22} />
          </span>
          <h2>
            {tri(
              lang,
              "Nenhum jogo encontrado",
              "No games found",
              "No se encontraron juegos",
            )}
          </h2>
          <p>
            {tri(
              lang,
              "Tente outra busca ou escolha uma prateleira diferente.",
              "Try another search or choose a different shelf.",
              "Prueba otra búsqueda o elige un estante diferente.",
            )}
          </p>
          {/* Shows everything rather than "clearing": with no All chip left,
              the empty state is where somebody needs the way out, and naming
              the destination beats naming the operation. */}
          <button
            type="button"
            onClick={() => {
              setQuery("");
              update({ q: null, filter: "all" });
            }}
          >
            {tri(
              lang,
              "Ver todos os jogos",
              "See every game",
              "Ver todos los juegos",
            )}
          </button>
        </div>
      ) : (
        <div className="library-results" data-view={view}>
          {/* Without this, a removed card is gone between two renders and its
              exit animation never gets a chance to run. `popLayout` takes the
              leaving card out of flow so the others close the gap while it
              fades rather than after. */}
          <AnimatePresence initial={false} mode="popLayout">
            {pageRecords.map((record) => {
              const game = byId.get(record.igdb_id)!;
              return (
                <QuickGameCard
                  key={game.id}
                  game={game}
                  initial={record}
                  lang={lang}
                  enabled={owner}
                  removable={owner}
                  onStateChange={(next) => updateRecord(game.id, next)}
                  onRemove={owner ? () => removeRecord(game.id) : undefined}
                  // No line of its own: the card says the year and who made
                  // it, the way it does on a profile, a studio's page and
                  // every shelf on the home page. The library used to print
                  // the genres instead, which wrapped to two lines and was
                  // the one shelf that read differently from the rest.
                />
              );
            })}
          </AnimatePresence>
        </div>
      )}
      <Pagination
        page={currentPage}
        totalPages={totalPages}
        lang={lang}
        className="library-pagination"
        onGo={(next) => update({ page: next === 1 ? null : String(next) })}
      />
    </div>
  );
}

function matchesFilter(record: LibraryRecord, filter: Filter) {
  if (filter === "ALL") return true;
  if (filter === "UNCLASSIFIED")
    return (
      record.status === "BACKLOG" &&
      !record.playing &&
      !record.backlog &&
      !record.wishlist
    );
  // The flag, not the status: a game can be played and being played.
  if (filter === "PLAYING") return record.playing;
  if (filter === "BACKLOG") return record.backlog;
  if (filter === "WISHLIST")
    return record.wishlist || record.status === "WISHLIST";
  if (filter === "LIKED") return record.liked;
  if (filter === "RATED") return record.quick_rating !== null;
  return record.status === filter;
}
function compareRecords(
  a: LibraryRecord,
  b: LibraryRecord,
  games: Map<number, Game>,
  sort: Sort,
) {
  const gameA = games.get(a.igdb_id)!;
  const gameB = games.get(b.igdb_id)!;
  if (sort === "oldest") return a.updated_at.localeCompare(b.updated_at);
  if (sort === "rating")
    return (
      (b.quick_rating ?? -1) - (a.quick_rating ?? -1) ||
      gameA.name.localeCompare(gameB.name)
    );
  if (sort === "title") return gameA.name.localeCompare(gameB.name);
  if (sort === "year")
    return (
      (gameB.releaseYear ?? 0) - (gameA.releaseYear ?? 0) ||
      gameA.name.localeCompare(gameB.name)
    );
  return b.updated_at.localeCompare(a.updated_at);
}
