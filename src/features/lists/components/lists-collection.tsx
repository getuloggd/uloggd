"use client";

import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";

import {
  FilterSelect,
  type FilterOption,
} from "@/components/shared/filter-select";
import {
  ArrowDownAZ,
  Clock3,
  Filter,
  Gamepad2,
  Grid3x3,
  Heart,
  History,
  Layers3,
  LayoutGrid,
  ListOrdered,
  LoaderCircle,
  Plus,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import {
  FileBrowserPath,
  FileBrowserToolbar,
  FolderActionsMenu,
  FolderCard,
  FolderEmpty,
  FolderGrid,
  MoveToFolderMenu,
  NewFolderButton,
  browserListClass,
  browserRowClass,
  draggableItem,
  useBrowserView,
} from "@/components/shared/file-browser";
import { folderOrderAfterMove } from "@/components/shared/folder-order";
import { RelativeTime } from "@/components/shared/relative-time";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "@/shared/api/api-client";
import {
  listFolderToAsk,
  type ListFolder,
  type ListPreview,
  type ListSort,
  type ListVisibility,
} from "@/features/lists/lists-types";
import { VISIBILITIES, visibilityLabel } from "@/features/privacy/visibility";
import { VISIBILITY_MARKS } from "@/components/shared/visibility-select";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { ListPreviewCard } from "./list-preview-card";
import { ClearFilters } from "./collection-toolbar";
import { CreateListForm } from "./create-list-form";
import {
  collectionFiltersClass,
  collectionToolbarClass,
} from "@/features/lists/collection-toolbar-classes";
import { ListCardsSkeleton } from "./list-cards-skeleton";
import { LoadError } from "@/components/ui/load-error";
import { cn } from "@/shared/utils/utils";

type Mode = "ALL" | "RANKED" | "COLLECTION" | "TIERLIST" | "BINGO";
type Visibility = ListVisibility | "ALL";

/** A filter's choices, each with its mark, as the filter row draws them. */
type MarkedOption = { value: string; label: string; icon: LucideIcon };

function filterOptions(options: MarkedOption[]): FilterOption[] {
  return options.map(({ value, label, icon: Icon }) => ({
    value,
    label,
    icon: <Icon size={14} aria-hidden />,
  }));
}

/** The mark of the choice in force, beside its filter's name. */
function chosenMark(options: MarkedOption[], value: string) {
  const Icon = options.find((option) => option.value === value)?.icon;
  return Icon ? <Icon size={14} aria-hidden /> : null;
}

type Filters = {
  visibility: Visibility;
  mode: Mode;
  sort: ListSort;
  q: string;
  /** The open folder's short id, or "" at the root. */
  folder: string;
  /** The account's own lists, or the shared ones it helps build. */
  scope: "own" | "shared";
};

const NO_FOLDERS: ListFolder[] = [];

const DEFAULTS: Filters = {
  visibility: "ALL",
  mode: "ALL",
  sort: "recent",
  q: "",
  folder: "",
  scope: "own",
};

/** ALL still reads only lists permitted by the current reader's row policies. */
function isDefault(filters: Filters) {
  const base = DEFAULTS;
  return (
    filters.visibility === base.visibility &&
    filters.mode === base.mode &&
    filters.sort === base.sort &&
    !filters.q
  );
}

/**
 * Whether anything narrows the view beyond the tab being shown. The open
 * folder does not: it is where the reader is, not a filter on it.
 */
function isNarrowed(filters: Filters) {
  return !isDefault({ ...filters, scope: "own" });
}

function paramsFor(filters: Filters) {
  const url = new URLSearchParams();
  // The same default address works for owners, visitors, and followers.
  if (filters.visibility !== DEFAULTS.visibility)
    url.set("visibility", filters.visibility);
  if (filters.mode !== DEFAULTS.mode) url.set("mode", filters.mode);
  if (filters.sort !== DEFAULTS.sort) url.set("sort", filters.sort);
  if (filters.q) url.set("q", filters.q);
  if (filters.folder) url.set("folder", filters.folder);
  if (filters.scope === "shared") url.set("scope", "shared");
  return url;
}

/**
 * Somebody's lists: filters, sort, search, and a paginated grid.
 *
 * The same component whoever is reading. A visitor used to get a bare grid
 * with a "load more" under it and nothing else: no search, no sort, no way to
 * ask for only the rankings, on the same lists the owner could do all three
 * to. Two people looking at the same page saw two different pages, and the
 * one who could do less was the one who had not seen them before.
 *
 * What the owner still has to themselves is the visibility filter, because
 * only they control publication: visitors receive only rows they may read.
 *
 * Filters are URL-owned so the view is shareable and survives a refresh; the
 * server rendered the first page with the same params on load.
 *
 * The account's own lists are a file manager (2026-12-01, the owner's
 * reference is Square Cloud's file browser): the path ("Todas as listas >
 * 2026"), the toolbar, the folders as cards, then what the open place holds.
 * A list may sit on several shelves, so "Mover para pasta" ticks each folder
 * it is in, and dropping a card on a folder adds it there.
 */
export function ListsCollection({
  lang,
  ownerId,
  ownerUsername,
  owner,
  ownLabel,
  initial,
  total,
  grandTotal,
  pageSize,
  filters: initialFilters,
  folders: serverFolders = NO_FOLDERS,
  sharedTotal = 0,
  createOpen = false,
}: {
  lang: UiLang;
  ownerId: string;
  /**
   * Their username, which a report about one of their lists names: a card
   * of theirs has no byline to read it from.
   */
  ownerUsername?: string;
  /** Whether the reader is the person whose lists these are. */
  owner: boolean;
  /** The first tab: "Minhas listas" to the owner, "Listas de @x" to others. */
  ownLabel: string;
  /** Lists this account builds with other people, for the second tab. */
  sharedTotal?: number;
  initial: ListPreview[];
  total: number;
  grandTotal: number;
  pageSize: number;
  filters: Filters;
  /** Folders and counts visible to this reader. */
  folders?: ListFolder[];
  /** The owner's "Nova lista" opens at once (`?create=1`). */
  createOpen?: boolean;
}) {
  const t = uiText(lang);
  const pathname = usePathname();
  const router = useRouter();
  const [view, setView] = useBrowserView("lists");
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [query, setQuery] = useState(initialFilters.q);
  const [rows, setRows] = useState<ListPreview[]>(initial);
  // How many match what is being asked for now. It starts as the count the
  // server rendered with and follows every answer after that: a filter that
  // narrows two lists to one has to narrow the count with them, or the page
  // says "2 of 2" over one card and offers to load the rest of nothing.
  const [matching, setMatching] = useState(total);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<"first" | "more" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const activeKey = useRef(JSON.stringify(initialFilters));
  const filtered = matching;
  const done = rows.length >= filtered;
  const filtersActive = isNarrowed(filters);
  const shared = filters.scope === "shared";
  // The folders and their counts: the server's, adopted whenever a render
  // brings them, and the owner's own moves at once. A refresh of the whole
  // page can take long under load, and a card that still said "0 listas"
  // after a list went into it read as the move having failed.
  const [folders, setFolders] = useState(serverFolders);
  const [syncedFolders, setSyncedFolders] = useState(serverFolders);
  if (syncedFolders !== serverFolders) {
    setSyncedFolders(serverFolders);
    setFolders(serverFolders);
  }
  /** Reads the owner's folders again, on a request of its own. */
  const reloadFolders = async () => {
    try {
      const answer = await api.get<{ data: ListFolder[] }>(
        "/lists/folders",
        new AbortController().signal,
      );
      setFolders(answer.data);
    } catch {
      // The page's refresh brings them too.
    }
  };

  // A server render is the authoritative snapshot: the first paint, a
  // router.refresh() after the create dialog saves, or a back/forward. useState
  // ignores a changed `initial` prop, so without adopting it here a list created
  // in the dialog never showed up until a hard reload.
  const serverKey = useMemo(
    () =>
      [
        JSON.stringify(initialFilters),
        total,
        initial.map((row) => row.id).join(),
      ].join("|"),
    [initialFilters, total, initial],
  );
  const [syncedServerKey, setSyncedServerKey] = useState(serverKey);
  if (syncedServerKey !== serverKey) {
    setSyncedServerKey(serverKey);
    // A refresh can land while the client holds filters the server never
    // rendered. That payload describes a different view, so the client-side
    // fetch stays authoritative and this snapshot is dropped.
    if (JSON.stringify(initialFilters) === JSON.stringify(filters)) {
      setRows(initial);
      setMatching(total);
      setError(null);
    }
  }

  // Debounces free-text search but commits the other filters immediately.
  useEffect(() => {
    const handle = window.setTimeout(() => {
      if (query !== filters.q) setFilters((prev) => ({ ...prev, q: query }));
    }, 280);
    return () => window.clearTimeout(handle);
  }, [query, filters.q]);

  useEffect(() => {
    function restore() {
      const params = new URLSearchParams(window.location.search);
      const next = { ...DEFAULTS };
      const mode = params.get("mode");
      const visibility = params.get("visibility");
      const sort = params.get("sort");
      if (["RANKED", "COLLECTION", "TIERLIST", "BINGO"].includes(mode ?? ""))
        next.mode = mode as Mode;
      if (owner && VISIBILITIES.includes(visibility as ListVisibility))
        next.visibility = visibility as Visibility;
      if (["recent", "oldest", "name", "size", "likes"].includes(sort ?? ""))
        next.sort = sort as ListSort;
      next.q = (params.get("q") ?? "").slice(0, 60);
      // "NONE" was the unfiled chip; the root is that place now.
      const folder = params.get("folder") ?? "";
      next.folder = folder === "NONE" ? "" : folder;
      next.scope = params.get("scope") === "shared" ? "shared" : "own";
      setQuery(next.q);
      setFilters(next);
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [owner]);

  // Whenever filters change, refetch the first page and reset the URL.
  useEffect(() => {
    const key = JSON.stringify(filters);
    if (key === activeKey.current && attempt === 0) return;
    activeKey.current = key;
    const currentGeneration = ++generation.current;
    const params = paramsFor(filters);
    const nextUrl = params.toString()
      ? `${pathname}?${params.toString()}`
      : pathname;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl)
      window.history.pushState(null, "", nextUrl);
    const controller = new AbortController();
    setLoading(true);
    setLoadingMore(false);
    setError(null);
    const requestParams = new URLSearchParams(params);
    const asked = listFolderToAsk(filters);
    if (asked) requestParams.set("folder", asked);
    else requestParams.delete("folder");
    requestParams.set("profile", ownerId);
    requestParams.set("limit", String(pageSize));
    fetch(`/api/lists?${requestParams.toString()}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          if (
            [401, 403, 404].includes(response.status) &&
            !controller.signal.aborted
          )
            setRows([]);
          throw new Error(String(response.status));
        }
        const { lists: next, matching: found } = (await response.json()) as {
          lists: ListPreview[];
          matching?: number;
        };
        if (!Array.isArray(next)) throw new Error("invalid response");
        if (
          controller.signal.aborted ||
          generation.current !== currentGeneration
        )
          return;
        setRows(next);
        if (typeof found === "number") setMatching(found);
      })
      .catch((caught) => {
        if (
          controller.signal.aborted ||
          generation.current !== currentGeneration ||
          (caught as Error).name === "AbortError"
        )
          return;
        setError("first");
      })
      .finally(() => {
        if (
          !controller.signal.aborted &&
          generation.current === currentGeneration
        )
          setLoading(false);
      });
    return () => {
      controller.abort();
      generation.current += 1;
    };
  }, [filters, ownerId, pageSize, pathname, attempt]);

  async function loadMore() {
    if (loading || loadingMore || done) return;
    const currentGeneration = generation.current;
    setLoadingMore(true);
    setError(null);
    try {
      const params = paramsFor(filters);
      const asked = listFolderToAsk(filters);
      if (asked) params.set("folder", asked);
      else params.delete("folder");
      params.set("profile", ownerId);
      params.set("limit", String(pageSize));
      params.set("offset", String(rows.length));
      const response = await fetch(`/api/lists?${params.toString()}`);
      if (!response.ok) {
        if (
          [401, 403, 404].includes(response.status) &&
          generation.current === currentGeneration
        )
          setRows([]);
        throw new Error(String(response.status));
      }
      const { lists: next, matching: found } = (await response.json()) as {
        lists: ListPreview[];
        matching?: number;
      };
      if (!Array.isArray(next)) throw new Error("invalid response");
      if (generation.current !== currentGeneration) return;
      setRows((prev) =>
        next.length
          ? [
              ...prev,
              ...next.filter(
                (row) => !prev.some((existing) => existing.id === row.id),
              ),
            ]
          : prev,
      );
      if (typeof found === "number") setMatching(found);
    } catch {
      if (generation.current === currentGeneration) setError("more");
    }
    if (generation.current === currentGeneration) setLoadingMore(false);
  }

  const visibilityOptions = useMemo(
    () => [
      { value: "ALL" as const, label: t.all, icon: Layers3 },
      // The three the rest of the site offers, named and marked the same way.
      ...VISIBILITIES.map((value) => ({
        value,
        label: visibilityLabel(value, lang),
        icon: VISIBILITY_MARKS[value],
      })),
    ],
    [lang, t.all],
  );
  const sortOptions = useMemo(
    () => [
      {
        value: "recent" as const,
        label: tri(
          lang,
          "Atualizadas recentes",
          "Recently updated",
          "Actualizadas recientes",
        ),
        icon: Clock3,
      },
      {
        value: "oldest" as const,
        label: tri(lang, "Mais antigas", "Oldest first", "Más antiguas"),
        icon: History,
      },
      {
        value: "name" as const,
        label: tri(lang, "Nome (A→Z)", "Name (A→Z)", "Nombre (A→Z)"),
        icon: ArrowDownAZ,
      },
      {
        value: "size" as const,
        label: tri(lang, "Mais jogos", "Most games", "Más juegos"),
        icon: Gamepad2,
      },
      {
        value: "likes" as const,
        label: tri(lang, "Mais curtidas", "Most liked", "Más gustadas"),
        icon: Heart,
      },
    ],
    [lang],
  );
  // A filter beside the others rather than a row of tabs above them. Tabs
  // said these were three places to be, when they are one page asking which
  // of its lists to show, the same question as "public or private" and "newest
  // or largest" right next to it.
  const modeOptions = useMemo(
    () => [
      { value: "ALL" as const, label: t.all, icon: Filter },
      {
        value: "COLLECTION" as const,
        label: tri(lang, "Normal", "Plain", "Normal"),
        icon: Layers3,
      },
      {
        value: "RANKED" as const,
        label: tri(lang, "Ranking", "Ranking", "Ranking"),
        icon: ListOrdered,
      },
      // Pyramids are tier lists of another shape, and come with them.
      {
        value: "TIERLIST" as const,
        label: tri(lang, "Tierlist", "Tier list", "Tierlist"),
        icon: LayoutGrid,
      },
      { value: "BINGO" as const, label: "Bingo", icon: Grid3x3 },
    ],
    [lang, t.all],
  );

  const atRoot = !shared && !filters.folder;
  // The root holds the folders and the lists in none; a search or a filter
  // there looks through every folder instead, and the folders whose names
  // match the search stay above what it found.
  const rootShelf = atRoot && listFolderToAsk(filters) === "NONE";
  const openFolder = filters.folder
    ? folders.find((folder) => folder.public_id === filters.folder)
    : undefined;
  const onlySearching =
    filters.mode === DEFAULTS.mode &&
    filters.visibility === DEFAULTS.visibility;
  const shownFolders =
    atRoot && onlySearching
      ? folders.filter((folder) =>
          folder.name.toLowerCase().includes(filters.q.toLowerCase()),
        )
      : [];
  const manage = owner && !shared;
  const folderHref = (publicId: string) => {
    const params = paramsFor({ ...DEFAULTS, folder: publicId });
    return `${pathname}?${params.toString()}`;
  };
  const openPlace = (folder: string) => {
    setQuery("");
    setFilters((prev) => ({ ...prev, q: "", folder }));
  };

  /** Writes where a list is filed, then reads the place and the counts again. */
  const fileList = async (list: ListPreview, next: string[]) => {
    const before = list.folderIds ?? [];
    setRows((now) =>
      now.map((row) =>
        row.id === list.id ? { ...row, folderIds: next } : row,
      ),
    );
    setFolders((now) =>
      now.map((folder) => ({
        ...folder,
        lists: Math.max(
          0,
          folder.lists +
            Number(next.includes(folder.id)) -
            Number(before.includes(folder.id)),
        ),
      })),
    );
    try {
      await api.patch(`/lists/${list.id}`, { folder_ids: next });
    } finally {
      setAttempt((value) => value + 1);
      void reloadFolders();
      router.refresh();
    }
  };
  const dropInto = (folderId: string) => (listId: string) => {
    const list = rows.find((row) => row.id === listId);
    const ids = list?.folderIds ?? [];
    if (!list || ids.includes(folderId)) return;
    void fileList(list, [...ids, folderId]);
  };
  const dropOut = (listId: string) => {
    const list = rows.find((row) => row.id === listId);
    if (!list || !openFolder) return;
    void fileList(
      list,
      (list.folderIds ?? []).filter((id) => id !== openFolder.id),
    );
  };

  /** Moves a folder one place in the owner's order, writing what changed. */
  const moveFolder = async (index: number, by: -1 | 1) => {
    for (const change of folderOrderAfterMove(folders, index, by))
      await api.patch(`/lists/folders/${change.id}`, {
        position: change.position,
      });
    void reloadFolders();
    router.refresh();
  };

  // An empty folder says so in a word, as the gallery's does.
  const folderCount = (count: number) =>
    count
      ? tri(
          lang,
          `Pasta · ${count} ${count === 1 ? "lista" : "listas"}`,
          `Folder · ${count} ${count === 1 ? "list" : "lists"}`,
          `Carpeta · ${count} ${count === 1 ? "lista" : "listas"}`,
        )
      : tri(lang, "Pasta · vazia", "Folder · empty", "Carpeta · vacía");

  // A visitor with nothing to read is told so by the page; the owner keeps
  // the whole browser, since somebody with no lists is exactly the person
  // who might want to make one, or set their shelves up first.
  const nothingYet = !grandTotal && !sharedTotal;

  return (
    <section className="lists-collection grid gap-5.5">
      {/* Whose lists, the account's own or the shared ones it helps build,
          then the panel that searches and filters whichever tab is open:
          the library's and the captures' order. */}
      <div className="grid gap-3.5">
        {!nothingYet && (
          <div className={tabBarClass()} role="tablist" aria-label={t.lists}>
            {(
              [
                ["own", ownLabel, grandTotal],
                [
                  "shared",
                  tri(
                    lang,
                    "Listas colaborativas",
                    "Shared lists",
                    "Listas colaborativas",
                  ),
                  sharedTotal,
                ],
              ] as const
            ).map(([scope, label, count]) => (
              <button
                key={scope}
                type="button"
                role="tab"
                aria-selected={filters.scope === scope}
                className={tabClass()}
                data-ui
                onClick={() =>
                  setFilters((prev) =>
                    prev.scope === scope
                      ? prev
                      : { ...prev, scope, folder: "", visibility: "ALL" },
                  )
                }
              >
                {scope === "own" ? (
                  <Layers3 size={14} aria-hidden />
                ) : (
                  <Users size={14} aria-hidden />
                )}
                {label}
                <span className={tabCountClass({ count })}>{count}</span>
              </button>
            ))}
          </div>
        )}

        <section
          className={collectionToolbarClass}
          aria-label={tri(
            lang,
            "Filtros das listas",
            "List filters",
            "Filtros de las listas",
          )}
        >
          <FileBrowserToolbar
            lang={lang}
            query={query}
            onQuery={setQuery}
            pending={loading}
            label={
              openFolder
                ? tri(
                    lang,
                    `Filtrar a pasta ${openFolder.name}`,
                    `Filter the folder ${openFolder.name}`,
                    `Filtrar la carpeta ${openFolder.name}`,
                  )
                : tri(
                    lang,
                    "Buscar nas listas",
                    "Search the lists",
                    "Buscar en las listas",
                  )
            }
            placeholder={
              filters.folder
                ? tri(
                    lang,
                    "Filtrar nesta pasta",
                    "Filter this folder",
                    "Filtrar esta carpeta",
                  )
                : tri(
                    lang,
                    "Buscar em todas as listas",
                    "Search all lists",
                    "Buscar en todas las listas",
                  )
            }
            view={view}
            onView={setView}
            filters={
              // The filter row every workspace draws (the captures', the
              // library's): what each select chooses named inside it,
              // before the value, so the row reads on a phone without a
              // label over each, and the current choice's mark beside it.
              <div className={collectionFiltersClass}>
                <FilterSelect
                  className="max-sm:basis-full"
                  icon={chosenMark(modeOptions, filters.mode)}
                  label={tri(lang, "Tipo", "Kind", "Tipo")}
                  value={filters.mode}
                  options={filterOptions(modeOptions)}
                  onChange={(value) =>
                    setFilters((prev) => ({ ...prev, mode: value as Mode }))
                  }
                />
                {/* The owner's alone: a visitor has nothing to filter,
                    since the policies answer with the public ones whatever
                    is asked for. */}
                {owner && !shared && (
                  <FilterSelect
                    className="max-sm:basis-full"
                    icon={chosenMark(visibilityOptions, filters.visibility)}
                    label={t.visibility}
                    value={filters.visibility}
                    options={filterOptions(visibilityOptions)}
                    onChange={(value) =>
                      setFilters((prev) => ({
                        ...prev,
                        visibility: value as Visibility,
                      }))
                    }
                  />
                )}
                <FilterSelect
                  className="max-sm:basis-full"
                  icon={chosenMark(sortOptions, filters.sort)}
                  label={t.sort}
                  value={filters.sort}
                  options={filterOptions(sortOptions)}
                  onChange={(value) =>
                    setFilters((prev) => ({ ...prev, sort: value as ListSort }))
                  }
                />
                {filtersActive && (
                  <ClearFilters
                    lang={lang}
                    onClear={() => {
                      setQuery("");
                      setFilters((prev) => ({
                        ...DEFAULTS,
                        scope: prev.scope,
                        folder: prev.folder,
                      }));
                    }}
                  />
                )}
              </div>
            }
            actions={
              owner && (
                <>
                  {manage && (
                    <NewFolderButton
                      lang={lang}
                      onCreate={async (name) => {
                        await api.post("/lists/folders", { name });
                        await reloadFolders();
                        router.refresh();
                      }}
                    />
                  )}
                  <CreateListForm lang={lang} defaultOpen={createOpen} />
                </>
              )
            }
          />
        </section>
      </div>

      {!shared && (
        <div className="grid gap-3.5">
          <FileBrowserPath
            lang={lang}
            rootLabel={tri(
              lang,
              "Todas as listas",
              "All lists",
              "Todas las listas",
            )}
            rootHref={pathname}
            onRoot={() => openPlace("")}
            folder={
              filters.folder
                ? (openFolder?.name ?? tri(lang, "Pasta", "Folder", "Carpeta"))
                : null
            }
            onDropToRoot={manage ? dropOut : undefined}
            aside={
              !nothingYet && (
                <p className="m-0 text-12 text-muted" aria-live="polite">
                  {tri(
                    lang,
                    `${matching} ${matching === 1 ? "lista" : "listas"}`,
                    `${matching} ${matching === 1 ? "list" : "lists"}`,
                    `${matching} ${matching === 1 ? "lista" : "listas"}`,
                  )}
                </p>
              )
            }
          />
          {shownFolders.length > 0 && (
            <FolderGrid view={view} label={t.folders}>
              {shownFolders.map((folder, index) => (
                <FolderCard
                  key={folder.id}
                  view={view}
                  name={folder.name}
                  meta={folderCount(folder.lists)}
                  href={folderHref(folder.public_id)}
                  onOpen={() => openPlace(folder.public_id)}
                  onDropItem={manage ? dropInto(folder.id) : undefined}
                  actions={
                    manage && (
                      <FolderActionsMenu
                        lang={lang}
                        name={folder.name}
                        deleteLead={tri(
                          lang,
                          "As listas dentro dela continuam existindo, só saem desta pasta.",
                          "The lists in it stay; they only leave this folder.",
                          "Las listas que hay dentro siguen existiendo, solo salen de esta carpeta.",
                        )}
                        onRename={async (name) => {
                          await api.patch(`/lists/folders/${folder.id}`, {
                            name,
                          });
                          await reloadFolders();
                          router.refresh();
                        }}
                        onDelete={async () => {
                          await api.delete(`/lists/folders/${folder.id}`);
                          await reloadFolders();
                          router.refresh();
                          setAttempt((value) => value + 1);
                        }}
                        // The order is the whole shelf's, so it is offered
                        // only while the whole shelf is shown.
                        onMoveEarlier={
                          !filters.q && index > 0
                            ? () => void moveFolder(index, -1)
                            : undefined
                        }
                        onMoveLater={
                          !filters.q && index < folders.length - 1
                            ? () => void moveFolder(index, 1)
                            : undefined
                        }
                      />
                    )
                  }
                />
              ))}
            </FolderGrid>
          )}
        </div>
      )}

      {nothingYet ? (
        <EmptyState
          icon={Layers3}
          title={
            owner
              ? tri(
                  lang,
                  "Nenhuma lista ainda",
                  "No lists yet",
                  "Todavía sin listas",
                )
              : tri(
                  lang,
                  "Nenhuma lista pública",
                  "No public lists",
                  "Ninguna lista pública",
                )
          }
          lead={
            owner
              ? tri(
                  lang,
                  "Crie sua primeira coleção ou ranking para começar.",
                  "Create your first collection or ranking to get started.",
                  "Crea tu primera colección o ranking para comenzar.",
                )
              : tri(
                  lang,
                  "Esta pessoa ainda não publicou nenhuma lista.",
                  "This person has not published a list yet.",
                  "Esta persona todavía no publicó ninguna lista.",
                )
          }
        />
      ) : (
        <>
          {rows.length > 0 &&
            (view === "list" ? (
              <ul
                className={cn(browserListClass, "lists-row-list")}
                aria-busy={loading || undefined}
              >
                {rows.map((list) => (
                  <ListRow
                    key={list.id}
                    list={list}
                    lang={lang}
                    owner={owner && !shared}
                    tools={
                      manage && (
                        <MoveToFolderMenu
                          lang={lang}
                          folders={folders}
                          value={list.folderIds ?? []}
                          multiple
                          onChoose={(folder, on) =>
                            folder &&
                            void fileList(
                              list,
                              on
                                ? [...(list.folderIds ?? []), folder]
                                : (list.folderIds ?? []).filter(
                                    (id) => id !== folder,
                                  ),
                            )
                          }
                        />
                      )
                    }
                  />
                ))}
              </ul>
            ) : (
              <div className="lists-row" aria-busy={loading || undefined}>
                {rows.map((list) => (
                  <div
                    key={list.id}
                    className="relative min-w-0"
                    {...(manage ? draggableItem(list.id) : {})}
                  >
                    <ListPreviewCard
                      list={{
                        id: list.id,
                        publicId: list.publicId,
                        name: list.name,
                        description: list.description,
                        visibility: list.visibility,
                        ranked: list.ranked,
                        kind: list.kind,
                        tierShape: list.tierShape,
                        bingoCells: list.bingoCells,
                        draft: list.draft,
                        count: list.count,
                        // A shared list's byline names its owner; the rest
                        // are the collection's own.
                        ownerId: list.owner?.id ?? ownerId,
                        ownerUsername: list.owner ? null : ownerUsername,
                        owner: list.owner ?? null,
                      }}
                      covers={list.covers}
                      tierRows={list.tierRows}
                      lang={lang}
                      likes={list.likes}
                      likedByViewer={list.likedByViewer}
                      comments={list.comments}
                      // The reader's own shared tab lists what they help
                      // build, and a list's page offers no report to anyone
                      // who can edit it.
                      reportable={!(owner && shared)}
                    />
                    {/* Over the cover's corner, in the picture's own black
                        and white, as the gallery's tools sit on a tile. */}
                    {manage && (
                      <MoveToFolderMenu
                        lang={lang}
                        folders={folders}
                        value={list.folderIds ?? []}
                        multiple
                        className="absolute top-2 right-2 z-3 border border-white/22 bg-black/60 text-white/90 backdrop-blur-[6px] hover:bg-black/80 hover:text-white"
                        onChoose={(folder, on) =>
                          folder &&
                          void fileList(
                            list,
                            on
                              ? [...(list.folderIds ?? []), folder]
                              : (list.folderIds ?? []).filter(
                                  (id) => id !== folder,
                                ),
                          )
                        }
                      />
                    )}
                  </div>
                ))}
              </div>
            ))}

          {!rows.length && loading && <ListCardsSkeleton count={4} />}

          {!rows.length &&
            !loading &&
            !error &&
            filters.folder &&
            !filtersActive && (
              <FolderEmpty
                lang={lang}
                lead={
                  manage
                    ? tri(
                        lang,
                        'Use "Mover para pasta" em uma lista, ou arraste uma até aqui.',
                        'Use "Move to folder" on a list, or drag one here.',
                        'Usa "Mover a carpeta" en una lista, o arrastra una hasta aquí.',
                      )
                    : tri(
                        lang,
                        "Nenhuma lista visível nesta pasta.",
                        "No visible lists in this folder.",
                        "Ninguna lista visible en esta carpeta.",
                      )
                }
              />
            )}
          {!rows.length &&
            !loading &&
            !error &&
            !(filters.folder && !filtersActive) &&
            !(rootShelf && folders.length) && (
              <p className="lists-search-empty">
                {shared && !filtersActive
                  ? owner
                    ? tri(
                        lang,
                        "Você ainda não colabora em nenhuma lista. Quando alguém te convidar, ela aparece aqui.",
                        "You do not collaborate on any list yet. When someone invites you, it shows up here.",
                        "Todavía no colaboras en ninguna lista. Cuando alguien te invite, aparecerá aquí.",
                      )
                    : tri(
                        lang,
                        "Nenhuma lista colaborativa visível.",
                        "No visible shared lists.",
                        "Ninguna lista colaborativa visible.",
                      )
                  : tri(
                      lang,
                      "Nenhuma lista corresponde a este filtro.",
                      "No lists match this filter.",
                      "Ninguna lista coincide con este filtro.",
                    )}
              </p>
            )}

          {!done && rows.length > 0 && (
            <div className="load-more-row">
              <button
                type="button"
                onClick={loadMore}
                disabled={loading || loadingMore}
              >
                {loadingMore ? (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                ) : (
                  <Plus size={15} aria-hidden />
                )}
                {loadingMore ? t.loading : t.loadMore}
              </button>
            </div>
          )}

          {error && (
            <LoadError
              lang={lang}
              what={tri(lang, "as listas", "the lists", "las listas")}
              onRetry={() =>
                error === "more"
                  ? void loadMore()
                  : setAttempt((value) => value + 1)
              }
            />
          )}
        </>
      )}
    </section>
  );
}

/** Who sees a list, in the card's words: a list is "Pública", "Privada". */
function listVisibility(value: ListVisibility, lang: UiLang) {
  if (value === "FOLLOWERS") return uiText(lang).followers;
  return value === "PRIVATE"
    ? tri(lang, "Privada", "Private", "Privada")
    : tri(lang, "Pública", "Public", "Pública");
}

/** What a list is, in a word, as its card's mark says it. */
function kindWord(list: ListPreview, lang: UiLang) {
  if (list.kind === "BINGO") return "Bingo";
  if (list.kind === "TIERLIST")
    return list.tierShape === "ROWS"
      ? tri(lang, "Tierlist", "Tier list", "Tierlist")
      : tri(lang, "Pirâmide", "Pyramid", "Pirámide");
  return list.ranked
    ? tri(lang, "Ranking", "Ranking", "Ranking")
    : uiText(lang).list;
}

/**
 * One list in the browser's list view: its first cover, its name, what it is
 * and how many games, who sees it (to the owner), when it last changed, and
 * the owner's "Mover para pasta". Dragged onto a folder like its card.
 */
function ListRow({
  list,
  lang,
  owner,
  tools,
}: {
  list: ListPreview;
  lang: UiLang;
  owner: boolean;
  tools?: ReactNode;
}) {
  const cover =
    list.covers[0] ??
    list.bingoCells?.find((cell) => cell !== null) ??
    list.tierRows?.flatMap((row) => row.covers)[0];
  return (
    <li
      className={browserRowClass}
      data-context-kind="list"
      data-context-title={list.name}
      {...(tools ? draggableItem(list.id) : {})}
    >
      <span className="grid h-12 w-9 flex-none place-items-center overflow-hidden rounded-6 bg-inset text-muted">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cover.url}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
        ) : (
          <Layers3 size={16} aria-hidden />
        )}
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <Link
          href={`/${lang}/lists/${list.publicId}`}
          data-context-link
          data-ui
          className="truncate text-13 font-[620] text-fg no-underline hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
        >
          {list.name}
        </Link>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-11 text-muted">
          <span>{kindWord(list, lang)}</span>
          <span aria-hidden>·</span>
          <span>
            {tri(
              lang,
              `${list.count} ${list.count === 1 ? "jogo" : "jogos"}`,
              `${list.count} ${list.count === 1 ? "game" : "games"}`,
              `${list.count} ${list.count === 1 ? "juego" : "juegos"}`,
            )}
          </span>
          {owner && (
            <>
              <span aria-hidden>·</span>
              <span>
                {list.draft
                  ? tri(lang, "Rascunho", "Draft", "Borrador")
                  : listVisibility(list.visibility, lang)}
              </span>
            </>
          )}
          <span aria-hidden className="max-sm:hidden">
            ·
          </span>
          <RelativeTime
            value={list.updatedAt}
            lang={lang}
            className="max-sm:hidden"
          />
        </span>
      </span>
      {tools}
    </li>
  );
}
