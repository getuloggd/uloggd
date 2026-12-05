import type { ReactNode } from "react";
import type { BlockType } from "@/features/profile/layout/layout-blocks";
import { cn } from "@/shared/utils/utils";

/**
 * A small drawing of each block type, for the palette: what the block looks
 * like on a profile, so its row is recognised before its name is read. Drawn
 * with the theme's own colours (lines for text, the accent for what the
 * block is about), never a picture, so it follows every theme.
 */

const line = "block h-0.75 rounded-full bg-line-strong";
const accent = "bg-brand-bright/70";
const tile = "rounded-[2px] bg-line-strong";

function Lines({ widths }: { widths: string[] }) {
  return (
    <span className="flex w-full flex-col gap-1">
      {widths.map((width, index) => (
        <span key={index} className={cn(line, width)} />
      ))}
    </span>
  );
}

const HEAT = [0, 2, 1, 0, 3, 1, 0, 2, 4, 1, 0, 1, 3, 2, 0, 1, 2, 4, 0, 3, 1];
const HEAT_SHADES = [
  "bg-line",
  "bg-brand-bright/30",
  "bg-brand-bright/55",
  "bg-brand-bright/80",
  "bg-brand-bright",
];

const DRAWINGS: Record<BlockType, ReactNode> = {
  identity: (
    <span className="flex w-full items-center gap-1.5">
      <span className={cn("size-4 flex-none rounded-full", accent)} />
      <Lines widths={["w-full", "w-2/3"]} />
    </span>
  ),
  shortcuts: (
    <span className="grid w-full grid-cols-4 gap-1">
      {[0, 1, 2, 3].map((one) => (
        <span key={one} className={cn(tile, "h-3")} />
      ))}
    </span>
  ),
  social: (
    <span className="flex items-center gap-1">
      {[0, 1, 2].map((one) => (
        <span key={one} className={cn("size-2.5 rounded-full", accent)} />
      ))}
    </span>
  ),
  stats: (
    <span className="grid w-full grid-cols-2 gap-1">
      {[0, 1, 2, 3].map((one) => (
        <span
          key={one}
          className="flex h-2.5 items-center rounded-[2px] border border-line-strong px-0.5"
        >
          <span className={cn("block h-0.75 w-1/2 rounded-full", accent)} />
        </span>
      ))}
    </span>
  ),
  showcase: (
    <span className="flex w-full flex-col gap-1">
      <span className={cn("block h-1 w-1/2 rounded-full", accent)} />
      <Lines widths={["w-full", "w-5/6", "w-2/3"]} />
    </span>
  ),
  games: (
    <span className="grid w-full grid-cols-4 gap-1">
      {[0, 1, 2, 3].map((one) => (
        <span key={one} className={cn(tile, "aspect-[3/4]")} />
      ))}
    </span>
  ),
  reviews: (
    <span className="flex w-full flex-col gap-1">
      <span className="flex gap-0.5">
        {[0, 1, 2, 3].map((one) => (
          <span key={one} className={cn("size-1.5 rounded-full", accent)} />
        ))}
      </span>
      <Lines widths={["w-full", "w-3/4"]} />
    </span>
  ),
  activity: (
    <span className="flex w-full flex-col gap-1">
      {["w-full", "w-3/4", "w-5/6"].map((width, index) => (
        <span key={index} className="flex items-center gap-1">
          <span className={cn("size-1.5 flex-none rounded-full", accent)} />
          <span className={cn(line, width)} />
        </span>
      ))}
    </span>
  ),
  lists: (
    <span className="grid w-full grid-cols-2 gap-1.5">
      {[0, 1].map((one) => (
        <span key={one} className="flex -space-x-1">
          {[0, 1, 2].map((cover) => (
            <span
              key={cover}
              className={cn(tile, "h-4 w-2 border border-inset")}
            />
          ))}
        </span>
      ))}
    </span>
  ),
  screenshots: (
    <span className="grid w-full grid-cols-2 gap-1">
      {[0, 1, 2, 3].map((one) => (
        <span key={one} className={cn(tile, "aspect-video")} />
      ))}
    </span>
  ),
  image: (
    <span className={cn("block aspect-video w-full rounded-[3px]", accent)} />
  ),
  comments: (
    <span className="flex w-full flex-col gap-1">
      <span className="block h-2 w-4/5 rounded-[3px] border border-line-strong" />
      <span className="block h-2 w-3/5 self-end rounded-[3px] bg-brand-bright/40" />
    </span>
  ),
  heatmap: (
    <span className="grid w-full grid-flow-col grid-rows-3 gap-0.5">
      {HEAT.map((level, index) => (
        <span
          key={index}
          className={cn("aspect-square rounded-[1px]", HEAT_SHADES[level])}
        />
      ))}
    </span>
  ),
  genres: (
    <svg viewBox="0 0 40 28" className="h-full w-full" aria-hidden>
      <polygon
        points="20,2 36,11 30,26 10,26 4,11"
        className="fill-none stroke-line-strong"
        strokeWidth={1}
      />
      <polygon
        points="20,6 31,12 26,22 13,24 9,12"
        className="fill-brand-bright/30 stroke-brand-bright"
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
    </svg>
  ),
  // Four stickers in a row under the heading, two of them earned.
  badges: (
    <span className="flex w-full flex-col gap-1">
      <span className={cn(line, "w-1/2")} />
      <span className="grid w-full grid-cols-4 gap-1">
        {[accent, "bg-brand-bright/45", "bg-line-strong", "bg-line-strong"].map(
          (fill, index) => (
            <span
              key={index}
              className={cn("aspect-square rotate-45 rounded-[3px]", fill)}
            />
          ),
        )}
      </span>
    </span>
  ),
  text: <Lines widths={["w-full", "w-full", "w-5/6", "w-1/2"]} />,
  heading: (
    <span className="flex w-full flex-col gap-1">
      <span className="block h-1.5 w-3/4 rounded-full bg-fg/60" />
      <span className={cn(line, "w-1/2 opacity-60")} />
    </span>
  ),
  divider: <span className="block h-px w-full bg-line-strong" />,
  spacer: (
    <span className="flex h-full w-full flex-col justify-between">
      <span className="block border-t border-dashed border-line-strong" />
      <span className="block border-t border-dashed border-line-strong" />
    </span>
  ),
};

/** The palette's picture of a block type, 56 by 40, beside its name. */
export function BlockThumb({ type }: { type: BlockType }) {
  return (
    <span
      aria-hidden
      data-block-thumb={type}
      className="flex h-10 w-14 items-center justify-center overflow-hidden rounded-8 border border-line bg-inset px-1.5 py-1.5 transition-colors duration-(--motion-quick) group-hover/insert:border-line-strong"
    >
      {DRAWINGS[type]}
    </span>
  );
}
