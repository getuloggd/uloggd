import { pageColumnClass } from "@/components/shared/page-sections";
import { TabBarSkeleton } from "@/components/ui/tabs";
import { ArcadeViewSkeleton } from "@/features/arcade/components/moderation/arcade-skeletons";
import type {
  ArcadeConsoleTab,
  ModerationView,
} from "@/features/moderation/queue-filters";
import { cn } from "@/shared/utils/utils";
import { consolePanelClass } from "./console-classes";

/**
 * The console's shapes before their data, drawn by the route's loading state
 * and by the console itself for a view switched to before its read arrives.
 * Each is the real markup's frame with bars where the words go, at the same
 * heights, so nothing moves when the data lands; the old one drew report
 * cards wider than a phone's panel.
 */

/**
 * The console's page, drawn by the console and by the route's loading state:
 * the page column every in-app page opens in (`pageColumnClass`, its gutters
 * and its top), without the room the long-form pages leave between their
 * sections. At least a window tall: the placeholder's reports and the queue
 * that arrives cannot be the same height, so the footer stays below the fold
 * under both and the hand-over moves nothing in view.
 */
export const consolePageClass = cn(
  pageColumnClass,
  "min-h-lvh min-w-0 flex-1 gap-0 md:gap-0",
);

/** The frame every view sits in; the queue fills the window on a desktop. */
export function consoleFrameClass(view: ModerationView) {
  return cn(
    "mx-auto flex w-full max-w-(--page-max) min-w-0 flex-col gap-4",
    // The header (64px), the page's top padding (20px) and 24px of air: the
    // queue's two panes end above the window's edge and scroll inside. Never
    // under 860px, so the panes keep about 600px under the title, the counts,
    // the tabs and the filters (about 255px): at 560px a laptop's window left
    // them 430px, and an open case scrolled in under 300. A shorter window
    // scrolls the page a little instead.
    view === "reports" && "lg:h-[calc(100dvh-6.75rem)] lg:min-h-[860px]",
  );
}

/**
 * The console's title row, drawn by the console and by its placeholder. The
 * row is the sections' height (42px, 48px from 621px) and centres the
 * title's line (32px, 36px) in it, so it starts 5px (6px) above the
 * column's top: the title's line then opens where a `PageHeader`'s does, as
 * on Settings and Arcade, where it sat 5 to 6px lower. One class for both,
 * so the title does not jump when the page arrives.
 */
export const consoleHeaderClass =
  "-mt-1.25 flex min-w-0 flex-none flex-wrap items-center gap-x-3 border-b border-line sm:-mt-1.5";

/**
 * The title row and the four sections, as `ConsoleHeader` draws them. The
 * title's bar is its line, as `PageHeaderSkeleton` draws a page's title.
 */
export function ConsoleHeaderSkeleton() {
  return (
    <div className={consoleHeaderClass}>
      <span className="flex min-h-10.5 items-center sm:min-h-12">
        <span className="skeleton-block h-8 w-36 sm:h-9 sm:w-40" />
      </span>
      <span className="skeleton-block h-5 w-20 rounded-full" />
      <span className="skeleton-block ml-auto size-9 rounded-8 lg:order-last" />
      <TabBarSkeleton
        count={4}
        className="order-last w-full border-b-0 lg:order-none lg:ml-4 lg:w-auto"
      />
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div className="grid min-w-0 flex-none grid-cols-3 overflow-hidden rounded-12 border border-edge bg-panel sm:grid-cols-4 lg:grid-cols-7">
      {Array.from({ length: 7 }, (_, index) => (
        <span
          key={index}
          className={cn(
            "grid content-start gap-0.5 border-l border-line px-3 py-2.5 first:border-l-0 sm:px-3.5",
            index === 3 && "max-sm:hidden",
            index > 3 && "max-lg:hidden",
          )}
        >
          <span className="flex h-4 items-center">
            <span className="skeleton-block h-3 w-16 max-w-full" />
          </span>
          <span className="flex h-5.5 items-center">
            <span className="skeleton-block h-4.5 w-9" />
          </span>
          {/* The line under the number, which most tiles leave empty. */}
          <span className="h-4" />
        </span>
      ))}
    </div>
  );
}

function ToolbarSkeleton() {
  return (
    <div className="border-b border-line">
      <TabBarSkeleton count={6} className="border-b-0 px-1 sm:px-1.5" />
      <div className="flex min-w-0 items-center gap-2 border-t border-line px-2.5 py-2 sm:px-3">
        <span className="skeleton-block h-9 min-w-0 flex-1 basis-44 rounded-8 pointer-coarse:h-10" />
        <span className="skeleton-block h-9 w-28 rounded-8 max-sm:hidden" />
        <span className="skeleton-block h-9 w-24 rounded-8 max-sm:hidden" />
        <span className="skeleton-block h-9 w-32 rounded-8 max-sm:hidden" />
        <span className="skeleton-block h-10 w-24 rounded-8 sm:hidden" />
      </div>
    </div>
  );
}

