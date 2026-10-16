"use client";

import { useSearchParams } from "next/navigation";
import { parseQueueState } from "@/features/moderation/queue-filters";
import {
  ConsoleHeaderSkeleton,
  ViewSkeleton,
  consoleFrameClass,
} from "@/features/moderation/components/console-skeletons";
import { cn } from "@/shared/utils/utils";

/**
 * The console's shape before its data, for the section in the address.
 *
 * It has to match the real markup or the page settles by jumping: the same
 * frame, the title row with the three sections, and then the view that was
 * asked for: the numbers, the filters and the list of cases beside the case
 * pane, or the accounts search, or the audit log. The old one drew report
 * cards whose header was wider than a phone's panel.
 *
 * At least a window tall, as the console is: then the footer is below the
 * fold under the placeholder and under the page, whether the queue has five
 * cases or none, and the hand-over moves nothing in view.
 */
export default function Loading() {
  const { view, arcade } = parseQueueState(useSearchParams());
  return (
    <main
      className="min-h-lvh w-full min-w-0 flex-1 px-3.5 pt-7 pb-12 sm:px-8 sm:pt-10 sm:pb-18"
      aria-busy="true"
      data-moderation
    >
      <div className={consoleFrameClass(view)} aria-hidden>
        <ConsoleHeaderSkeleton />
        <section
          className={cn(
            "grid min-w-0 content-start gap-3",
            view === "reports" && "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col",
          )}
        >
          <ViewSkeleton view={view} arcade={arcade} />
        </section>
      </div>
    </main>
  );
}
