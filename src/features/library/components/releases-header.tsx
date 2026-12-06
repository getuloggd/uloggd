import { PageHeader } from "@/components/shared/page-sections";
import { CoverCardSkeleton } from "@/components/shared/cover-card-skeleton";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

export const releasesPageClass =
  "w-full min-w-0 px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8 lg:pb-18";

/** The calendar's rows of covers: two on a phone, up to six on a desktop. */
export const releasesGridClass =
  "m-0 grid list-none grid-cols-2 gap-x-3 gap-y-5 p-0 sm:grid-cols-4 lg:grid-cols-6";

/**
 * The top of `/releases`. Its own file because the route's loading state
 * draws it too: it holds nothing that has to be fetched.
 */
export function ReleasesHeader({ lang }: { lang: UiLang }) {
  return (
    <PageHeader
      title={tri(lang, "Lançamentos", "Releases", "Lanzamientos")}
      lead={tri(
        lang,
        "Os jogos da sua lista de desejos que ainda vão sair. No dia do lançamento, você recebe um aviso.",
        "The games on your wishlist that are still to come. On release day, you get a notice.",
        "Los juegos de tu lista de deseos que todavía van a salir. El día del lanzamiento, recibes un aviso.",
      )}
      className="mb-7 sm:mb-9"
    />
  );
}

/** A month of covers, waiting. */
export function ReleasesSkeleton() {
  return (
    <div aria-hidden>
      <span className="skeleton-block mb-4 block h-5 w-40 rounded-4" />
      <div className={releasesGridClass}>
        {Array.from({ length: 6 }, (_, index) => (
          <CoverCardSkeleton key={index} />
        ))}
      </div>
    </div>
  );
}
