"use client";

import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Eye,
  EyeOff,
  Gamepad2,
  Layers3,
  RotateCcw,
} from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { shallowNavigate } from "@/components/shared/shallow-link";
import { useEffect, useState, type ReactNode } from "react";
import {
  FilterSelect,
  type FilterOption,
} from "@/components/shared/filter-select";
import {
  FileBrowserToolbar,
  type BrowserView,
} from "@/components/shared/file-browser";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  collectionFiltersClass,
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
 * not silently discard the search someone typed, and the kind and the open
 * folder in the address ride along with every one of them.
 *
 * It is the file browser's toolbar (`FileBrowserToolbar`): the search
 * filters as it is typed into (the address follows a moment later), then
 * these selects, grid or list, and the owner's "Nova pasta". The upload
 * stays the hero's "Publicar na galeria".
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
  folderName,
  view,
  onView,
  actions,
}: {
  lang: UiLang;
  state: ShotsFilterState;
  games: FilterOption[];
  /** The open folder's name, or nothing at the gallery's root. */
  folderName?: string | null;
  view: BrowserView;
  onView: (view: BrowserView) => void;
  actions?: ReactNode;
}) {
  const t = uiText(lang);
  const pathname = usePathname();
  const params = useSearchParams();
  const [query, setQuery] = useState(state.query);
  // The address changed under the field (cleared, or back and forward):
  // the field follows, unless it already says the same.
  const [seen, setSeen] = useState(state.query);
  if (seen !== state.query) {
    setSeen(state.query);
    if (query.trim() !== state.query) setQuery(state.query);
  }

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

  // What is typed filters a moment after the last key, as the lists' search
  // does; the address carries it, so the gallery reads it again.
  useEffect(() => {
    const wanted = query.trim();
    if (wanted === state.query) return;
    const handle = window.setTimeout(
      () => navigate({ q: wanted || null }),
      280,
    );
    return () => window.clearTimeout(handle);
  });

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
      <FileBrowserToolbar
        lang={lang}
        query={query}
        onQuery={setQuery}
        label={
          folderName
            ? tri(
                lang,
                `Buscar na pasta ${folderName}`,
                `Search the folder ${folderName}`,
                `Buscar en la carpeta ${folderName}`,
              )
            : tri(
                lang,
                "Buscar na galeria",
                "Search the gallery",
                "Buscar en la galería",
              )
        }
        placeholder={
          folderName
            ? tri(
                lang,
                "Filtrar nesta pasta",
                "Filter this folder",
                "Filtrar esta carpeta",
              )
            : tri(
                lang,
                "Jogo ou descrição…",
                "Game or description…",
                "Juego o descripción…",
              )
        }
        view={view}
        onView={onView}
        actions={actions}
        filters={
          /* On a phone each select takes a row of its own: the game, where a
          game's name has the room, then the spoilers, then the order whole
          ("Mais recentes" was cut when two shared a row). From 621px they
          share a row, and from 1024px they follow the search on its row
          while they fit, as the other shelves' do (ShotsBodySkeleton waits
          in the same rows). */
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
                  label: tri(
                    lang,
                    "Sem spoiler",
                    "Spoiler-free",
                    "Sin spoiler",
                  ),
                  icon: <Eye size={14} aria-hidden />,
                },
                {
                  value: "spoilers",
                  label: tri(
                    lang,
                    "Com spoiler",
                    "With spoilers",
                    "Con spoiler",
                  ),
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
                  // Every filter goes; the tab and the folder the reader is in
                  // stay.
                  const kept = new URLSearchParams();
                  for (const key of ["kind", "folder"]) {
                    const value = params.get(key);
                    if (value) kept.set(key, value);
                  }
                  shallowNavigate(kept.size ? `${pathname}?${kept}` : pathname);
                }}
              >
                <RotateCcw size={14} aria-hidden />
                {t.clear}
              </button>
            )}
          </div>
        }
      />
    </section>
  );
}
