"use client";

import { useSyncExternalStore, type CSSProperties } from "react";
import { TabBarSkeleton } from "@/components/ui/tabs";
import { ProfileLayoutSkeleton } from "@/features/profile/components/profile-skeleton";
import {
  BLOCKS,
  BLOCK_CATEGORIES,
  BLOCK_TYPES,
} from "@/features/profile/layout/layout-blocks";
import { cn } from "@/shared/utils/utils";
import { DESKTOP_PAGE_WIDTH } from "./studio-geometry";
import {
  PANEL_WIDTH_CLASS,
  panelWidth,
  panelWidthStyle,
  parsePanelPrefs,
  readPanelPrefs,
  subscribePanelPrefs,
  type PanelSide,
} from "./studio-panels";
import {
  panelGroupClass,
  stageFrameClass,
  stageRoomClass,
  stageTopClass,
  toolbarGridClass,
} from "./studio-ui";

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

/** One line of text at its size and leading, holding a bar where the words go. */
function Line({ text, bar }: { text: string; bar: string }) {
  return (
    <span className={cn("flex h-[1.5em] items-center", text)}>
      <span className={cn("skeleton-block rounded-4", bar)} />
    </span>
  );
}

/** A square control in a bar or a rail, 44px to a finger as the real ones. */
function Square({ size = "size-8" }: { size?: "size-8" | "size-9" }) {
  return (
    <span
      className={cn(
        "skeleton-block flex-none rounded-8 pointer-coarse:size-11",
        size,
      )}
    />
  );
}

/**
 * A segmented row (`SegmentedField`) while it loads: its label's line, then
 * the row itself, drawn with the row's own frame and a bar where each
 * option's words go. No `label` for a row whose label is not drawn
 * (`labelHidden`).
 */
function SegmentedSkeleton({
  label,
  options,
}: {
  label?: string;
  options: number;
}) {
  return (
    <span className="flex min-w-0 flex-col gap-1.5">
      {label && <Line text="text-11" bar={cn("h-2.5", label)} />}
      <span className="flex min-w-0 gap-1 rounded-9 border border-line bg-inset p-0.75">
        {Array.from({ length: options }, (_, index) => (
          <span
            key={index}
            className="flex min-h-8 flex-1 items-center justify-center pointer-coarse:min-h-10"
          >
            <span className="skeleton-block h-2.5 w-12 rounded-4" />
          </span>
        ))}
      </span>
    </span>
  );
}

/** A row of the palette, or its templates card: the icon, the name, two lines of what it is. */
function PaletteRowSkeleton({
  name,
  thumb = false,
}: {
  name: string;
  /** A block's row, whose picture is wider than the templates card's icon. */
  thumb?: boolean;
}) {
  return (
    <>
      <span
        className={cn(
          "skeleton-block rounded-8",
          thumb ? "h-10 w-14" : "size-9",
        )}
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <Line text="text-12" bar={cn("h-3", name)} />
        <span className="flex flex-col text-11 leading-normal">
          <Line text="" bar="h-2.5 w-full" />
          <Line text="" bar="h-2.5 w-3/4" />
        </span>
      </span>
    </>
  );
}

/**
 * The palette while it loads, as `InsertPanel` draws it for a layout that is
 * still the default: the tab row of "Adicionar" and "Camadas" with the fold
 * button, the "Blocos / Imagens" row (its label is not drawn), the search,
 * the templates card and every category under its title with its blocks,
 * from the registry.
 */
function InsertPanelSkeleton() {
  return (
    <>
      <span className="flex flex-none items-stretch border-b border-line pr-1">
        <TabBarSkeleton
          count={2}
          fill
          className="min-w-0 flex-1 border-b-0 px-2"
        />
        <span className="flex items-center">
          <Square />
        </span>
      </span>
      <span className="flex min-h-0 flex-1 flex-col overflow-hidden pb-4">
        <span className="mx-3 mt-3">
          <SegmentedSkeleton options={2} />
        </span>
        <span className="skeleton-block mx-3 mt-3 block h-9.5 flex-none rounded-8 pointer-coarse:h-11" />
        {/* The line saying how a block is added, three lines at the panel's
            width in Portuguese, the longest of the three languages. */}
        <span className="mx-4 mt-2 flex flex-none flex-col text-11 leading-normal">
          <Line text="" bar="h-2.5 w-full" />
          <Line text="" bar="h-2.5 w-full" />
          <Line text="" bar="h-2.5 w-1/3" />
        </span>
        <span className="mx-3 mt-3 grid flex-none grid-cols-[36px_minmax(0,1fr)] items-center gap-3 rounded-10 border border-dashed border-line-strong p-2">
          <PaletteRowSkeleton name="w-36" />
        </span>
        {BLOCK_CATEGORIES.map((category) => (
          <span
            key={category}
            data-skeleton-category={category}
            className="flex flex-none flex-col gap-1 px-3 pt-4 pb-1"
          >
            <span className="px-1 pb-1">
              <Line text="text-11" bar="h-2 w-18" />
            </span>
            {BLOCK_TYPES.filter(
              (type) => BLOCKS[type].category === category,
            ).map((type) => (
              <span
                key={type}
                className="grid grid-cols-[56px_minmax(0,1fr)] items-start gap-3 rounded-10 border border-transparent p-2"
              >
                <PaletteRowSkeleton name="w-24" thumb />
              </span>
            ))}
          </span>
        ))}
      </span>
    </>
  );
}

