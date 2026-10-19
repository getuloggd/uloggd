"use client";

import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Eye,
  EyeOff,
  Gamepad2,
  Layers3,
  RotateCcw,
  Search,
} from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { shallowNavigate } from "@/components/shared/shallow-link";
import { useState } from "react";
import { SearchSubmit } from "@/features/search/components/search-submit";
import {
  FilterSelect,
  type FilterOption,
} from "@/components/shared/filter-select";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  collectionFiltersClass,
  collectionSearchClass,
  collectionToolbarClass,
} from "@/features/lists/collection-toolbar-classes";

/**
 * Filters for the Galeria: a search, the game, the spoilers and the order.
 *
 * The tabs above this choose the kind (Shots or Clips); the spoilers are a
 * filter here, as the game and the order are. They were the tabs until the
 * Galeria had two kinds, and one control per question still holds: nothing
 * else on the page sets `spoilers`.
 *
 * Filters compose instead of replacing each other, so narrowing by game does
 * not silently discard the search someone typed, and the kind in the address
 * rides along with every one of them.
 */
export type ShotsFilterState = {
  game: string;
  spoilers: "all" | "safe" | "spoilers";
  order: "new" | "old";
  query: string;
};

export function ShotsWorkspaceControls({
  lang,
  state,
  games,
}: {
  lang: UiLang;
  state: ShotsFilterState;
  games: FilterOption[];
}) {
  const t = uiText(lang);
  const pathname = usePathname();
  const params = useSearchParams();
  const [query, setQuery] = useState(state.query);

  function navigate(next: Record<string, string | null>) {
    const merged = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(next)) {
      if (value === null) merged.delete(key);
      else merged.set(key, value);
    }
    // Any filter change starts from the first page: staying on page four of a
    // result set that no longer has four pages shows nothing.
    merged.delete("page");
    const search = merged.toString();
    // The gallery reads the URL and fetches for itself, so the address is all
    // that has to change. `router.push` asked the server to render the page
    // again for a frame that had not changed.
    shallowNavigate(search ? `${pathname}?${search}` : pathname);
  }

  const activeFilters =
    (state.game !== "all" ? 1 : 0) +
    (state.spoilers !== "all" ? 1 : 0) +
    (state.order !== "new" ? 1 : 0) +
    (state.query ? 1 : 0);

  return (
    <section
      className={collectionToolbarClass}
      aria-label={tri(
        lang,
        "Filtros da galeria",
        "Gallery filters",
        "Filtros de la galería",
      )}
    >
      <form
        role="search"
        className={collectionSearchClass}
        onSubmit={(event) => {
          event.preventDefault();
          navigate({ q: query.trim() || null });
        }}
      >
        <Search size={15} aria-hidden className="flex-none" />
        <label htmlFor="shots-query" className="sr-only">
          {tri(
            lang,
            "Buscar na galeria",
            "Search the gallery",
            "Buscar en la galería",
          )}
        </label>
        <input
          id="shots-query"
          className="min-w-0 flex-1 self-stretch border-0 bg-transparent text-12 font-medium text-fg outline-none placeholder:text-muted"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={tri(
            lang,
            "Jogo ou descrição…",
            "Game or description…",
            "Juego o descripción…",
          )}
          maxLength={80}
          enterKeyHint="search"
        />
        <SearchSubmit lang={lang} className="self-stretch" />
      </form>

      {/* On a phone each select takes a row of its own: the game, where a
          game's name has the room, then the spoilers, then the order whole
          ("Mais recentes" was cut when two shared a row). From 621px they
          share a row, and from 1024px they follow the search on its row
          while they fit, as the other shelves' do (ShotsBodySkeleton waits
          in the same rows). */}
      <div className={collectionFiltersClass}>
        {games.length > 1 && (
          <FilterSelect
            className="max-sm:basis-full"
            icon={<Gamepad2 size={14} aria-hidden />}
            label={tri(lang, "Jogo", "Game", "Juego")}
            value={state.game}
            options={games}
            onChange={(value) =>
              navigate({ game: value === "all" ? null : value })
            }
          />
        )}
        <FilterSelect
          className="max-sm:basis-full"
          icon={<EyeOff size={14} aria-hidden />}
          label={tri(lang, "Spoilers", "Spoilers", "Spoilers")}
          value={state.spoilers}
          options={[
            {
              value: "all",
              label: t.all,
              icon: <Layers3 size={14} aria-hidden />,
            },
            {
              value: "safe",
              label: tri(lang, "Sem spoiler", "Spoiler-free", "Sin spoiler"),
              icon: <Eye size={14} aria-hidden />,
            },
            {
              value: "spoilers",
              label: tri(lang, "Com spoiler", "With spoilers", "Con spoiler"),
              icon: <EyeOff size={14} aria-hidden />,
            },
          ]}
          onChange={(value) =>
            navigate({ spoilers: value === "all" ? null : value })
          }
        />
        <FilterSelect
          icon={
            state.order === "old" ? (
              <ArrowUpNarrowWide size={14} aria-hidden />
            ) : (
              <ArrowDownWideNarrow size={14} aria-hidden />
            )
          }
          label={tri(lang, "Ordem", "Order", "Orden")}
          value={state.order}
          options={[
            {
              value: "new",
              label: t.newest,
              icon: <ArrowDownWideNarrow size={14} aria-hidden />,
            },
            {
              value: "old",
              label: t.oldest,
              icon: <ArrowUpNarrowWide size={14} aria-hidden />,
            },
          ]}
          onChange={(value) =>
            navigate({ sort: value === "new" ? null : value })
          }
        />
        {activeFilters > 0 && (
          <button
            type="button"
            data-ui
            className={cn(
              "ml-auto inline-flex min-h-10 flex-none items-center gap-1.75 rounded-8 border border-control bg-raised px-2.5 text-11 font-[580] text-muted",
              "transition-[background-color,border-color,color] duration-(--motion-quick) hover:border-brand hover:bg-brand-wash hover:text-fg",
              "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
            )}
            onClick={() => {
              setQuery("");
              // Every filter goes; the tab the reader is on stays.
              shallowNavigate(
                params.get("kind") === "clips"
                  ? `${pathname}?kind=clips`
                  : pathname,
              );
            }}
          >
            <RotateCcw size={14} aria-hidden />
            {t.clear}
          </button>
        )}
      </div>
    </section>
  );
}