/** A row of the list at its height: two lines, the age and who has it. */
function RowSkeleton({ index }: { index: number }) {
  return (
    <span className="grid grid-cols-[auto_minmax(0,1fr)] border-b border-line">
      <span className="grid w-10 place-items-center pl-1">
        <span className="skeleton-block size-4.5 rounded-5" />
      </span>
      <span className="grid grid-cols-[16px_minmax(0,1fr)_auto] gap-x-2.5 gap-y-0.5 py-2.5 pr-3 pl-0.5">
        <span className="skeleton-block row-span-2 mt-0.5 size-4 rounded-4" />
        <span className="flex h-5 items-center">
          <span
            className="skeleton-block h-3.5"
            style={{ width: `${[72, 58, 80, 64, 50, 76, 60, 68][index % 8]}%` }}
          />
        </span>
        <span className="flex h-5 items-center">
          <span className="skeleton-block h-3 w-8" />
        </span>
        <span className="flex h-4 items-center">
          <span className="skeleton-block h-3 w-1/2" />
        </span>
        <span />
      </span>
    </span>
  );
}

export function QueueSkeleton() {
  return (
    <>
      <OverviewSkeleton />
      <div
        className={cn(
          consolePanelClass,
          "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col",
        )}
      >
        <ToolbarSkeleton />
        <div className="lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(340px,400px)_minmax(0,1fr)] xl:grid-cols-[420px_minmax(0,1fr)] 2xl:grid-cols-[460px_minmax(0,1fr)]">
          <span className="block min-w-0 overflow-hidden lg:border-r lg:border-line">
            <span className="grid min-h-10 grid-cols-[auto_minmax(0,1fr)] items-center border-b border-line">
              <span className="grid w-10 place-items-center pl-1">
                <span className="skeleton-block size-4.5 rounded-5" />
              </span>
              <span className="skeleton-block ml-6.5 h-3 w-16" />
            </span>
            {Array.from({ length: 8 }, (_, index) => (
              <RowSkeleton key={index} index={index} />
            ))}
          </span>
          <span className="hidden min-h-0 place-items-center lg:grid">
            <span className="grid justify-items-center gap-3">
              <span className="skeleton-block size-5 rounded-6" />
              <span className="skeleton-block h-3.5 w-64 max-w-full" />
              <span className="skeleton-block h-3 w-48" />
            </span>
          </span>
        </div>
      </div>
    </>
  );
}

export function AccountsSkeleton() {
  return (
    <div className={consolePanelClass}>
      <div className="flex min-w-0 items-center gap-2 border-b border-line px-2.5 py-2 sm:px-3">
        <span className="skeleton-block h-10 min-w-0 flex-1 rounded-8" />
        <span className="skeleton-block h-10 w-24 rounded-8" />
      </div>
      <div className="p-3 sm:p-4">
        <span className="skeleton-block block h-24 w-full rounded-10" />
      </div>
    </div>
  );
}

export function AuditSkeleton() {
  return (
    <div className={consolePanelClass}>
      <div className="grid min-w-0 gap-2 border-b border-line px-2.5 py-2 sm:flex sm:px-3">
        <span className="skeleton-block h-9 rounded-8 pointer-coarse:h-10 sm:w-40" />
        <span className="skeleton-block h-9 rounded-8 pointer-coarse:h-10 sm:w-36" />
        <span className="skeleton-block h-9 rounded-8 pointer-coarse:h-10 sm:w-64" />
      </div>
      <span className="block border-b border-line px-3.5 py-2">
        <span className="skeleton-block block h-3 w-24" />
      </span>
      {Array.from({ length: 8 }, (_, index) => (
        <span
          key={index}
          className="grid grid-cols-[18px_minmax(0,1fr)] gap-2.5 border-b border-line px-3.5 py-3 last:border-b-0"
        >
          <span className="skeleton-block size-4 rounded-4" />
          <span className="grid gap-1.5">
            <span className="skeleton-block h-3.5 w-56 max-w-full" />
            <span className="skeleton-block h-3 w-40 max-w-full" />
          </span>
        </span>
      ))}
    </div>
  );
}

/**
 * The view's own section, as the console draws it, with its placeholder;
 * the Arcade view drawn for its tab in the address.
 */
export function ViewSkeleton({
  view,
  arcade,
}: {
  view: ModerationView;
  arcade?: ArcadeConsoleTab;
}) {
  return view === "reports" ? (
    <QueueSkeleton />
  ) : view === "accounts" ? (
    <AccountsSkeleton />
  ) : view === "arcade" ? (
    <ArcadeViewSkeleton tab={arcade} />
  ) : (
    <AuditSkeleton />
  );
}
