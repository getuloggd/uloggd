"use client";

import * as Dialog from "@/components/ui/dialog";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Search, SearchX, X } from "lucide-react";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { CatalogOption } from "@/integrations/igdb/igdb";
import { Pagination } from "@/components/shared/pagination";
import { QuickGameCard } from "@/features/library/components/quick-game-card";
import { SearchSubmit } from "@/features/search/components/search-submit";
import {
  primaryGameCompany,
  shortPlatform,
} from "@/features/games/game-company";
import { GameMetaLine } from "@/features/games/components/game-meta-line";
import { gameTypeLabel } from "@/features/games/components/game-lineage";
import { SpawndLogo } from "@/features/games/components/spawnd-logo";
import { statusPillClass } from "@/components/ui/status-pill";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { useApi } from "@/shared/hooks/use-api";
import { useScrollFade } from "@/shared/hooks/use-scroll-fade";
import { LoadError } from "@/components/ui/load-error";
import { SearchScopeTabs } from "@/features/search/components/search-scope-tabs";
import { useSearchCounts } from "@/features/search/hooks/use-search-counts";
import {
  readCatalogFilters,
  writeCatalogFilters,
} from "@/features/catalog/catalog-filters";
import {
  CATALOG_FILTERS,
  CATALOG_FILTER_GROUPS,
  CATALOG_SORT_LABELS,
  activeFilterCount,
  filterCompanionMissing,
  isDefaultFilterValue,
  usesViewerFilters,
  type CatalogFilterKey,
  type CatalogSearchFilters,
} from "@/features/catalog/catalog-filter-definitions";
import { CATALOG_SORTS } from "@/features/catalog/catalog-policy";
import {
  catalogToolbarClasses,
  catalogToolbarFrameClass,
} from "@/features/catalog/catalog-toolbar-classes";
import {
  catalogSearchHref,
  demoCountSearch,
  quickFilterOn,
  reversedRanges,
  sameSearch,
  toggleQuickFilter,
  withoutFilterValue,
  withoutFilters,
  type QuickFilter,
} from "@/features/catalog/catalog-search-state";
import { EmptyState } from "@/components/shared/empty-state";
import { ShallowLink, shallowNavigate } from "@/components/shared/shallow-link";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/shared/utils/utils";
import { CatalogResultsGridSkeleton } from "./catalog-results-skeleton";
import { SearchHero } from "./search-hero";
import {
  Count,
  FilterDrawerContent,
  FiltersTrigger,
  SortSelect,
  quickChipClass,
  say,
} from "./catalog-filter-controls";
import {
  CatalogFilterFields,
  ageStepName,
  invalidNumbers,
  languageName,
  type CatalogFilterOptions,
  type LearnableList,
} from "./catalog-filter-fields";
import type { AgeRatingBoard } from "@/features/age/age-ratings";
import type { LibrarySnapshot } from "@/features/library/server/library-state";
import type { PublicGame } from "@/server/api/shapes";

/** One game as `/api/v1/games` answers it. */
type ApiCatalogGame = PublicGame & { spawnd_available: boolean };

type ApiCatalogPage = {
  data: ApiCatalogGame[];
  page: { total_items: number; total_pages: number };
};

/** The public shape, back into the one the cards were written for. */
function catalogGame(game: ApiCatalogGame) {
  return {
    id: game.id,
    slug: game.slug,
    name: game.name,
    coverUrl: game.cover_url,
    releaseYear: game.release_year,
    // A replica still on the previous build answers without it.
    type: game.type ?? null,
    rating: game.rating,
    genres: game.genres,
    platforms: game.platforms,
    developers: game.developers,
    publishers: game.publishers,
    // A replica still on the build before it answers without: the company
    // is then printed without its link.
    primaryCompany: game.primary_company ?? null,
    spawndAvailable: game.spawnd_available,
  };
}

/**
 * The line under a result's name: the year and the studio, each a link
 * (`GameMetaLine`), the platform it is on, and the community's score.
 *
 * The platform leads to the search for its games when the filter knows it
 * by that name (`platformId`, from the filter's own list); otherwise it is
 * only a word. IGDB's platform names carry a parenthetical nobody says out
 * loud, "PC (Microsoft Windows)", which on its own overran the card, so the
 * line says the short one (`shortPlatform`). The sentence about there being
 * no score was the longest fact of the line and the least worth saying.
 */
