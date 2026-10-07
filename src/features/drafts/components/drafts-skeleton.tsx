import { FilePen } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The top of `/drafts`. Its own component because the route's `loading.tsx`
 * draws it too: it holds nothing that has to be fetched, so the page arrives
 * with its heading already in place instead of swapping one in.
 */
export function DraftsHeader({ lang }: { lang: UiLang }) {
  return (
    <header className="social-page-header">
      <span>
        <FilePen size={14} />
        {tri(lang, "Rascunhos", "Drafts", "Borradores")}
      </span>
      <h1>{tri(lang, "Seus rascunhos", "Your drafts", "Tus borradores")}</h1>
      <p>
        {tri(
          lang,
          "O que você começou e ainda não publicou. Só você vê esta página.",
          "What you started and have not published yet. Only you can see this page.",
          "Lo que empezaste y todavía no publicaste. Solo tú ves esta página.",
        )}
      </p>
    </header>
  );
}

/** Rows of drafts, waiting: a thumbnail, a kind, a title and a date each. */
export function DraftsListSkeleton({ count = 5 }: { count?: number }) {
  return (
    <ul className="drafts-list drafts-loading" aria-busy="true" aria-hidden>
      {Array.from({ length: count }, (_, index) => (
        <li key={index}>
          <span className="drafts-row">
            <span className="drafts-thumb skeleton-block" />
            <span className="drafts-copy">
              <span className="skeleton-block" />
              <span className="skeleton-block" />
              <span className="skeleton-block" />
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The kind tabs, waiting. One more than there are kinds, for "All". */
export function DraftsTabsSkeleton({ count }: { count: number }) {
  return (
    <div
      className="mb-5 flex h-10.75 items-center gap-7 overflow-x-auto border-b border-edge"
      aria-hidden
    >
      {Array.from({ length: count }, (_, index) => (
        <span className="skeleton-block h-3.5 w-21 flex-none" key={index} />
      ))}
    </div>
  );
}