/**
 * The properties while they load, as the workspace draws them with nothing
 * selected: the "Propriedades" row with its fold button, the page's header
 * (title and a two-line description) and its group of settings, the
 * width with its hint and the space between sections.
 */
function PropertiesPanelSkeleton() {
  return (
    <>
      <span className="flex flex-none items-center justify-between gap-2 border-b border-line pr-1 pl-4">
        <span className="flex min-h-10.5 items-center text-10">
          <span className="skeleton-block h-2 w-22 rounded-4" />
        </span>
        <Square />
      </span>
      <span className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <span className="flex border-b border-line px-4 py-4">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <Line text="text-15" bar="h-4 w-36" />
            <span className="flex flex-col text-11 leading-normal">
              <Line text="" bar="h-2.5 w-full" />
              <Line text="" bar="h-2.5 w-2/3" />
            </span>
          </span>
        </span>
        <span data-skeleton-panel-group className={panelGroupClass}>
          <span className="flex flex-col gap-1.5">
            <SegmentedSkeleton label="w-12" options={2} />
            <span className="flex flex-col text-11 leading-normal">
              <Line text="" bar="h-2.5 w-full" />
              <Line text="" bar="h-2.5 w-1/2" />
            </span>
          </span>
          <SegmentedSkeleton label="w-28" options={3} />
        </span>
        {/* "Como editar", its heading and its five steps. */}
        <span className={panelGroupClass}>
          <Line text="text-14" bar="h-3.5 w-24" />
          <span className="flex flex-col gap-2.5">
            {Array.from({ length: 5 }, (_, index) => (
              <span key={index} className="flex items-start gap-2.5">
                <span className="skeleton-block size-6 flex-none rounded-6" />
                <span className="flex min-w-0 flex-1 flex-col pt-0.5 text-11 leading-normal">
                  <Line text="" bar="h-2.5 w-full" />
                  <Line text="" bar="h-2.5 w-1/2" />
                </span>
              </span>
            ))}
          </span>
        </span>
      </span>
    </>
  );
}

/**
 * The profile on the stage while the editor waits for it, or for the room it
 * is drawn in to be measured: the default layout drawn with the public
 * page's placeholders (`ProfileLayoutSkeleton`), in a page box like the
 * canvas's, under the same room for the section tabs.
 *
 * On a desktop the workspace lays the page out at a desktop's width and
 * zooms it to fit its frame (`canvasFrame`), which it can only do once it
 * has measured the frame. This does the same without measuring: it is a
 * query container as wide as the frame, and the page inside is laid out at
 * a desktop page's width (`DESKTOP_PAGE_WIDTH`) and zoomed by the ratio of
 * the two, worked out by the browser (`tan(atan2())` divides two lengths).
 * A browser that cannot zoom by it keeps the page at full size, cut at the
 * frame's edge, and the hand-over is then the jump it was before. Below lg
 * there is no frame and no zoom: the page is the stage's width, as the
 * canvas is there.
 */
export function StageSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      data-stage-skeleton
      className={cn(
        "@container/stage pt-(--studio-top)",
        stageTopClass,
        className,
      )}
      style={{ "--stage-page": `${DESKTOP_PAGE_WIDTH}px` } as CSSProperties}
    >
      <div className="lg:w-[max(100cqw,var(--stage-page))] lg:[zoom:min(1,tan(atan2(100cqw,var(--stage-page))))]">
        {/* The canvas's page box: its own class, and the top room given
            above instead, outside the zoom, so it stays the size the canvas
            keeps it at whatever the zoom. */}
        <div className="profile-page" style={{ marginTop: 0, paddingTop: 0 }}>
          <ProfileLayoutSkeleton />
        </div>
      </div>
    </div>
  );
}

/** The bottom toolbar's labels, by width: Adicionar, Camadas, Propriedades, Prévia, Desfazer, Refazer. */
const TOOLBAR_LABELS = ["w-12", "w-10", "w-16", "w-8", "w-11", "w-10"];

