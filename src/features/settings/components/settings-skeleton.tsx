import { TabBarSkeleton } from "@/components/ui/tabs";
import { ArcadeGrantRowsSkeleton } from "@/features/arcade/components/settings/grant-rows-skeleton";
import { settingsChoiceGridClass } from "@/features/settings/components/settings-card";
import {
  SETTINGS_TABS,
  type SettingsTab,
} from "@/features/settings/settings-tabs";
import type { ReactNode } from "react";
import { cn } from "@/shared/utils/utils";

/**
 * Settings while it loads, in the shape of the tab that was asked for.
 *
 * The row of tabs is the real row's frame (one per tab, the same margin), and
 * the body is the section's own layout: General's grid of short cards,
 * Security's summary strip over its stack, and so on. The old skeleton drew
 * ten pills and a column of tall cards for every tab, so the page jumped when
 * it arrived, and a link to ?tab=security flashed General's shape first.
 */
export function SettingsSkeleton({ tab = "general" }: { tab?: SettingsTab }) {
  return (
    <div className="flex min-w-0 flex-col" aria-busy="true" aria-hidden>
      <TabBarSkeleton count={SETTINGS_TABS.length} className="mb-5.5" />
      <Body tab={tab} />
    </div>
  );
}

function Body({ tab }: { tab: SettingsTab }) {
  switch (tab) {
    case "general":
      return (
        <div className="grid gap-3 md:grid-cols-2">
          <FactSkeleton action className="self-start" />
          <FactSkeleton rows={1} />
          <FactSkeleton />
          <FactSkeleton />
        </div>
      );
    case "security":
      return (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
            {Array.from({ length: 5 }, (_, index) => (
              <span
                key={index}
                className="flex min-h-15 items-center gap-3 rounded-10 border border-edge bg-panel px-3 py-2.5 last:col-span-2 lg:last:col-span-1"
              >
                <span className="skeleton-block size-4 flex-none rounded-4" />
                <span className="flex flex-col gap-1.5">
                  <span className="skeleton-block h-2.5 w-16" />
                  <span className="skeleton-block h-5 w-20 rounded-full" />
                </span>
              </span>
            ))}
          </div>
          <CardSkeleton fields={2} />
          <CardSkeleton fields={3} />
          <CardSkeleton rows={1} />
          <CardSkeleton rows={1} />
          <CardSkeleton rows={2} />
        </div>
      );
    case "profile":
      // The tab's five cards, each the SettingsCard every tab draws, in the
      // panel's grid: the details beside the pictures from 1180px.
      return (
        <div className="grid gap-5">
          {/* The layout card and its "Personalizar" button. */}
          <CardSkeleton block="h-10 w-24 rounded-8" />
          <div className="grid gap-5 min-[1180px]:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] min-[1180px]:items-start">
            {/* Informações públicas: the name, the pronouns and the thought
                with its hint beside its counter, the bio over its counter,
                the social networks' box (a field a row on a phone, two rows
                of them from 621px) and Salvar. */}
            <CardSkeleton>
              <span className="grid gap-4">
                {Array.from({ length: 3 }, (_, index) => (
                  <span key={index} className="grid gap-1.75">
                    <span className="skeleton-block h-3 w-28" />
                    <span className="skeleton-block h-10.5 w-full rounded-8" />
                    {index === 2 && (
                      <span className="flex items-center justify-between gap-3">
                        <span className="skeleton-block h-3 w-52 max-w-[70%]" />
                        <span className="skeleton-block h-2.5 w-12" />
                      </span>
                    )}
                  </span>
                ))}
                <span className="grid gap-2">
                  <span className="skeleton-block h-3 w-12" />
                  <span className="skeleton-block h-29 w-full rounded-8" />
                  <span className="skeleton-block h-2.5 w-12 justify-self-end" />
                </span>
                <span className="skeleton-block h-128 w-full rounded-9 sm:h-62" />
                <span className="skeleton-block h-10 w-32 justify-self-end rounded-8" />
              </span>
            </CardSkeleton>
            <div className="grid content-start gap-5">
              {/* The avatar (72px on a phone, 92px from 621px) beside the
                  name it goes with and its button, then the sizes line. */}
              <CardSkeleton>
                <span className="flex items-center gap-3.5 sm:gap-4.5">
                  <span className="skeleton-block size-18 flex-none rounded-full sm:size-23" />
                  <span className="grid min-w-0 flex-1 gap-2">
                    <span className="skeleton-block h-3.5 w-32 max-w-full" />
                    <span className="skeleton-block h-3 w-24 max-w-full" />
                    <span className="mt-1 skeleton-block h-10 w-32 rounded-8" />
                  </span>
                </span>
                <span className="skeleton-block h-3 w-[80%]" />
              </CardSkeleton>
              {/* The banner in its 8:3 frame, its button and the sizes
                  line. */}
              <CardSkeleton>
                <span className="skeleton-block aspect-[8/3] max-h-55 w-full rounded-9" />
                <span className="flex flex-wrap items-center gap-1.75">
                  <span className="skeleton-block h-10 w-36 rounded-8 max-sm:flex-1" />
                  <span className="skeleton-block h-3 w-[60%] max-sm:basis-full" />
                </span>
              </CardSkeleton>
            </div>
          </div>
          {/* The showcase: the editor's 336px frame and Salvar vitrine. */}
          <CardSkeleton>
            <span className="skeleton-block h-84 w-full rounded-8" />
            <span className="skeleton-block h-10 w-36 justify-self-end rounded-8" />
          </CardSkeleton>
        </div>
      );
    case "preferences":
      return (
        <div className="grid gap-4">
          <CardSkeleton block="h-16" />
          <CardSkeleton body={false} />
          <CardSkeleton block="h-10 w-44" />
        </div>
      );
    case "privacy":
      // The tab's eight cards in its order and its gap: the private account,
      // who sees the profile (two choices) and the library (three), the two
      // comment scopes (three each), Twitch, Steam and the blocked accounts
      // (a search over the list).
      return (
        <div className="grid gap-3">
          <CardSkeleton rows={1} />
          <CardSkeleton choices={2} />
          <CardSkeleton choices={3} />
          <CardSkeleton choices={3} />
          <CardSkeleton choices={3} />
          <CardSkeleton rows={1} />
          <CardSkeleton rows={1} />
          <CardSkeleton block="h-11" />
        </div>
      );
    case "appearance":
      return (
        <div className="grid gap-4">
          <CardSkeleton block="h-52" />
          <CardSkeleton block="h-64" />
        </div>
      );
    case "connections":
      return <CardSkeleton rows={2} />;
    case "arcade":
      // The grants card, with the rows the card itself draws while it reads.
      return (
        <CardSkeleton>
          <ArcadeGrantRowsSkeleton />
        </CardSkeleton>
      );
    case "import":
      return <CardSkeleton block="h-40" />;
    case "data":
      // Export; the eight categories in the clear card's own grid (one column
      // until the card fits two rows of 340px side by side; at 480px and
      // below each row wraps its button under the words) and its "Limpar
      // tudo" row; then the account card, whose button drops under the text
      // on a phone.
      return (
        <div className="grid gap-4">
          <CardSkeleton block="h-10 w-40" />
          <CardSkeleton>
            <span className="grid grid-cols-[repeat(auto-fit,minmax(min(340px,100%),1fr))] gap-2">
              {Array.from({ length: 8 }, (_, index) => (
                <span
                  key={index}
                  className="skeleton-block h-14 w-full rounded-9 max-[480px]:h-28"
                />
              ))}
            </span>
            <span className="flex min-h-14 items-center rounded-9 border border-danger/30 px-3.5 py-2.5 max-[480px]:min-h-28">
              <span className="skeleton-block h-3 w-24" />
            </span>
          </CardSkeleton>
          <span className="flex min-w-0 flex-col gap-4 rounded-12 border border-danger/30 bg-danger/5 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:p-5">
            <span className="flex min-w-0 flex-1 items-start gap-3.5">
              <span className="skeleton-block size-10 flex-none rounded-10" />
              <span className="flex flex-1 flex-col gap-2">
                <span className="skeleton-block h-3.5 w-28" />
                <span className="skeleton-block h-3 w-[55%]" />
              </span>
            </span>
            <span className="skeleton-block h-10 w-full flex-none rounded-8 sm:w-40" />
          </span>
        </div>
      );
  }
}

