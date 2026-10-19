"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDownAZ,
  Clock3,
  FilePen,
  Heart,
  History,
  Layers3,
  LoaderCircle,
  Plus,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import {
  FilterSelect,
  type FilterOption,
} from "@/components/shared/filter-select";
import { LoadError } from "@/components/ui/load-error";
import {
  sectionRowClass,
  sectionTitleClass,
} from "@/components/shared/page-sections";
import { api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { AwardPreview } from "@/features/awards/awards";
import { AwardPreviewCard } from "./award-preview-card";
import { ListCardsSkeleton } from "@/features/lists/components/list-cards-skeleton";
import {
  ClearFilters,
  CollectionSearch,
} from "@/features/lists/components/collection-toolbar";
import {
  collectionFiltersClass,
  collectionToolbarClass,
} from "@/features/lists/collection-toolbar-classes";

type Status = "ALL" | "PUBLISHED" | "DRAFT";
type Sort = "recent" | "oldest" | "name" | "likes";
type Filters = { status: Status; sort: Sort; q: string };
type Page = { data: AwardPreview[]; has_more: boolean; matching: number };

const DEFAULTS: Filters = { status: "ALL", sort: "recent", q: "" };

/**
 * A shelf of award editions, with the same toolbar a shelf of lists has.
 *
 * The panel with the search and the selects, the heading and the count, and
 * a grid of cards the same size as list cards. `username` is whose shelf;
 * without it this is the community's published editions. The status select
 * is the owner's alone: nobody else can see a draft, so offering them the
 * choice would be offering an empty page. The search reads the editions'
 * names, as the read always could (`q`); the shelf had no field for it.
 */
export function AwardsCollection({
  lang,
  username,
  owner,
  heading,
  initial,
  grandTotal,
}: {
  lang: UiLang;
  username: string | null;
  owner: boolean;
  heading: string;
  initial: Page;
  grandTotal: number;
}) {
  const t = uiText(lang);
  const [filters, setFilters] = useState<Filters>(DEFAULTS);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState(initial.data);
  const [matching, setMatching] = useState(initial.matching);
  const [hasMore, setHasMore] = useState(initial.has_more);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  // What the rows on screen answer. The server rendered the defaults, so the
  // first pass has nothing to fetch; comparing rather than counting passes
  // keeps that true when React runs an effect twice in development.
  const shown = useRef(JSON.stringify(DEFAULTS));
  const [retry, setRetry] = useState(0);

  // Types into the search freely and asks once the typing pauses, as the
  // lists' search does; the selects ask at once.
  useEffect(() => {
    const handle = window.setTimeout(() => {
      if (query.trim() !== filters.q)
        setFilters((prev) => ({ ...prev, q: query.trim() }));
    }, 280);
    return () => window.clearTimeout(handle);
  }, [query, filters.q]);

  function path(next: Filters, at: number) {
    const params = new URLSearchParams({
      page: String(at),
      sort: next.sort,
      ...(next.status !== "ALL" ? { status: next.status } : {}),
      ...(next.q ? { q: next.q } : {}),
    });
    if (username) params.set("username", username);
    else params.set("view", "community");
    return `/awards?${params}`;
  }

  useEffect(() => {
    const key = JSON.stringify(filters);
    if (key === shown.current && !retry) return;
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    api
      .get<Page>(path(filters, 1), controller.signal)
      .then((answer) => {
        shown.current = key;
        setRows(answer.data);
        setMatching(answer.matching);
        setHasMore(answer.has_more);
        setPage(1);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) setError(Boolean(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
    // `path` reads only `filters` and `username`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, username, retry]);

  async function loadMore() {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const answer = await api.get<Page>(path(filters, page + 1));
      setRows((current) => [
        ...current,
        ...answer.data.filter(
          (award) => !current.some((had) => had.public_id === award.public_id),
        ),
      ]);
      setHasMore(answer.has_more);
      setPage((current) => current + 1);
    } catch {
      setError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  const filtersActive =
    filters.status !== DEFAULTS.status ||
    filters.sort !== DEFAULTS.sort ||
    Boolean(filters.q);

  const statusOptions = [
    { value: "ALL" as const, label: t.all, icon: Layers3 },
    {
      value: "PUBLISHED" as const,
      label: tri(lang, "Publicadas", "Published", "Publicadas"),
      icon: Trophy,
    },
    {
      value: "DRAFT" as const,
      label: tri(lang, "Rascunhos", "Drafts", "Borradores"),
      icon: FilePen,
    },
  ];
  const sortOptions = [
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
    { value: "oldest" as const, label: t.oldest, icon: History },
    {
      value: "name" as const,
      label: tri(lang, "Nome (A→Z)", "Name (A→Z)", "Nombre (A→Z)"),
      icon: ArrowDownAZ,
    },
    {
      value: "likes" as const,
      label: tri(lang, "Mais curtidas", "Most liked", "Más gustadas"),
      icon: Heart,
    },
  ];

  /**
   * The filter row every shelf draws (the lists', the library's, the
   * captures'): what each select chooses named inside it, before the value,
   * and the mark of the choice in force. It had a small caps label over
   * each select, and "Atualizadas recentes" broke onto two lines on a
   * phone.
   */
  function filter<T extends string>(
    label: string,
    value: T,
    options: { value: T; label: string; icon: LucideIcon }[],
    onPick: (value: T) => void,
  ) {
    const Chosen = options.find((option) => option.value === value)?.icon;
    return (
      <FilterSelect
        className="max-sm:basis-full"
        icon={Chosen ? <Chosen size={14} aria-hidden /> : null}
        label={label}
        value={value}
        options={options.map(
          ({ value: option, label: name, icon: Icon }): FilterOption => ({
            value: option,
            label: name,
            icon: <Icon size={14} aria-hidden />,
          }),
        )}
        onChange={(next) => onPick(next as T)}
      />
    );
  }

  return (
    <section className="lists-collection awards-collection grid gap-5.5">
      {/* The panel every shelf draws (the library's, the captures', the
          lists'), then the heading over what it found. */}
      <section
        className={collectionToolbarClass}
        aria-label={tri(
          lang,
          "Filtros das premiações",
          "Award filters",
          "Filtros de los premios",
        )}
      >
        <CollectionSearch
          lang={lang}
          value={query}
          onChange={setQuery}
          onSubmit={() => setFilters((prev) => ({ ...prev, q: query.trim() }))}
          onClear={() => {
            setQuery("");
            setFilters((prev) => ({ ...prev, q: "" }));
          }}
          pending={loading}
          label={tri(
            lang,
            "Buscar nas premiações",
            "Search the awards",
            "Buscar en los premios",
          )}
          placeholder={tri(
            lang,
            "Buscar premiação",
            "Search awards",
            "Buscar premio",
          )}
        />
        <div className={collectionFiltersClass}>
          {owner &&
            filter(
              tri(lang, "Status", "Status", "Estado"),
              filters.status,
              statusOptions,
              (status) => setFilters((prev) => ({ ...prev, status })),
            )}
          {filter(t.sort, filters.sort, sortOptions, (sort) =>
            setFilters((prev) => ({ ...prev, sort })),
          )}
          {filtersActive && (
            <ClearFilters
              lang={lang}
              onClear={() => {
                setQuery("");
                setFilters(DEFAULTS);
              }}
            />
          )}
        </div>
      </section>

      {/* The heading with what it found, closer to the cards than to the
          panel, as the captures' is: 28px under the panel (22px on a
          phone) and 14px over the cards. They were 22px from both. */}
      <div className="grid gap-3.5 sm:mt-1.5">
        <header className={sectionRowClass}>
          <h2 className={sectionTitleClass}>{heading}</h2>
          <p className="m-0 flex-none text-11 font-[550] text-muted tabular-nums">
            {filtersActive
              ? tri(
                  lang,
                  `${matching} de ${grandTotal}`,
                  `${matching} of ${grandTotal}`,
                  `${matching} de ${grandTotal}`,
                )
              : tri(
                  lang,
                  `${grandTotal} no total`,
                  `${grandTotal} total`,
                  `${grandTotal} en total`,
                )}
          </p>
        </header>

        {error && (
          <LoadError
            lang={lang}
            onRetry={() => setRetry((count) => count + 1)}
          />
        )}

        {rows.length > 0 && (
          <div className="lists-row" aria-busy={loading || undefined}>
            {rows.map((award) => (
              <AwardPreviewCard
                key={award.public_id}
                award={award}
                lang={lang}
                showAuthor={!username}
              />
            ))}
          </div>
        )}

        {!rows.length && loading && <ListCardsSkeleton count={4} />}

        {!rows.length && !loading && !error && (
          <p className="lists-search-empty">
            {filtersActive
              ? tri(
                  lang,
                  "Nenhuma premiação corresponde a este filtro.",
                  "No awards match this filter.",
                  "Ningún premio coincide con este filtro.",
                )
              : owner
                ? tri(
                    lang,
                    "Você ainda não criou uma premiação. Comece pelo botão acima.",
                    "You have not made any awards yet. Start with the button above.",
                    "Todavía no creaste ningún premio. Empieza con el botón de arriba.",
                  )
                : tri(
                    lang,
                    "Nenhuma premiação publicada ainda.",
                    "No published awards yet.",
                    "Todavía no hay premios publicados.",
                  )}
          </p>
        )}
      </div>

      {hasMore && rows.length > 0 && (
        <div className="load-more-row">
          <button
            type="button"
            onClick={() => void loadMore()}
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
    </section>
  );
}