/**
 * The studio while it loads: the same full-screen bar, panels and stage the
 * workspace draws, at the same sizes and with the same frames, so nothing
 * jumps when it arrives. Three panels from xl up, the side panels folded to
 * their rails between lg and xl (the workspace's defaults); the stage and
 * the bottom toolbar below lg. The stage is the workspace's own room and
 * frame (`stageRoomClass`, `stageFrameClass`) holding `StageSkeleton`,
 * which the workspace also draws until it has measured its room, so the
 * skeleton gives way to the same drawing and then to the page.
 *
 * A client component so it can read the panels the owner folded or opened on
 * this device, and how wide (studio-panels.ts): drawn from the defaults, a
 * returning editor who had folded the palette saw it open and then collapse
 * into its rail, and the stage changed width. On the server, and before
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
      data-studio-skeleton
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas"
    >
      <div className="flex min-h-13 flex-none items-center gap-2 border-b border-line bg-panel px-2 py-1.5 sm:px-3">
        <span className="flex flex-none items-center gap-2.5 sm:pl-1">
          <span className="skeleton-block size-7 rounded-8 max-sm:hidden" />
          <span className="hidden flex-col xl:flex">
            <Line text="text-13 h-[1.25em]" bar="h-3 w-28" />
            <Line text="text-11 h-[1.25em]" bar="h-2.5 w-20" />
          </span>
        </span>
        <span className="skeleton-block size-9 rounded-8 pointer-coarse:size-11 lg:w-34" />
        <span className="hidden h-6 w-px bg-line lg:block" aria-hidden />
        <span className="hidden items-center gap-0.5 lg:flex">
          <Square size="size-9" />
          <Square size="size-9" />
        </span>
        <span className="hidden h-6 w-px bg-line lg:block" aria-hidden />
        <span className="min-w-0 flex-1">
          <Line text="text-11" bar="h-3.5 w-24" />
        </span>
        {/* The device switch and, once the stage is measured, its zoom. */}
        <span className="hidden items-center gap-2 lg:flex">
          <span className="skeleton-block h-10 w-27 rounded-9 pointer-coarse:h-13 pointer-coarse:w-36" />
          <span className="skeleton-block h-8 w-12 rounded-8" />
        </span>
        <span className="skeleton-block hidden h-9 w-30 rounded-8 pointer-coarse:h-11 lg:block" />
        <span className="skeleton-block hidden h-9 w-28 rounded-8 pointer-coarse:h-11 xl:block" />
        <Square size="size-9" />
        <span className="skeleton-block h-9 w-24 rounded-8 pointer-coarse:h-11" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div
          className={cn(
            "w-12 flex-none flex-col items-center border-r border-line bg-panel",
            insert.rail,
          )}
        >
          <span className="flex w-full flex-none justify-center border-b border-line">
            <span className="flex min-h-10.5 items-center">
              <Square />
            </span>
          </span>
          <span className="flex flex-col items-center gap-1 py-2">
            <Square size="size-9" />
            <Square size="size-9" />
          </span>
        </div>
        <div
          style={insert.style}
          className={cn(
            "min-h-0 flex-none flex-col border-r border-line bg-panel",
            PANEL_WIDTH_CLASS.insert.open,
            insert.panel,
          )}
        >
          <InsertPanelSkeleton />
        </div>
        <section className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div className={stageRoomClass}>
            <div className={stageFrameClass}>
              <StageSkeleton />
            </div>
          </div>
        </section>
        <div
          className={cn(
            "w-12 flex-none flex-col items-center border-l border-line bg-panel",
            properties.rail,
          )}
        >
          <span className="flex w-full flex-none justify-center border-b border-line">
            <span className="flex min-h-10.5 items-center">
              <Square />
            </span>
          </span>
          <span className="flex flex-col items-center gap-1 py-2">
            <Square size="size-9" />
          </span>
        </div>
        <div
          style={properties.style}
          className={cn(
            "min-h-0 flex-none flex-col border-l border-line bg-panel",
            PANEL_WIDTH_CLASS.properties.open,
            properties.panel,
          )}
        >
          <PropertiesPanelSkeleton />
        </div>
      </div>
      <div
        data-skeleton-toolbar
        className={cn(
          "grid flex-none border-t border-line bg-panel px-1 pt-1 pb-[calc(4px+env(safe-area-inset-bottom))] lg:hidden",
          toolbarGridClass,
        )}
      >
        {TOOLBAR_LABELS.map((width, index) => (
          <span
            key={index}
            className="flex min-h-13 min-w-0 flex-col items-center justify-center gap-0.5 px-0.5"
          >
            <span className="skeleton-block size-4.5 rounded-5" />
            <Line text="text-10 max-w-full" bar={cn("h-2", width)} />
          </span>
        ))}
      </div>
    </main>
  );
}
