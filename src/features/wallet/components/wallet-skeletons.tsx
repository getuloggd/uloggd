import { TabBarSkeleton } from "@/components/ui/tabs";
import {
  historyChipsClass,
  historyMonthClass,
  historyMonthTitleClass,
  historyPanelClass,
  historyRowClass,
  historySubClass,
  historyTileClass,
  historyTimeClass,
  historyTitleClass,
  mineralCardAmountClass,
  mineralCardArtClass,
  mineralCardClass,
  mineralCardNameClass,
  mineralGridClass,
  oddsListClass,
  oddsRowClass,
  walletCollectionSlotClass,
  walletHistorySlotClass,
  walletLayoutClass,
  walletRailCardClass,
  walletRailSlotClass,
  walletRailTitleClass,
  walletSectionHeadClass,
  walletSectionLeadClass,
} from "@/features/wallet/wallet-classes";
import { cn } from "@/shared/utils/utils";

/**
 * The wallet's body, waiting, drawn in the page's own classes
 * (`wallet-classes.ts`) line for line: each line of type is a box at the
 * type's own height holding a bar, so the placeholder is as tall as what
 * arrives. The route's `loading.tsx` draws the whole body; the page draws
 * `HistoryBodySkeleton` again while the owner's history is being read.
 */
export function WalletBodySkeleton({ owner }: { owner: boolean }) {
  return (
    <div
      className={walletLayoutClass}
      aria-hidden="true"
      data-shelf-skeleton="wallet"
    >
      <div className={walletCollectionSlotClass}>
        <SectionHeadSkeleton title="w-24" lead="w-64" />
        <div className={mineralGridClass}>
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className={mineralCardClass()}>
              <span
                className={cn(
                  mineralCardArtClass,
                  "skeleton-block rounded-full",
                )}
              />
              <span
                className={cn(
                  mineralCardAmountClass,
                  "flex h-[1em] items-center",
                )}
              >
                <span className="skeleton-block h-4 w-5 rounded-4 sm:h-5" />
              </span>
              <span
                className={cn(
                  mineralCardNameClass,
                  "flex h-[1.5em] items-center",
                )}
              >
                <span className="skeleton-block h-3 w-14 rounded-4" />
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className={walletRailSlotClass}>
        <NextDrawSkeleton />
      </div>
      {owner && (
        <div className={walletHistorySlotClass}>
          <SectionHeadSkeleton title="w-28" lead="w-80" />
          <HistoryBodySkeleton />
        </div>
      )}
    </div>
  );
}

/** A section's title (17px, then 18px, on 1.5 lines) and its 12px lead. */
function SectionHeadSkeleton({ title, lead }: { title: string; lead: string }) {
  return (
    <div className={walletSectionHeadClass}>
      <span className="flex h-[1.5em] items-center text-17 sm:text-18">
        <span className={cn("skeleton-block h-4 rounded-6", title)} />
      </span>
      <span
        className={cn(walletSectionLeadClass, "flex h-[1.5em] items-center")}
      >
        <span className={cn("skeleton-block h-3 max-w-full rounded-4", lead)} />
      </span>
    </div>
  );
}

/**
 * The rail's card: the next mineral's head, its bar and the sentence on
 * what counts (three lines in the rail and on a phone, two in the wide
 * single column between), then the six chances.
 */
function NextDrawSkeleton() {
  return (
    <div className={walletRailCardClass}>
      <div className="flex min-w-0 items-center gap-3">
        <span className="skeleton-block size-10 flex-none rounded-10" />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span
            className={cn(walletRailTitleClass, "flex h-[1.5em] items-center")}
          >
            <span className="skeleton-block h-3.5 w-32 rounded-4" />
          </span>
          <span className="flex h-[1.5em] items-center text-12">
            <span className="skeleton-block h-3 w-24 rounded-4" />
          </span>
        </div>
      </div>
      <div className="mt-3.5">
        <span className="skeleton-block h-2 w-full rounded-full" />
      </div>
      <div className="mt-2.5 grid text-12">
        <span className="flex h-[1.5em] items-center">
          <span className="skeleton-block h-3 w-full rounded-4" />
        </span>
        <span className="flex h-[1.5em] items-center">
          <span className="skeleton-block h-3 w-[85%] rounded-4" />
        </span>
        <span className="flex h-[1.5em] items-center sm:max-lg:hidden">
          <span className="skeleton-block h-3 w-1/2 rounded-4" />
        </span>
      </div>
      <div className="mt-4 border-t border-line pt-3.5">
        <span className="flex h-[1.5em] items-center text-12">
          <span className="skeleton-block h-3 w-36 rounded-4" />
        </span>
        <div className={cn(oddsListClass, "mt-2.5")}>
          {[100, 60, 34, 18, 11, 3].map((width) => (
            <div key={width} className={oddsRowClass}>
              <span className="skeleton-block size-5 rounded-full" />
              <span className="flex h-[1.5em] items-center text-12">
                <span className="skeleton-block h-3 w-16 rounded-4" />
              </span>
              <span className="block min-w-0">
                <span
                  className="skeleton-block h-2 rounded-4"
                  style={{ width: `${width}%` }}
                />
              </span>
              <span className="flex h-[1.5em] items-center justify-end text-12">
                <span className="skeleton-block h-3 w-8 rounded-4" />
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * The history while it is read: the filter row (`TabBarSkeleton`, three
 * filters), a month's name and three rows at the rows' own height.
 */
export function HistoryBodySkeleton() {
  return (
    <div className="grid min-w-0 gap-4" aria-busy="true">
      <TabBarSkeleton count={3} />
      <div className={historyMonthClass}>
        <span
          className={cn(historyMonthTitleClass, "flex h-[1.5em] items-center")}
        >
          <span className="skeleton-block h-3 w-28 rounded-4" />
        </span>
        <div className={historyPanelClass}>
          {[0, 1, 2].map((row) => (
            <div key={row} className={historyRowClass}>
              <span
                className={cn(historyTileClass, "skeleton-block border-0")}
              />
              <span className={cn(historyTitleClass, "flex h-5 items-center")}>
                <span className="skeleton-block h-3.5 w-40 max-w-full rounded-4" />
              </span>
              <span className={cn(historyTimeClass, "flex h-5 items-center")}>
                <span className="skeleton-block h-3 w-14 rounded-4" />
              </span>
              <span className={historySubClass}>
                <span className="skeleton-block h-3 w-24 rounded-4" />
                <span className={historyChipsClass}>
                  <span className="skeleton-block h-6 w-11 rounded-full" />
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
