"use client";

import { useSearchParams } from "next/navigation";
import { TabBarSkeleton } from "@/components/ui/tabs";
import { parseQueueState } from "@/features/moderation/queue-filters";
import { consoleSectionClass } from "@/features/moderation/components/console-classes";

/**
 * The console's shape before its data, for the section in the address.
 *
 * It has to match the real markup or the page settles by jumping: the same
 * frame and heading as settings, the three-way switcher, and then the view
 * that was asked for. The old one had no switcher, drew the status filters as
 * pills where the page has flat tabs, and always drew two side panels the
 * console no longer shows beside the queue.
 *
 * At least a window tall, as the console is: then the footer is below the
 * fold under the placeholder and under the page, whether the queue has five
 * reports or none, and the hand-over moves nothing in view.
 */
export default function Loading() {
  const view = parseQueueState(useSearchParams()).view;
  return (
    <main
      className="min-h-lvh w-full min-w-0 flex-1 px-3.5 pt-7 pb-12 sm:px-8 sm:pt-10 sm:pb-18"
      aria-busy="true"
      data-moderation
    >
      <div className="mx-auto w-full max-w-(--form-max) min-w-0" aria-hidden>
        <div className="flex items-center gap-3 border-b border-line pb-5 sm:pb-6">
          {/* The heading's own line box (28 and 30px type at the page's
              line height), with the bar inside it. */}
          <span className="flex h-10.5 items-center sm:h-11.5">
            <span className="skeleton-block h-8 w-44 sm:h-9" />
          </span>
          <span className="skeleton-block h-5 w-22 rounded-full" />
        </div>
        <TabBarSkeleton count={3} className="mt-5 mb-4.5 sm:mt-7" />
        <section className={consoleSectionClass}>
          {view === "reports" ? (
            <>
              <TabBarSkeleton count={6} wrap className="mb-3.5" />
              <div className="mb-3.5 grid gap-2 sm:flex">
                <span className="skeleton-block h-10 rounded-8 sm:w-36" />
                <span className="skeleton-block h-10 rounded-8 sm:w-28" />
                <span className="skeleton-block h-10 rounded-8 sm:w-34" />
              </div>
              <span className="skeleton-block mb-3 block h-3 w-72 max-w-full" />
              <div className="grid gap-3">
                {Array.from({ length: 5 }, (_, index) => (
                  <ReportCardSkeleton key={index} />
                ))}
              </div>
            </>
          ) : view === "accounts" ? (
            <>
              <span className="skeleton-block block h-12 w-full rounded-10" />
              <span className="skeleton-block mt-3.5 block h-24 w-full rounded-10" />
            </>
          ) : (
            <>
              <div className="mb-3.5 grid gap-2 sm:flex">
                <span className="skeleton-block h-10 rounded-8 sm:w-40" />
                <span className="skeleton-block h-10 rounded-8 sm:w-36" />
                <span className="skeleton-block h-10 rounded-8 sm:w-64" />
              </div>
              <span className="skeleton-block mb-2 block h-3 w-24" />
              <div className="grid gap-0.5">
                {Array.from({ length: 8 }, (_, index) => (
                  <span
                    key={index}
                    className="grid grid-cols-[18px_minmax(0,1fr)] gap-2.5 px-2 py-2.5"
                  >
                    <span className="skeleton-block size-4 rounded-4" />
                    <span className="grid gap-1.5">
                      <span className="skeleton-block h-3.5 w-56 max-w-full" />
                      <span className="skeleton-block h-3 w-32" />
                    </span>
                  </span>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}

/** One report at its usual height: header, parties, record, preview, actions. */
function ReportCardSkeleton() {
  return (
    <span className="grid gap-3 rounded-11 border border-l-3 border-edge bg-raised p-3.5 sm:p-4">
      <span className="flex items-center gap-2.5">
        <span className="skeleton-block h-4 w-28" />
        <span className="skeleton-block h-3 w-16" />
        <span className="skeleton-block h-5 w-16 rounded-full" />
        <span className="skeleton-block ml-auto h-3 w-14" />
      </span>
      <span className="flex gap-4">
        <span className="skeleton-block h-3 w-36" />
        <span className="skeleton-block h-3 w-32" />
      </span>
      <span className="skeleton-block block h-14 w-full rounded-8" />
      <span className="grid grid-cols-2 gap-2 border-t border-line pt-3 sm:flex sm:justify-end">
        <span className="skeleton-block h-10 rounded-8 sm:w-32" />
        <span className="skeleton-block h-10 rounded-8 sm:w-26" />
        <span className="skeleton-block col-span-2 h-10 rounded-8 sm:w-26" />
      </span>
    </span>
  );
}