/** A short card of the General tab: icon, small heading, value, a line. */
function FactSkeleton({
  action = false,
  rows = 0,
  className,
}: {
  action?: boolean;
  rows?: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-12 border border-edge bg-panel p-4 sm:flex-row sm:items-start sm:p-5",
        className,
      )}
    >
      <span className="flex min-w-0 flex-1 items-start gap-3.5">
        <span className="skeleton-block size-10 flex-none rounded-10" />
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="skeleton-block h-2.5 w-24" />
          {rows ? (
            Array.from({ length: rows }, (_, index) => (
              <span
                key={index}
                className="skeleton-block h-14 w-full rounded-9"
              />
            ))
          ) : (
            <span className="skeleton-block h-4 w-40 max-w-full" />
          )}
          <span className="skeleton-block h-3 w-[75%]" />
        </span>
      </span>
      {action && (
        <span className="skeleton-block h-10 w-full flex-none rounded-8 sm:w-24" />
      )}
    </span>
  );
}

/**
 * A card in the shape of `SettingsCard`: the header with its icon square and
 * divider, then a body of fields, list rows or one block.
 */
function CardSkeleton({
  fields = 0,
  rows = 0,
  choices = 0,
  block,
  body = true,
  children,
}: {
  fields?: number;
  rows?: number;
  /**
   * How many choices one group offers, in the radio group's own grid
   * (`settingsChoiceGridClass`), in a container as the group is.
   */
  choices?: number;
  block?: string;
  /** False for a card that is only its header, like the install card. */
  body?: boolean;
  /** A body of the card's own shape, when none of the above draws it. */
  children?: ReactNode;
}) {
  return (
    <span className="block min-w-0 overflow-hidden rounded-12 border border-edge bg-panel">
      <span
        className={cn(
          "grid grid-cols-[40px_minmax(0,1fr)] items-start gap-3 p-4 sm:p-5",
          body && "border-b border-line",
        )}
      >
        <span className="skeleton-block size-10 rounded-10" />
        <span className="flex flex-col gap-2 pt-0.5">
          <span className="skeleton-block h-4 w-44 max-w-full" />
          <span className="skeleton-block h-3 w-[70%]" />
        </span>
      </span>
      <span className={cn("grid gap-3 p-4 sm:p-5", !body && "hidden")}>
        {Array.from({ length: fields }, (_, index) => (
          <span key={`f${index}`} className="grid gap-1.5">
            <span className="skeleton-block h-3 w-24" />
            <span className="skeleton-block h-11 w-full rounded-8" />
          </span>
        ))}
        {fields > 0 && (
          <span className="skeleton-block h-10 w-32 justify-self-end rounded-8" />
        )}
        {Array.from({ length: rows }, (_, index) => (
          <span
            key={`r${index}`}
            className="skeleton-block h-14 w-full rounded-9"
          />
        ))}
        {choices > 0 && (
          <span className="block @container">
            <span className={settingsChoiceGridClass(choices)}>
              {Array.from({ length: choices }, (_, index) => (
                <span
                  key={`c${index}`}
                  className="skeleton-block h-11 w-full rounded-9"
                />
              ))}
            </span>
          </span>
        )}
        {children}
        {!fields && !rows && !choices && !children && (
          <span className={cn("skeleton-block h-12 w-full rounded-9", block)} />
        )}
      </span>
    </span>
  );
}
