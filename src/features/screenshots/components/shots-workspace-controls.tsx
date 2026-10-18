"use client";

import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Gamepad2,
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

/**
 * Filters for the screenshots workspace: a search, the game and the order.
 *
 * Spoilers are filtered by the tabs above this alone. A "Spoilers" dropdown
 * here set the same address parameter as the tabs, under different words in
 * English, so the page had two controls for one question.
 *
 * Filters compose instead of replacing each other, so narrowing by game does
 * not silently discard the search someone typed.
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
      className="grid gap-2.5 rounded-12 border border-edge bg-panel p-2.25 sm:p-3"
      aria-label={tri(
        lang,
        "Filtros das capturas",
        "Screenshot filters",
        "Filtros de capturas",
      )}
    >
      <form
        role="search"
        className={cn(
          "flex min-h-11 min-w-0 items-center gap-2 rounded-9 border border-field bg-(--field-fill) py-0.75 pr-0.75 pl-3 text-muted",
          "transition-colors duration-(--motion-quick) hover:not-focus-within:border-field-hover focus-within:border-brand",
          "has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand",
        )}
        onSubmit={(event) => {
          event.preventDefault();
          navigate({ q: query.trim() || null });
        }}
      >
        <Search size={15} aria-hidden className="flex-none" />
        <label htmlFor="shots-query" className="sr-only">
          {tri(
            lang,
            "Buscar capturas",
            "Search screenshots",
            "Buscar capturas",
          )}
        </label>
        <input
          id="shots-query"
          className="h-9 min-w-0 flex-1 border-0 bg-transparent text-12 font-medium text-fg outline-none placeholder:text-muted"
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

      {/* On a phone the game takes a row of its own, where a game's name
          has the room, and the order follows on the next row whole ("Mais
          recentes" was cut when the two shared one). From 621px they share
          a row (ShotsBodySkeleton waits in the same rows). */}
      <div className="flex flex-wrap items-center gap-1.75">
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
              shallowNavigate(pathname);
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
