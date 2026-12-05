"use client";

import { ChevronsLeft, ChevronsRight } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { useRef } from "react";
import { scrollPaginationResults } from "@/shared/navigation/pagination-scroll";
import { cn } from "@/shared/utils/utils";

type Item =
  { kind: "page"; page: number; wide: boolean } | { kind: "gap"; key: string };

/**
 * First, last, and the current page's neighbours; everything else collapses
 * into a gap so a hundred pages still fit on one line. On a phone only the
 * page and its two neighbours stay (`wide: false`), between the first and
 * last buttons, so the row fits 320px without scrolling sideways.
 */
export function paginationItems(current: number, total: number): Item[] {
  const pages = new Set([1, total]);
  for (let page = current - 2; page <= current + 2; page += 1) {
    if (page > 0 && page <= total) pages.add(page);
  }
  const ordered = [...pages].sort((a, b) => a - b);
  return ordered.flatMap<Item>((page, index) => {
    const previous = ordered[index - 1];
    const item: Item = {
      kind: "page",
      page,
      wide: Math.abs(page - current) > 1,
    };
    return previous && page - previous > 1
      ? [{ kind: "gap", key: `gap-${previous}-${page}` }, item]
      : [item];
  });
}

/** One look for every pager button: the numbers, the ends and the jump. */
const pagerButtonClass = cn(
  "inline-flex min-h-10 min-w-10 flex-none cursor-pointer items-center justify-center gap-1 rounded-8 border border-edge bg-raised px-2.5",
  "text-12 font-semibold text-dim tabular-nums",
  "transition-[background-color,border-color,color] duration-(--motion-quick)",
  "hover:not-disabled:bg-hover hover:not-disabled:text-fg",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
  "disabled:cursor-default disabled:opacity-35",
  "aria-[current=page]:border-brand/45 aria-[current=page]:bg-brand-wash aria-[current=page]:text-fg aria-[current=page]:disabled:opacity-100 [[data-theme=light]_&]:aria-[current=page]:text-brand-tonal",
);

/**
 * The numbered pager, one for every list people sort, filter, jump around in
 * or share by address (the rule is in `frontend-styling.md`, "Lists:
 * scrolling or pages"): page counter, first and last, numbered pages, and a
 * jump box.
 *
 * Phone first: the counter on its own line, then first, the page with its
 * neighbours, and last as arrows, in one row that fits 320px; from 621px the
 * counter, the pages with two neighbours each side and the words "Primeira"
 * and "Última", and the jump box share one line. The caller keeps the page in
 * the address with the filters beside it (`onGo`); the pager scrolls back to
 * the top of the results (`data-pagination-scope` and `data-pagination-start`).
 */
export function Pagination({
  page,
  totalPages,
  pending = false,
  lang,
  onGo,
  className,
  jump = true,
}: {
  page: number;
  totalPages: number;
  pending?: boolean;
  lang: UiLang;
  onGo: (page: number) => void;
  className?: string;
  /**
   * The box that takes a page number. Worth its space on the catalogue, where
   * the numbered list hides most of the pages; not on a rail showing three of
   * them, where it is a second pager under the first.
   */
  jump?: boolean;
}) {
  const navigation = useRef<HTMLElement>(null);
  if (totalPages <= 1) return null;
  const items = paginationItems(page, totalPages);
  function go(next: number) {
    if (pending || next === page) return;
    onGo(next);
    scrollPaginationResults(navigation.current);
  }
  const jumpId = `pagination-jump-${className?.split(" ")[0] ?? "default"}`;
  return (
    <nav
      ref={navigation}
      data-pagination
      data-pending={pending || undefined}
      className={cn(
        "mt-8 flex flex-col items-stretch gap-3 border-t border-line pt-4.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between",
        className,
      )}
      aria-label={tri(lang, "Paginação", "Pagination", "Paginación")}
    >
      <div className="flex justify-center gap-1 text-center sm:grid sm:min-w-18 sm:justify-start sm:gap-0.5 sm:text-left">
        <strong className="text-11 font-semibold text-fg tabular-nums">
          {tri(lang, `Página ${page}`, `Page ${page}`, `Página ${page}`)}
        </strong>
        <span className="text-11 text-muted sm:text-10">
          {tri(
            lang,
            `de ${totalPages}`,
            `of ${totalPages}`,
            `de ${totalPages}`,
          )}
        </span>
      </div>
      <div className="flex min-w-0 items-center justify-center gap-1 sm:flex-[1_1_420px]">
        <button
          type="button"
          data-ui
          disabled={page === 1 || pending}
          onClick={() => go(1)}
          className={pagerButtonClass}
        >
          <ChevronsLeft size={16} aria-hidden className="sm:hidden" />
          <span className="max-sm:sr-only">
            {tri(lang, "Primeira", "First", "Primera")}
          </span>
        </button>
        {items.map((item) =>
          item.kind === "page" ? (
            <button
              type="button"
              data-ui
              key={item.page}
              aria-current={item.page === page ? "page" : undefined}
              disabled={pending}
              onClick={() => go(item.page)}
              className={cn(pagerButtonClass, item.wide && "max-sm:hidden")}
            >
              {item.page}
            </button>
          ) : (
            <span
              key={item.key}
              aria-hidden
              className="w-6 text-center text-11 text-muted max-sm:hidden"
            >
              …
            </span>
          ),
        )}
        <button
          type="button"
          data-ui
          disabled={page === totalPages || pending}
          onClick={() => go(totalPages)}
          className={pagerButtonClass}
        >
          <span className="max-sm:sr-only">
            {tri(lang, "Última", "Last", "Última")}
          </span>
          <ChevronsRight size={16} aria-hidden className="sm:hidden" />
        </button>
      </div>
      {jump && (
        <form
          className="flex items-center justify-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            const value = new FormData(event.currentTarget).get("page");
            go(
              Math.max(1, Math.min(totalPages, Math.trunc(Number(value)) || 1)),
            );
          }}
        >
          <label htmlFor={jumpId} className="text-11 text-muted sm:text-10">
            {tri(lang, "Ir para", "Go to", "Ir a")}
          </label>
          <input
            id={jumpId}
            type="number"
            name="page"
            min="1"
            max={totalPages}
            defaultValue={page}
            // Remounts on a page change so the box shows where you actually are
            // instead of whatever was last typed into it.
            key={page}
            data-ui
            className="min-h-10 w-15 rounded-8 border border-field bg-(--field-fill) px-2 text-center text-11 font-[560] text-fg tabular-nums outline-0 focus:border-brand-bright focus:outline-solid focus:outline-1 focus:-outline-offset-2 focus:outline-brand-bright"
          />
          <button
            type="submit"
            data-ui
            disabled={pending}
            className={cn(pagerButtonClass, "min-w-10.5")}
          >
            {tri(lang, "Ir", "Go", "Ir")}
          </button>
        </form>
      )}
    </nav>
  );
}