function ResultMeta({
  game,
  platformId,
  rating,
  lang,
}: {
  game: ReturnType<typeof catalogGame>;
  platformId: number | undefined;
  rating: number | null;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const platform = shortPlatform(game.platforms[0]);
  const parts: ReactNode[] = [];
  if (game.releaseYear || primaryGameCompany(game))
    parts.push(<GameMetaLine game={game} lang={lang} />);
  if (platform)
    parts.push(
      platformId ? (
        <Link
          className="game-meta-link"
          href={`/${lang}/search?platforms=${platformId}`}
          prefetch={false}
          aria-label={tri(
            lang,
            `Jogos para ${platform}`,
            `Games on ${platform}`,
            `Juegos para ${platform}`,
          )}
        >
          {platform}
        </Link>
      ) : (
        platform
      ),
    );
  if (rating !== null) parts.push(`${t.community} ${rating}/100`);
  return parts.map((part, index) => (
    <Fragment key={index}>
      {index > 0 && " · "}
      {part}
    </Fragment>
  ));
}

/**
 * What a result is when it is not the game itself (a DLC, an expansion, a
 * port), on the top left corner of its cover, the one the card leaves free.
 * A search for a name returns the game and its add-ons side by side, under
 * the same cover art, and only this tells them apart before one is opened.
 */
function CategoryTag({ type, lang }: { type: number | null; lang: UiLang }) {
  const label = gameTypeLabel(type, lang);
  if (!label) return null;
  return (
    <span
      className={statusPillClass({
        className:
          "pointer-events-none absolute top-1.75 left-1.75 z-3 max-w-[calc(100%-14px)] border-white/12 bg-(--image-control) text-(--image-foreground) backdrop-blur-sm",
      })}
    >
      <span className="min-w-0 truncate">{label}</span>
    </span>
  );
}

/**
 * Whether the hero's search box is wide enough for the long placeholder. On a
 * phone (up to 620px) the box leaves the text about 117px at 320 and 187px at
 * 390, and the long one was cut mid-word ("edição ou ex"); the short one is
 * sized for 117px in every language. The server and the first render say no,
 * so a phone never shows the cut text, even before hydration, and a wider
 * screen swaps in the long one as soon as it hydrates.
 */
const WIDE_SEARCH = "(min-width: 38.8125rem)";
function subscribeWide(onChange: () => void) {
  const query = window.matchMedia(WIDE_SEARCH);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

type SavedState = {
  status:
    "WISHLIST" | "BACKLOG" | "PLAYING" | "COMPLETED" | "DROPPED" | "ON_HOLD";
  playing: boolean;
  backlog: boolean;
  wishlist: boolean;
  liked: boolean;
  quick_rating: number | null;
  custom_cover_url: string | null;
} | null;

/** The viewer's own games, which only somebody signed in can filter by. */
const VIEWER_KEYS = CATALOG_FILTERS.filter(
  (definition) => "viewer" in definition,
).map((definition) => definition.key);

/**
 * The toolbar's toggles, in the order of the owner's reference bar. Words
 * only, as there, but for spawnd's mark on Demos: with an icon each, the six
 * a signed-in reader has no longer fitted beside "Filtros" and the order at
 * 1440px. Where they do fit on that row is `catalog-toolbar-classes.ts`.
 */
const QUICK: { quick: QuickFilter; viewer?: true }[] = [
  { quick: "demo" },
  { quick: "released" },
  { quick: "upcoming" },
  { quick: "played", viewer: true },
  { quick: "inLibrary", viewer: true },
  { quick: "unplayed", viewer: true },
];

function quickLabel(lang: UiLang, quick: QuickFilter) {
  for (const definition of CATALOG_FILTERS) {
    if (definition.key === quick) return say(lang, definition.label);
    // Released and coming soon are the two values of one choice.
    if (definition.key === "releaseStatus")
      for (const choice of definition.values)
        if (choice.value === quick) return say(lang, choice.label);
  }
  return quick;
}

type Chip = {
  id: string;
  label: string;
  key: CatalogFilterKey;
  value?: string | number;
};

/**
 * One removable chip per value the drawer set: an id, a name or a language
 * out of a list, or a single filter. The toolbar's own toggles are not here;
 * they show themselves pressed.
 */
function filterChips(
  filters: CatalogSearchFilters,
  options: CatalogFilterOptions,
  lang: UiLang,
): Chip[] {
  const values = filters as unknown as Record<string, unknown>;
  const named: Partial<Record<CatalogFilterKey, CatalogOption[]>> = {
    platforms: options.platforms,
    genres: options.genres,
    themes: options.themes,
    modes: options.modes,
    perspectives: options.perspectives,
    types: options.types,
    publishers: options.publishers,
    franchises: options.franchises,
    collections: options.collections,
  };
  return CATALOG_FILTERS.flatMap((definition): Chip[] => {
    const value = values[definition.key];
    if (
      "quick" in definition ||
      isDefaultFilterValue(definition, value) ||
      filterCompanionMissing(definition, values)
    )
      return [];
    const label = say(lang, definition.label);
    const chip = (text: string, item?: string | number): Chip => ({
      id: `${definition.key}-${item ?? ""}`,
      label: text,
      key: definition.key,
      value: item,
    });
    switch (definition.kind) {
      case "ids":
        return (value as number[]).map((id) =>
          chip(
            named[definition.key]?.find((option) => option.id === id)?.name ??
              String(id),
            id,
          ),
        );
      case "names":
        return (value as string[]).map((name) => chip(name, name));
      case "languages":
        return (value as string[]).map((tag) =>
          chip(`${label}: ${languageName(lang, tag)}`, tag),
        );
      case "tokens":
        return (value as string[]).map((token) =>
          chip(
            say(
              lang,
              definition.values.find((choice) => choice.value === token)!.label,
            ),
            token,
          ),
        );
      case "flag":
        return [chip(label)];
      case "choice": {
        const choice = say(
          lang,
          definition.values.find((one) => one.value === value)!.label,
        );
        return [
          chip(
            definition.key === "genresMode" || definition.key === "themesMode"
              ? `${label}: ${choice}`
              : choice,
          ),
        ];
      }
      case "number": {
        const number = (value as number).toLocaleString(lang);
        switch (definition.key) {
          case "yearFrom":
          case "yearTo":
            return [chip(`${label} ${number}`)];
          case "hoursMin":
          case "hoursMax":
            return [chip(`${label} ${number} h`)];
          case "libraryCountMin":
            return [
              chip(
                tri(
                  lang,
                  `Em ${number}+ bibliotecas`,
                  `In ${number}+ libraries`,
                  `En ${number}+ bibliotecas`,
                ),
              ),
            ];
          default:
            return [chip(`${label}: ${number}`)];
        }
      }
      case "age": {
        const [board, step] = String(value).toLowerCase().split(":");
        return [chip(`${label} ${ageStepName(board as AgeRatingBoard, step)}`)];
      }
    }
  });
}

/**
 * The catalogue search.
 *
 * The page used to search on the server and answer with the results, so the
 * whole page waited on IGDB, and every filter, sort and page number was a
 * round trip that rendered the page again for a frame that had not changed.
 * The frame, the filters and their options are known without searching: they
 * render at once, and the results are asked for from the browser through
 * `/api/v1/games`, the same address an integration would use.
 *
 * The URL is still the source of truth, because a search is worth sharing and
 * worth landing on. The filters are read from it here, with the same reader the
 * API uses, and changing one moves the address with the native history call,
 * which Next folds into its router without rendering the page again.
 *
 * Above the results is a toolbar after the owner's reference bar: "Filtros"
 * with its count, a row of toggles (spawnd's demos, released and coming
 * soon, and for somebody signed in their played, library and unplayed
 * games), and the order on the right. Everything else is in the drawer
 * "Filtros" opens, grouped as the filter definitions group it.
 */
export function CatalogSearchWorkspace({
  lang,
  options: arrivedOptions,
  enabled,
  currentYear,
  createMode = null,
  showScopeTabs = false,
}: {
  lang: UiLang;
  options: CatalogFilterOptions;
  /** Signed in: the viewer's own state on the cards, and their own filters. */
  enabled: boolean;
  currentYear: number;
  createMode?: "review" | "screenshot" | null;
  /**
   * The tabs to the other kinds of search. Drawn here rather than handed in,
   * because they carry the current query to the scope they open, and the query
   * changes in this component without the page rendering again.
   */
  showScopeTabs?: boolean;
}) {
  const t = uiText(lang);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const wideSearch = useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE_SEARCH).matches,
    () => false,
  );
  const addressed = useMemo(
    () => readCatalogFilters(searchParams),
    [searchParams],
  );
  // Somebody signed out has no games of their own to filter by: a link that
  // carries those filters searches the catalogue without them, rather than
  // asking for an answer the API would refuse.
  const filters = useMemo(
    () =>
      enabled
        ? addressed
        : {
            ...addressed,
            ...Object.fromEntries(VIEWER_KEYS.map((key) => [key, false])),
          },
    [addressed, enabled],
  );
  const searchCounts = useSearchCounts(filters.query);
  const pageRef = useRef<HTMLElement>(null);

  // Options the reader found by searching inside the drawer (a franchise, a
  // publisher outside the first five hundred), so their chips have a name.
  const [learned, setLearned] = useState<
    Partial<Record<LearnableList, CatalogOption[]>>
  >({});
  const options = useMemo(() => {
    const merged = { ...arrivedOptions };
    for (const list of Object.keys(learned) as LearnableList[]) {
      const known = new Set(merged[list].map((option) => option.id));
      merged[list] = [
        ...merged[list],
        ...(learned[list] ?? []).filter((option) => !known.has(option.id)),
      ];
    }
    return merged;
  }, [arrivedOptions, learned]);
  // A result's platform by the name it carries, for its link to the search
  // for that platform's games.
  const platformIds = useMemo(
    () => new Map(options.platforms.map((option) => [option.name, option.id])),
    [options.platforms],
  );

  // The previous results stay on screen, dimmed by the existing pending style,
  // while the next ones load. The skeleton is for the first load only, when
  // there is nothing to show yet.
  const search = writeCatalogFilters(filters).toString();
  // An answer about the viewer's own games is never kept for later: the
  // memory is the page's, not the account's, so it would outlive a change to
  // the library, or a switch to another account.
  const personal = usesViewerFilters(filters);
  const results = useApi<ApiCatalogPage>(
    `/games${search ? `?${search}` : ""}`,
    // Back on this tab with the same words, the results already seen show at
    // once instead of being fetched again.
    { keepPrevious: true, remember: personal ? 0 : 60_000 },
  );
  const games = useMemo(
    () => (results.payload?.data ?? []).map(catalogGame),
    [results.payload],
  );
  const total = results.payload?.page.total_items ?? 0;
  const totalPages = results.payload?.page.total_pages ?? 0;
  const firstLoad = results.loading && !results.payload;
  const pending = results.loading;

  // How many of these results are playable on spawnd, for the Demos chip:
  // the same search narrowed to the demos, of which only the total is read.
  // With the chip on, that is the results' own total.
  const demoPath = filters.demo
    ? null
    : `/games?${writeCatalogFilters(demoCountSearch(filters))}`;
  const demoAnswer = useApi<ApiCatalogPage>(demoPath, {
    keepPrevious: true,
    remember: personal ? 0 : 60_000,
  });
  const demoCount = filters.demo
    ? results.payload
      ? total
      : null
    : (demoAnswer.payload?.page.total_items ?? null);

  // The community's scores and the viewer's own state for the games on show.
  // Both depend on which games those are, so they follow the results rather
  // than racing them; the cards take the viewer's state when it lands.
  const shownIds = games.map((game) => game.id).join(",");
  const ratings = useApi<{
    data: { igdb_id: number; rating: number; rating_count: number }[];
  }>(shownIds ? `/games/ratings?ids=${shownIds}` : null, {
    keepPrevious: true,
    remember: 60_000,
  });
  const communityRatings = useMemo(
    () =>
      Object.fromEntries(
        (ratings.payload?.data ?? []).map((row) => [
          row.igdb_id,
          { rating: row.rating, count: row.rating_count },
        ]),
      ) as Record<number, { rating: number; count: number }>,
    [ratings.payload],
  );
  const cards = useApi<LibrarySnapshot>(
    enabled && shownIds ? `/library/cards?ids=${shownIds}` : null,
    { keepPrevious: true },
  );
  const saved = useMemo(
    () =>
      Object.fromEntries(
        (cards.payload?.data ?? []).map((row) => [row.igdb_id, row]),
      ) as Record<number, SavedState>,
    [cards.payload],
  );

  const [query, setQuery] = useState(filters.query);
  // The box follows the address when the address changes from elsewhere: the
  // back button, a chip being removed, a link to another search.
  const [seenQuery, setSeenQuery] = useState(filters.query);
  if (seenQuery !== filters.query) {
    setSeenQuery(filters.query);
    setQuery(filters.query);
  }
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState<CatalogSearchFilters>(filters);

  useEffect(() => {
    pageRef.current?.setAttribute("data-hydrated", "true");
  }, []);

  /** The address only. The results read it and fetch for themselves. */
  function go(next: CatalogSearchFilters, push = false) {
    shallowNavigate(catalogSearchHref(pathname, window.location.search, next), {
      replace: !push,
    });
  }

  const draftDirty = !sameSearch(draft, filters);
  const draftProblems =
    reversedRanges(draft).length + invalidNumbers(draft).length;
  const canApply = draftDirty && draftProblems === 0 && !pending;
  function applyFilters() {
    if (!canApply) return;
    setFiltersOpen(false);
    go({ ...draft, query: filters.query, sort: filters.sort, page: 1 });
  }

  const chips = filterChips(filters, options, lang);
  // The drawer's button counts what is set inside it; the toolbar's toggles
  // show their own state.
  const drawerCount = activeFilterCount(filters, { includeQuick: false });
  const appliedCount = activeFilterCount(filters);
  const draftCount = activeFilterCount(draft);
  /**
   * Back to the whole catalogue, keeping what was typed and how it is ordered.
   *
   * These links went to the bare path, so clearing the filters also erased
   * the search: typing "mario", narrowing by platform and pressing the link
   * under the chips left you on an empty search box. The same link in the
   * other scopes keeps the query, and so does this one now.
   */
  const clearFiltersHref = catalogSearchHref(
    pathname,
    searchParams.toString(),
    withoutFilters(filters),
  );

  /**
   * What the chosen sort quietly requires, so the count makes sense.
   *
   * A highest-rated sort with no vote floor surfaces one-vote hundreds, so
   * the search adds one (see searchCatalogGames), and the anticipated sort
   * asks for hype. Unsaid, the only sign was the total dropping from 299 to
   * 136 when the order changed. The default order carries a floor of its own,
   * and saying so on every visit would be noise about the ordinary case.
   */
  const sortFloor =
    filters.sort === "rating" && filters.ratingCountMin === null
      ? // The floor the search applies (search-provider.ts) is three
        // ratings; this said ten.
        tri(
          lang,
          "com 3 votos ou mais",
          "with 3 votes or more",
          "con 3 votos o más",
        )
      : filters.sort === "hype" && !filters.anticipatedOnly
        ? tri(
            lang,
            "com expectativa registrada",
            "with recorded anticipation",
            "con expectativa registrada",
          )
        : null;
  const sortOptions = CATALOG_SORTS.map((sort) => ({
    value: sort,
    label: say(lang, CATALOG_SORT_LABELS[sort]),
  }));
  const quick = QUICK.filter((chip) => enabled || !chip.viewer);
  const toolbar = catalogToolbarClasses(enabled);
  const { ref: chipRow, fade: chipFade } = useScrollFade<HTMLDivElement>(
    `${demoCount}-${enabled}`,
  );
  // On a phone the toggles scroll sideways, and a link that arrives with some
  // on ("?library=1&unplayed=1") opened with them past the edge, so nothing
  // in sight said the search was narrowed. The row opens with the pressed
  // ones in view, the first one always, as the scope tabs do with the current
  // tab. Again when the Demos count lands, since it widens the first toggle
  // and pushes the rest along; never on a press, which would move the row
  // under the finger.
  const demoCountLanded = demoCount !== null;
  useLayoutEffect(() => {
    const node = chipRow.current;
    const pressed = node?.querySelectorAll<HTMLElement>(
      '[aria-pressed="true"]',
    );
    if (!node || !pressed?.length) return;
    const origin = node.getBoundingClientRect().left - node.scrollLeft;
    const first = pressed[0].getBoundingClientRect();
    const last = pressed[pressed.length - 1].getBoundingClientRect();
    // 28px is the fade's width: a toggle under it reads as cut.
    const left = first.left - origin - 28;
    const right = Math.min(last.right - origin + 28, left + node.clientWidth);
    const target =
      left < node.scrollLeft
        ? Math.max(0, left)
        : right > node.scrollLeft + node.clientWidth
          ? right - node.clientWidth
          : null;
    if (target !== null) node.scrollTo({ left: target, behavior: "instant" });
  }, [chipRow, demoCountLanded]);

  return (
    <main
      ref={pageRef}
      className="catalog-search-page"
      data-pending={pending || undefined}
    >
      <SearchHero
        title={
          createMode
            ? tri(
                lang,
                createMode === "review"
                  ? "Qual jogo você quer avaliar?"
                  : "De qual jogo são seus shots e clips?",
                createMode === "review"
                  ? "Which game do you want to review?"
                  : "Which game are your shots and clips from?",
                createMode === "review"
                  ? "¿Qué juego quieres reseñar?"
                  : "¿De qué juego son tus shots y clips?",
              )
            : tri(
                lang,
                "Encontre exatamente o que jogar",
                "Find exactly what to play",
                "Encuentra exactamente qué jugar",
              )
        }
        lead={
          createMode
            ? tri(
                lang,
                createMode === "review"
                  ? "Selecione uma capa para abrir o estúdio de avaliação."
                  : "Selecione uma capa para publicar na galeria.",
                createMode === "review"
                  ? "Select a cover to open the review studio."
                  : "Select a cover to post to the gallery.",
                createMode === "review"
                  ? "Selecciona una portada para abrir el estudio de reseñas."
                  : "Selecciona una portada para publicar en la galería.",
              )
            : tri(
                lang,
                "Cruze plataformas, gêneros, engines, modos, época e recepção para encontrar o jogo certo.",
                "Cross platforms, genres, engines, modes, era, and reception to find the right game.",
                "Cruza plataformas, géneros, motores, modos, época y recepción para encontrar el juego adecuado.",
              )
        }
      >
        <form
          className="catalog-search-main-form"
          onSubmit={(event) => {
            event.preventDefault();
            go({ ...filters, query: query.trim(), page: 1 });
          }}
        >
          <label className="catalog-search-main-field">
            <Search size={20} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={
                wideSearch
                  ? tri(
                      lang,
                      "Nome do jogo, edição ou expansão…",
                      "Game, edition, or expansion name…",
                      "Nombre del juego, edición o expansión…",
                    )
                  : tri(lang, "Jogo ou DLC…", "Game or DLC…", "Juego o DLC…")
              }
              aria-label={tri(
                lang,
                "Buscar jogos",
                "Search games",
                "Buscar juegos",
              )}
            />
          </label>
          <button
            type="button"
            className="catalog-search-clear"
            data-hidden={!query || undefined}
            tabIndex={query ? undefined : -1}
            aria-hidden={!query || undefined}
            onClick={() => setQuery("")}
            aria-label={t.clear}
          >
            <X size={17} />
          </button>
          <SearchSubmit lang={lang} pending={pending} />
        </form>
      </SearchHero>

      {/* Drawn by the server only for games, so every other tab can swap itself
          in the browser from here. */}
      {showScopeTabs && (
        <SearchScopeTabs
          lang={lang}
          active="games"
          query={filters.query}
          serverScope="games"
          counts={searchCounts}
        />
      )}

      <Dialog.Root
        open={filtersOpen}
        onOpenChange={(open) => {
          if (open) setDraft(filters);
          setFiltersOpen(open);
        }}
      >
        <FilterDrawerContent
          lang={lang}
          className="h-[min(85dvh,720px)] sm:h-auto"
          canClear={draftCount > 0}
          onClear={() => setDraft(withoutFilters(draft))}
          note={
            draftDirty
              ? tri(
                  lang,
                  "Alterações pendentes",
                  "Pending changes",
                  "Cambios pendientes",
                )
              : tri(
                  lang,
                  `${draftCount} ${draftCount === 1 ? "filtro ativo" : "filtros ativos"}`,
                  `${draftCount} ${draftCount === 1 ? "active filter" : "active filters"}`,
                  `${draftCount} ${draftCount === 1 ? "filtro activo" : "filtros activos"}`,
                )
          }
          canApply={canApply}
          applyLabel={
            pending
              ? t.applying
              : tri(lang, "Aplicar filtros", "Apply filters", "Aplicar filtros")
          }
          onApply={applyFilters}
        >
          <CatalogFilterFields
            lang={lang}
            draft={draft}
            onDraft={setDraft}
            options={options}
            signedIn={enabled}
            currentYear={currentYear}
            onEnter={applyFilters}
            onLearn={(list, option) =>
              setLearned((current) => ({
                ...current,
                [list]: [...(current[list] ?? []), option],
              }))
            }
          />
        </FilterDrawerContent>

        <div className="catalog-search-workspace">
          <section
            className="catalog-results-panel"
            aria-busy={pending}
            data-pagination-scope
          >
            <header
              className={cn(
                "mb-4.5 grid min-w-0 gap-3.5 border-b border-line pb-3.5",
                catalogToolbarFrameClass,
              )}
              data-pagination-start
            >
              <div className="min-w-0">
                <h2 className="m-0 mt-1.25 text-19 font-[630] tracking-[-0.035em] text-fg">
                  {filters.query
                    ? tri(
                        lang,
                        `Jogos para “${filters.query}”`,
                        `Games for “${filters.query}”`,
                        `Juegos para “${filters.query}”`,
                      )
                    : tri(
                        lang,
                        "Explore o catálogo",
                        "Explore the catalog",
                        "Explora el catálogo",
                      )}
                </h2>
                <p className="m-0 mt-1.25 text-11 text-muted">
                  {firstLoad
                    ? tri(lang, "Buscando...", "Searching...", "Buscando...")
                    : tri(
                        lang,
                        `${total.toLocaleString(lang)} encontrados${sortFloor ? ` ${sortFloor}` : ""} · ${games.length} nesta página`,
                        `${total.toLocaleString(lang)} found${sortFloor ? ` ${sortFloor}` : ""} · ${games.length} on this page`,
                        `${total.toLocaleString(lang)} encontrados${sortFloor ? ` ${sortFloor}` : ""} · ${games.length} en esta página`,
                      )}
                </p>
              </div>
              {/* A phone has the drawer and the order on one row and the
                  toggles under them, scrolling sideways; wider, one row with
                  the toggles between the two, from where they fit
                  (catalog-toolbar-classes.ts). */}
              <div className={toolbar.row}>
                <FiltersTrigger lang={lang} count={drawerCount} />
                <div
                  ref={chipRow}
                  role="group"
                  aria-label={tri(
                    lang,
                    "Filtros rápidos",
                    "Quick filters",
                    "Filtros rápidos",
                  )}
                  className={cn(
                    "-m-1 flex min-w-0 items-center gap-1.5 overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
                    toolbar.toggles,
                    chipFade,
                  )}
                  data-quick-filters
                >
                  {quick.map(({ quick: id, viewer }, index) => (
                    <span key={id} className="contents">
                      {viewer && !quick[index - 1]?.viewer && (
                        <span
                          aria-hidden
                          className="mx-0.5 h-5 w-px flex-none bg-line"
                        />
                      )}
                      <button
                        type="button"
                        className={quickChipClass}
                        aria-pressed={quickFilterOn(filters, id)}
                        onClick={() => go(toggleQuickFilter(filters, id))}
                        data-ui
                      >
                        {id === "demo" && (
                          <SpawndLogo compact className="h-3.5 w-2.5" />
                        )}
                        {quickLabel(lang, id)}
                        {id === "demo" && demoCount !== null && (
                          <Count value={demoCount} lang={lang} />
                        )}
                      </button>
                    </span>
                  ))}
                </div>
                <SortSelect
                  lang={lang}
                  value={filters.sort}
                  options={sortOptions}
                  onChange={(value) =>
                    go({
                      ...filters,
                      sort: value as CatalogSearchFilters["sort"],
                      page: 1,
                    })
                  }
                  // As wide as "Mais populares" at least, not the 172px the
                  // other scopes keep, which the six toggles need beside it.
                  className={cn("w-full sm:w-auto sm:min-w-34", toolbar.sort)}
                />
              </div>
              {chips.length > 0 && (
                <div
                  className="flex min-w-0 flex-wrap items-center gap-1.5"
                  aria-label={tri(
                    lang,
                    "Filtros ativos",
                    "Active filters",
                    "Filtros activos",
                  )}
                  role="group"
                  data-active-filters
                >
                  {chips.map((chip) => (
                    <button
                      type="button"
                      key={chip.id}
                      className="inline-flex min-h-7.5 max-w-full min-w-0 items-center gap-1.5 rounded-8 border border-brand/30 bg-brand-wash px-2.5 text-11 font-semibold text-brand-tonal transition-colors duration-(--motion-quick) hover:border-brand/55 hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-9"
                      aria-label={tri(
                        lang,
                        `Remover ${chip.label}`,
                        `Remove ${chip.label}`,
                        `Quitar ${chip.label}`,
                      )}
                      onClick={() =>
                        go(withoutFilterValue(filters, chip.key, chip.value))
                      }
                      data-ui
                    >
                      <span className="min-w-0 truncate">{chip.label}</span>
                      <X size={12} aria-hidden className="flex-none" />
                    </button>
                  ))}
                  <ShallowLink
                    href={clearFiltersHref}
                    className="inline-flex min-h-7.5 items-center rounded-8 px-2 text-11 font-semibold text-muted no-underline transition-colors duration-(--motion-quick) hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-9"
                    data-ui
                  >
                    {t.clearFilters}
                  </ShallowLink>
                </div>
              )}
            </header>

            {results.error != null && (
              <LoadError
                lang={lang}
                onRetry={results.reload}
                what={tri(lang, "os jogos", "the games", "los juegos")}
              />
            )}
            {cards.error != null && (
              <LoadError
                lang={lang}
                onRetry={cards.reload}
                what={tri(
                  lang,
                  "os dados da sua biblioteca",
                  "your library data",
                  "los datos de tu biblioteca",
                )}
              />
            )}
            {ratings.error != null && (
              <LoadError
                lang={lang}
                onRetry={ratings.reload}
                what={tri(
                  lang,
                  "as notas da comunidade",
                  "the community ratings",
                  "las notas de la comunidad",
                )}
              />
            )}
            {firstLoad ? (
              <CatalogResultsGridSkeleton />
            ) : (results.error || results.loading) &&
              !games.length ? null : games.length ? (
              <div className="catalog-results-grid" key={filters.page}>
                {games.map((game) => (
                  <div className="catalog-result-entry" key={game.id}>
                    <QuickGameCard
                      game={game}
                      initial={saved[game.id] ?? null}
                      lang={lang}
                      enabled={
                        enabled &&
                        cards.payload !== null &&
                        !cards.loading &&
                        !cards.error
                      }
                      spawndAvailable={game.spawndAvailable}
                      coverMark={<CategoryTag type={game.type} lang={lang} />}
                      hrefSuffix={
                        createMode === "review"
                          ? "?review=1"
                          : createMode === "screenshot"
                            ? "?screenshot=1"
                            : ""
                      }
                      meta={
                        <ResultMeta
                          game={game}
                          platformId={platformIds.get(game.platforms[0] ?? "")}
                          rating={communityRatings[game.id]?.rating ?? null}
                          lang={lang}
                        />
                      }
                    />
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={SearchX}
                title={tri(
                  lang,
                  "Nenhum jogo nesse cruzamento",
                  "No games in this combination",
                  "Ningún juego en esta combinación",
                )}
                lead={tri(
                  lang,
                  "Remova um filtro ou amplie o período para reencontrar o catálogo.",
                  "Remove a filter or widen the period to bring the catalog back.",
                  "Quita un filtro o amplía el periodo para recuperar el catálogo.",
                )}
                action={
                  <ShallowLink
                    href={clearFiltersHref}
                    className={buttonClass()}
                    data-ui
                  >
                    {t.clearFilters}
                  </ShallowLink>
                }
                role="status"
              />
            )}

            <Pagination
              page={filters.page}
              totalPages={totalPages}
              pending={pending}
              lang={lang}
              onGo={(page) => go({ ...filters, page }, true)}
            />
          </section>

          {/* From 1440px: what this search is, at a glance. The chips and the
              pager it used to repeat are the toolbar's and the results'. */}
          <aside
            className="catalog-context-rail"
            aria-label={tri(
              lang,
              "Resumo da busca",
              "Search summary",
              "Resumen de la búsqueda",
            )}
          >
            <section className="catalog-context-card">
              <header>
                <strong>
                  {tri(lang, "Sua busca", "Your search", "Tu búsqueda")}
                </strong>
                {appliedCount > 0 && <span>{appliedCount}</span>}
              </header>
              <dl>
                <div>
                  <dt>{tri(lang, "Ordenação", "Sorting", "Ordenación")}</dt>
                  <dd>{say(lang, CATALOG_SORT_LABELS[filters.sort])}</dd>
                </div>
                {filters.query && (
                  <div>
                    <dt>{tri(lang, "Termo", "Query", "Consulta")}</dt>
                    <dd>{filters.query}</dd>
                  </div>
                )}
                {CATALOG_FILTER_GROUPS.map(({ group, label }) => {
                  const count = activeFilterCount(filters, { groups: [group] });
                  return count > 0 ? (
                    <div key={group}>
                      <dt>{say(lang, label)}</dt>
                      <dd>
                        {tri(
                          lang,
                          `${count} ${count === 1 ? "filtro" : "filtros"}`,
                          `${count} ${count === 1 ? "filter" : "filters"}`,
                          `${count} ${count === 1 ? "filtro" : "filtros"}`,
                        )}
                      </dd>
                    </div>
                  ) : null;
                })}
              </dl>
              {appliedCount === 0 ? (
                <p>
                  {tri(
                    lang,
                    "Nenhum filtro aplicado.",
                    "No filters applied.",
                    "Ningún filtro aplicado.",
                  )}
                </p>
              ) : (
                <ShallowLink href={clearFiltersHref}>
                  {t.clearFilters}
                </ShallowLink>
              )}
            </section>
          </aside>
        </div>
      </Dialog.Root>
    </main>
  );
}
