import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { PageHeader } from "@/components/shared/page-sections";
import { TabBarSkeleton } from "@/components/ui/tabs";

/**
 * The frame of `/drafts`, drawn by the page and by its `loading.tsx`: the
 * page column's gutters and its 20px top (`pageColumnClass`'s), so the
 * title opens where Settings', Arcade's and Conexões' do. It wore
 * `.social-page`, whose 32px top (22px on a phone), an unlayered rule that
 * beats any utility, put the title 8 to 12px under theirs, so that class is
 * not on it. In block flow, as it was, so the header's margin and the tabs'
 * still meet as one.
 */
export const draftsPageClass =
  "drafts-page w-full min-w-0 px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8 lg:pb-18";

/**
 * The top of `/drafts`, the site's `PageHeader`. Its own component because
 * the route's `loading.tsx` draws it too: it holds nothing that has to be
 * fetched, so the page arrives with its heading already in place instead of
 * swapping one in.
 */
export function DraftsHeader({ lang }: { lang: UiLang }) {
  return (
    <PageHeader
      title={tri(lang, "Seus rascunhos", "Your drafts", "Tus borradores")}
      lead={tri(
        lang,
        "O que você começou e ainda não publicou. Só você vê esta página.",
        "What you started and have not published yet. Only you can see this page.",
        "Lo que empezaste y todavía no publicaste. Solo tú ves esta página.",
      )}
      className="mb-7 sm:mb-9"
    />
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

/**
 * The kind tabs, waiting. One more than there are kinds, for "All". The
 * shared row, with the page's own margins (it had no top margin, so the list
 * moved 14px when the page arrived, and another border colour).
 */
export function DraftsTabsSkeleton({ count }: { count: number }) {
  return <TabBarSkeleton count={count} className="mt-3.5 mb-5" />;
}
