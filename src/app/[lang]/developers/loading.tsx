"use client";

import { usePathname } from "next/navigation";
import {
  ArcadePageSkeleton,
  arcadePageFromPath,
} from "@/features/arcade/components/portal/arcade-skeletons";
import { AppsGridSkeleton } from "@/features/developers/components/portal/apps-grid";
import {
  AppPageSkeleton,
  type AppPageShape,
} from "@/features/developers/components/portal/app-screen";
import {
  PortalGuides,
  PortalHomeSkeleton,
} from "@/features/developers/components/portal/portal-home";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The developer portal, waiting, in `PortalShell`'s frame: the header and
 * the sidebar on the frame's ground, and the page being opened in its own
 * shape on the page's surface (the home, the apps grid, an app's page or an
 * Arcade page). Above the portal's layout on purpose: that layout checks the
 * session before it draws anything, and with no boundary outside it, opening
 * the portal from the site left the previous page frozen until it answered.
 *
 * The documentation shares this segment and is static: it gets nothing here
 * rather than the portal's shape.
 */
export default function Loading() {
  const pathname = usePathname() ?? "";
  if (/\/developers\/docs(\/|$)/.test(pathname)) return null;
  const app = /\/developers\/applications\/[^/]+/.test(pathname);
  const arcade = /\/developers\/applications\/[^/]+\/arcade(\/|$)/.test(
    pathname,
  );
  return (
    <div
      className="flex min-h-dvh flex-col bg-panel [html:has(&)]:[scrollbar-gutter:auto]"
      aria-busy="true"
    >
      <div
        className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-line bg-canvas px-4 sm:px-6 lg:px-8"
        aria-hidden
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="skeleton-block size-7.5 flex-none rounded-[22%]" />
          <span className="skeleton-block h-4 w-16 rounded-6" />
          <span className="skeleton-block h-3 w-28 rounded-4 max-sm:hidden" />
        </span>
        <span className="flex items-center gap-2">
          <span className="skeleton-block h-10 w-28 rounded-8" />
          <span className="mx-1 h-6 w-px bg-line" />
          <span className="skeleton-block size-10 rounded-full" />
        </span>
      </div>
      <div className="flex flex-1 flex-col md:flex-row" aria-hidden>
        <div className="flex-none border-b border-line bg-canvas md:w-72 md:border-r md:border-b-0">
          <div className="px-3 py-4 sm:px-6 md:px-4 md:py-6">
            {app ? (
              <AppSidebarSkeleton arcade={arcade} />
            ) : (
              <div className="flex gap-1 md:flex-col">
                <span className="skeleton-block h-10 w-28 rounded-10 md:w-full" />
                <span className="skeleton-block h-10 w-32 rounded-10 md:w-full" />
              </div>
            )}
          </div>
        </div>
        <div className="min-w-0 flex-1 px-3 py-6 sm:px-6 lg:px-12 lg:py-10">
          <div className="mx-auto w-full max-w-[1120px]">
            <PageSkeleton pathname={pathname} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** The text widths of a section's links, so the rows do not read as a table. */
const LINK_WIDTHS = ["w-32", "w-24", "w-20", "w-36", "w-28"];

/**
 * The sidebar inside an app, as `PortalSidebar` draws it: the way to the
 * apps, the switcher, then its three sections, each a 44px header over its
 * 40px links and ruled off below. On a phone, where the sidebar is above
 * the page, only the current page's section is open (the Arcade section's
 * five links under `/arcade`, the app's three elsewhere), as the sidebar
 * opens it, so the page lands where it stays. From `md` the column is beside
 * the page, and every section is open, the sidebar's own default.
 */
function AppSidebarSkeleton({ arcade }: { arcade: boolean }) {
  const sections = [
    { id: "app", links: 3, current: !arcade, icons: false },
    { id: "arcade", links: 5, current: arcade, icons: false },
    { id: "resources", links: 5, current: false, icons: true },
  ];
  return (
    <div className="flex flex-col gap-3">
      <span className="skeleton-block h-10 w-full rounded-10" />
      <span className="skeleton-block h-12 w-full rounded-12" />
      <span className="flex flex-col gap-2">
        {sections.map((section) => (
          <span
            key={section.id}
            className="flex flex-col border-b border-line pb-2 last:border-b-0"
            data-skeleton-section={section.id}
            data-open={section.current || undefined}
          >
            <span className="skeleton-block h-11 w-full rounded-10" />
            <span
              className={cn(
                "flex-col gap-0.5",
                section.current ? "flex" : "hidden md:flex",
              )}
            >
              {LINK_WIDTHS.slice(0, section.links).map((width) => (
                <span
                  key={width}
                  className={cn(
                    "flex h-10 items-center gap-3",
                    section.icons ? "px-3" : "pl-10",
                  )}
                >
                  {section.icons && (
                    <span className="skeleton-block size-4.5 flex-none rounded-4" />
                  )}
                  <span
                    className={cn("skeleton-block h-3.5 rounded-4", width)}
                  />
                </span>
              ))}
            </span>
          </span>
        ))}
      </span>
    </div>
  );
}

/** A page heading: the title's line box, then the lead's. */
function Heading({ lead = true }: { lead?: boolean }) {
  return (
    <span className="flex max-w-[720px] flex-col gap-2">
      <span className="flex h-[1.1em] items-center text-[clamp(1.5rem,3vw,2rem)]">
        <span className="skeleton-block h-[0.9em] w-[min(320px,70%)] rounded-8" />
      </span>
      {lead && (
        <span className="flex h-[1.625em] items-center text-15">
          <span className="skeleton-block h-4 w-[min(520px,90%)] rounded-6" />
        </span>
      )}
    </span>
  );
}

function PageSkeleton({ pathname }: { pathname: string }) {
  const app = /\/developers\/applications\/[^/]+(\/.*)?$/.exec(pathname);
  if (app) {
    const rest = app[1] ?? "";
    if (rest.startsWith("/arcade"))
      return <ArcadePageSkeleton page={arcadePageFromPath(pathname)} />;
    const shape: AppPageShape = rest.startsWith("/keys")
      ? "keys"
      : rest.startsWith("/permissions")
        ? "permissions"
        : "general";
    return (
      <div className="flex flex-col gap-6">
        <Heading />
        <AppPageSkeleton shape={shape} />
      </div>
    );
  }
  if (/\/developers\/applications\/?$/.test(pathname))
    return (
      <div className="flex flex-col gap-8">
        <span className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <Heading />
          <span className="skeleton-block h-10 w-full flex-none rounded-10 sm:w-44" />
        </span>
        <AppsGridSkeleton />
      </div>
    );
  // The home: the welcome's line, then the page's own placeholder, and the
  // guides the page draws at once, where it draws them. Inert, as the rest
  // of the wait state is hidden: they work once the page arrives.
  const segment = pathname.split("/")[1];
  const lang: UiLang = segment === "en" || segment === "es" ? segment : "pt-BR";
  return (
    <div className="flex flex-col gap-10">
      <Heading lead={false} />
      <PortalHomeSkeleton />
      <div inert>
        <PortalGuides lang={lang} />
      </div>
    </div>
  );
}
