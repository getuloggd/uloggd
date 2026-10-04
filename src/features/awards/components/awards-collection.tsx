"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDownAZ,
  Check,
  ChevronDown,
  Clock3,
  FilePen,
  Heart,
  History,
  Layers3,
  LoaderCircle,
  Plus,
  Search,
  Trophy,
  X,
} from "lucide-react";
import * as Select from "@/components/ui/select";
import { SearchSubmit } from "@/features/search/components/search-submit";
import { LoadError } from "@/components/ui/load-error";
import { api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { AwardPreview } from "@/features/awards/awards";
import { AwardPreviewCard } from "./award-preview-card";
import { ListCardsSkeleton } from "@/features/lists/components/list-cards-skeleton";

type Status = "ALL" | "PUBLISHED" | "DRAFT";
type Sort = "recent" | "oldest" | "name" | "likes";
type Filters = { status: Status; sort: Sort; q: string };
type Page = { data: AwardPreview[]; has_more: boolean; matching: number };

const DEFAULTS: Filters = { status: "ALL", sort: "recent", q: "" };

/**
 * A shelf of award editions, with the same toolbar a shelf of lists has.
 *
 * The heading and the count, a search, the selects, and a grid of cards the
 * same size as list cards. `username` is whose shelf; without it this is the
 * community's published editions. The status select is the owner's alone:
 * nobody else can see a draft, so offering them the choice would be offering
 * an empty page.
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

  // Typing searches after a pause; the button skips the pause.
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setFilters((prev) => (prev.q === query ? prev : { ...prev, q: query })),
      350,
    );
    return () => clearTimeout(timer);
  }, [query]);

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

  function picker<T extends string>(
    label: string,
    value: T,
    options: { value: T; label: string; icon: typeof Layers3 }[],
    onPick: (value: T) => void,
  ) {
    return (
      <label className="lists-toolbar-select">
        <span>{label}</span>
        <Select.Root value={value} onValueChange={(next) => onPick(next as T)}>
          <Select.Trigger className="editor-select-trigger">
            <Select.Value>
              {options.find((option) => option.value === value)?.label}
            </Select.Value>
            <Select.Icon>
              <ChevronDown size={14} />
            </Select.Icon>
          </Select.Trigger>
          <Select.Portal>
            <Select.Content
              className="editor-select-menu"
              position="popper"
              sideOffset={6}
              collisionPadding={12}
            >
              <Select.Viewport>
                {options.map(({ value: option, label: name, icon: Icon }) => (
                  <Select.Item
                    key={option}
                    value={option}
                    className="editor-select-option"
                  >
                    <Icon size={14} />
                    <Select.ItemText>{name}</Select.ItemText>
                    <Select.ItemIndicator>
                      <Check size={13} />
                    </Select.ItemIndicator>
                  </Select.Item>
                ))}
              </Select.Viewport>
            </Select.Content>
          </Select.Portal>
        </Select.Root>
      </label>
    );
  }

  return (
    <section className="lists-collection awards-collection">
      <header className="lists-toolbar">
        <div className="lists-toolbar-heading">
          <h2>{heading}</h2>
          <p>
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
        </div>
        <div className="lists-toolbar-controls">
          <form
            className="lists-search"
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              setFilters((prev) => ({ ...prev, q: query.trim() }));
            }}
          >
            <label className="search-field-hit">
              {loading ? (
                <LoaderCircle className="spin" size={15} aria-hidden />
              ) : (
                <Search size={15} aria-hidden />
              )}
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                maxLength={60}
                aria-label={tri(
                  lang,
                  "Buscar premiação",
                  "Search awards",
                  "Buscar premiación",
                )}
                placeholder={tri(
                  lang,
                  "Buscar premiação",
                  "Search awards",
                  "Buscar premiación",
                )}
              />
            </label>
            <button
              type="button"
              className="lists-search-clear"
              data-hidden={!query ? true : undefined}
              aria-label={t.clearSearch}
              onClick={() => {
                setQuery("");
                setFilters((prev) => ({ ...prev, q: "" }));
              }}
            >
              <X size={14} />
            </button>
            <SearchSubmit lang={lang} pending={loading} />
          </form>
          {owner &&
            picker(
              tri(lang, "Status", "Status", "Estado"),
              filters.status,
              statusOptions,
              (status) => setFilters((prev) => ({ ...prev, status })),
            )}
          {picker(t.sort, filters.sort, sortOptions, (sort) =>
            setFilters((prev) => ({ ...prev, sort })),
          )}
          {filtersActive && (
            <button
              type="button"
              className="lists-clear-filters"
              onClick={() => {
                setQuery("");
                setFilters(DEFAULTS);
              }}
            >
              <X size={13} />
              {t.clearFilters}
            </button>
          )}
        </div>
      </header>

      {error && (
        <LoadError lang={lang} onRetry={() => setRetry((count) => count + 1)} />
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
