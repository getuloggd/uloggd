"use client";

import { useSyncExternalStore } from "react";
import { cn } from "@/shared/utils/utils";
import {
  PANEL_WIDTH_CLASS,
  panelWidth,
  panelWidthStyle,
  parsePanelPrefs,
  readPanelPrefs,
  subscribePanelPrefs,
  type PanelSide,
} from "./studio-panels";

/**
 * Where a side panel is drawn while the studio loads, as the workspace will
 * draw it: the owner's stored choice from lg up when there is one, otherwise
 * the defaults (open from xl, folded to its rail between lg and xl; nothing
 * is selected yet, so the properties fold too).
 */
function panelClasses(chosen: boolean | undefined) {
  if (chosen === true) return { rail: "hidden", panel: "hidden lg:flex" };
  if (chosen === false) return { rail: "hidden lg:flex", panel: "hidden" };
  return { rail: "hidden lg:flex xl:hidden", panel: "hidden xl:flex" };
}

/**
 * The studio while it loads: the same full-screen bar, panels and canvas the
 * workspace draws, at the same sizes, so nothing jumps when it arrives. Three
 * panels from xl up, the side panels folded to their rails between lg and xl
 * (the workspace's defaults); the canvas and the bottom toolbar below lg.
 *
 * A client component so it can read the panels the owner folded or opened on
 * this device, and how wide (studio-panels.ts): drawn from the defaults, a
 * returning editor who had folded the palette saw it open and then collapse
 * into its rail, and the canvas changed width. On the server, and before
 * hydration, there is no stored choice to read, so the defaults are drawn;
 * the stored choice and width take over at hydration, before the workspace
 * arrives, so the hand-over to it is still.
 */
export function StudioSkeleton() {
  const prefs = parsePanelPrefs(
    useSyncExternalStore(subscribePanelPrefs, readPanelPrefs, () => null),
  );
  const side = (name: PanelSide) => ({
    ...panelClasses(prefs[name]),
    style: panelWidthStyle(panelWidth(name, prefs)),
  });
  const insert = side("insert");
  const properties = side("properties");
  return (
    <main
      aria-busy="true"
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas"
    >
      <div className="flex min-h-13 flex-none items-center gap-2 border-b border-line bg-panel px-2 py-1.5 sm:px-3">
        <span className="flex flex-none items-center gap-2.5 sm:pl-1">
          <span className="skeleton-block size-7 rounded-8 max-sm:hidden" />
          <span className="hidden flex-col gap-1.5 xl:flex">
            <span className="skeleton-block h-3 w-28 rounded-5" />
            <span className="skeleton-block h-2.5 w-20 rounded-5" />
          </span>
        </span>
        <span className="skeleton-block size-9 rounded-8 pointer-coarse:size-11 lg:w-34" />
        <span className="hidden h-6 w-px bg-line lg:block" aria-hidden />
        <span className="skeleton-block hidden h-7 w-16 rounded-8 lg:block" />
        <span className="hidden h-6 w-px bg-line lg:block" aria-hidden />
        <span className="skeleton-block h-3.5 w-24 rounded-6" />
        <span className="flex-1" />
        <span className="skeleton-block hidden h-9 w-28 rounded-9 lg:block" />
        <span className="skeleton-block hidden h-9 w-30 rounded-8 lg:block" />
        <span className="skeleton-block hidden h-9 w-28 rounded-8 xl:block" />
        <span className="skeleton-block size-9 rounded-8 pointer-coarse:size-11" />
        <span className="skeleton-block h-9 w-24 rounded-8 pointer-coarse:h-11" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div
          className={cn(
            "w-12 flex-none flex-col items-center gap-2 border-r border-line bg-panel py-2.5",
            insert.rail,
          )}
        >
          {Array.from({ length: 3 }, (_, index) => (
            <span key={index} className="skeleton-block size-8 rounded-8" />
          ))}
        </div>
        <div
          style={insert.style}
          className={cn(
            "flex-none flex-col gap-4 border-r border-line bg-panel p-3",
            PANEL_WIDTH_CLASS.insert.open,
            insert.panel,
          )}
        >
          <span className="skeleton-block h-8 w-full rounded-8" />
          <span className="skeleton-block h-9.5 w-full rounded-8" />
          {Array.from({ length: 5 }, (_, index) => (
            <span key={index} className="flex items-start gap-3 p-2">
              <span className="skeleton-block size-9 flex-none rounded-8" />
              <span className="flex flex-1 flex-col gap-2 pt-1">
                <span className="skeleton-block h-3 w-24 rounded-5" />
                <span className="skeleton-block h-2.5 w-full rounded-5" />
              </span>
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1 overflow-hidden px-3 py-4 lg:bg-page lg:p-4 xl:p-6">
          {/* The desktop frame always fills the canvas's width (zoomed out
              when the room is narrower than the device); the page inside it
              keeps its own measure. */}
          <div className="lg:h-full lg:rounded-14 lg:border lg:border-line lg:bg-canvas lg:px-9 lg:pt-10 lg:pb-16">
            <div className="mx-auto flex max-w-[1120px] flex-col gap-10">
              <span className="skeleton-block h-40 w-full rounded-12 sm:h-52" />
              <span className="skeleton-block h-12 w-full rounded-10" />
              <div className="grid grid-cols-12 gap-7.5">
                <span className="skeleton-block col-span-12 h-56 rounded-12 lg:col-span-8" />
                <span className="skeleton-block col-span-12 h-56 rounded-12 lg:col-span-4" />
              </div>
            </div>
          </div>
        </div>
        <div
          className={cn(
            "w-12 flex-none flex-col items-center gap-2 border-l border-line bg-panel py-2.5",
            properties.rail,
          )}
        >
          {Array.from({ length: 2 }, (_, index) => (
            <span key={index} className="skeleton-block size-8 rounded-8" />
          ))}
        </div>
        <div
          style={properties.style}
          className={cn(
            "flex-none flex-col gap-4 border-l border-line bg-panel p-4",
            PANEL_WIDTH_CLASS.properties.open,
            properties.panel,
          )}
        >
          <span className="skeleton-block h-4 w-28 rounded-6" />
          <span className="skeleton-block h-3 w-full rounded-5" />
          {Array.from({ length: 4 }, (_, index) => (
            <span key={index} className="flex flex-col gap-2 pt-2">
              <span className="skeleton-block h-2.5 w-20 rounded-5" />
              <span className="skeleton-block h-9 w-full rounded-9" />
            </span>
          ))}
        </div>
      </div>
      <div className="grid flex-none grid-cols-6 gap-1 border-t border-line bg-panel px-1 pt-1 pb-[calc(4px+env(safe-area-inset-bottom))] lg:hidden">
        {Array.from({ length: 6 }, (_, index) => (
          <span
            key={index}
            className="flex min-h-13 flex-col items-center justify-center gap-1.5"
          >
            <span className="skeleton-block size-4.5 rounded-5" />
            <span className="skeleton-block h-2 w-10 rounded-4" />
          </span>
        ))}
      </div>
    </main>
  );
}
