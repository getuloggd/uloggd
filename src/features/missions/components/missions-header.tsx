import { PageHeader } from "@/components/shared/page-sections";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

export const missionsPageClass =
  "w-full min-w-0 px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8 lg:pb-18";

/** Today's missions beside the streak and the calendar from 1024px. */
export const missionsGridClass =
  "grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] xl:grid-cols-[minmax(0,1fr)_23rem]";

export const missionsCardClass =
  "min-w-0 rounded-12 border border-line bg-panel p-4 sm:p-5";

/**
 * The top of `/missions`. Its own file because the route's loading state
 * draws it too: it holds nothing that has to be fetched.
 */
export function MissionsHeader({ lang }: { lang: UiLang }) {
  return (
    <PageHeader
      title={tri(lang, "Missões", "Missions", "Misiones")}
      lead={tri(
        lang,
        "Três missões por dia, as mesmas para todo mundo. Cumpra pelo menos uma para manter sua sequência.",
        "Three missions a day, the same for everybody. Do at least one to keep your streak going.",
        "Tres misiones por día, las mismas para todos. Cumple al menos una para mantener tu racha.",
      )}
      className="mb-7 sm:mb-9"
    />
  );
}

/** The missions and the streak, waiting. */
export function MissionsSkeleton() {
  return (
    <div className={missionsGridClass} aria-hidden>
      <div className="grid gap-3">
        <span className="skeleton-block mb-1 block h-6 w-44 rounded-4" />
        {Array.from({ length: 3 }, (_, index) => (
          <span key={index} className="skeleton-block block h-22 rounded-12" />
        ))}
      </div>
      <div className="grid gap-4">
        <span className="skeleton-block block h-44 rounded-12" />
        <span className="skeleton-block block h-80 rounded-12" />
        <span className="skeleton-block block h-64 rounded-12" />
      </div>
    </div>
  );
}
