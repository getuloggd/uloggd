import { PaginationLink } from "./pagination-link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** The pager's button look (`pagination.tsx`), on a link. */
const pageLinkClass = cn(
  "inline-flex min-h-10 items-center gap-1.75 rounded-8 border border-edge bg-raised px-3.25",
  "text-11 font-semibold text-dim no-underline",
  "transition-[background-color,color] duration-(--motion-quick)",
  "hover:bg-hover hover:text-fg",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
);

/**
 * Previous and next links for a server-rendered list.
 *
 * The `Pagination` control takes an `onGo` callback, so it only works inside a
 * client component. Server pages that page through a `?page=` query string get
 * real links with a small client wrapper for scrolling. The space above them
 * is the caller's (`className`).
 */
export function PageLinks({
  page,
  pageCount,
  hrefFor,
  lang,
  label,
  className = "",
  shallow = false,
}: {
  page: number;
  pageCount: number;
  hrefFor: (page: number) => string;
  lang: UiLang;
  label: string;
  className?: string;
  /**
   * For a section that reads the page from the URL and fetches it itself, so
   * turning the page moves the address without rendering the page again.
   */
  shallow?: boolean;
}) {
  if (pageCount <= 1) return null;
  const Anchor = PaginationLink;
  return (
    <nav
      data-pagination
      className={cn(
        "grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-t border-line pt-3.5",
        className,
      )}
      aria-label={label}
    >
      {page > 1 ? (
        <Anchor
          href={hrefFor(page - 1)}
          rel="prev"
          shallow={shallow}
          data-ui
          className={cn(pageLinkClass, "justify-self-start")}
        >
          <ArrowLeft size={14} aria-hidden />
          {tri(lang, "Anteriores", "Previous", "Anteriores")}
        </Anchor>
      ) : (
        <span />
      )}
      <small className="text-10 whitespace-nowrap text-muted tabular-nums">
        {tri(
          lang,
          `Página ${page} de ${pageCount}`,
          `Page ${page} of ${pageCount}`,
          `Página ${page} de ${pageCount}`,
        )}
      </small>
      {page < pageCount ? (
        <Anchor
          href={hrefFor(page + 1)}
          rel="next"
          shallow={shallow}
          data-ui
          className={cn(pageLinkClass, "justify-self-end")}
        >
          {tri(lang, "Seguintes", "Next", "Siguientes")}
          <ArrowRight size={14} aria-hidden />
        </Anchor>
      ) : (
        <span />
      )}
    </nav>
  );
}
