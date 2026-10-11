"use client";

import { usePathname } from "next/navigation";

/**
 * The developer portal, waiting, in `PortalShell`'s frame: its header, the
 * sidebar column (a row of links on a phone) and a page heading over a grid
 * of app cards. Above the portal's layout on purpose: that layout checks the
 * session before it draws anything, and with no boundary outside it, opening
 * the portal from the site left the previous page frozen until it answered.
 *
 * The documentation shares this segment and is static: it gets nothing here
 * rather than the portal's shape.
 */
export default function Loading() {
  const pathname = usePathname() ?? "";
  if (/\/developers\/docs(\/|$)/.test(pathname)) return null;
  return (
    <div
      className="flex min-h-dvh flex-col bg-page [html:has(&)]:[scrollbar-gutter:auto]"
      aria-busy="true"
    >
      <div
        className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-line bg-(--header-glass-base) px-4 backdrop-blur-[16px] sm:px-6 lg:px-8"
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
        <div className="border-b border-line px-3 py-4 sm:px-6 md:sticky md:top-16 md:h-[calc(100dvh-4rem)] md:w-72 md:flex-none md:border-r md:border-b-0 md:px-4 md:py-6">
          <div className="flex gap-1 md:flex-col">
            <span className="skeleton-block h-10 w-28 rounded-10 md:w-full" />
            <span className="skeleton-block h-10 w-32 rounded-10 md:w-full" />
          </div>
        </div>
        <div className="min-w-0 flex-1 px-3 py-5 sm:px-6 lg:px-12 lg:py-10">
          <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-12">
            <span className="skeleton-block h-[clamp(1.75rem,3.4vw,2.25rem)] w-[min(420px,80%)] rounded-8" />
            <div className="flex flex-col gap-4">
              <span className="skeleton-block h-5.5 w-44 rounded-6" />
              <div className="grid gap-3 lg:grid-cols-2">
                {Array.from({ length: 4 }, (_, index) => (
                  <span
                    className="flex items-center gap-4 rounded-16 border border-line bg-panel p-4"
                    key={index}
                  >
                    <span className="skeleton-block size-16 flex-none rounded-[22%]" />
                    <span className="flex flex-1 flex-col gap-2">
                      <span className="skeleton-block h-4 w-32 rounded-4" />
                      <span className="skeleton-block h-3 w-48 max-w-full rounded-4" />
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
