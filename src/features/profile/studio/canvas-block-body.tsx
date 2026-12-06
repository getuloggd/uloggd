"use client";

import { useContext } from "react";
import { LoadError } from "@/components/ui/load-error";
import type {
  BlockType,
  ProfileBlock,
} from "@/features/profile/layout/layout-blocks";
import type { BlockDataMap } from "@/features/profile/layout/block-data";
import { BlockSkeleton } from "@/features/profile/components/layout/block-skeletons";
import type { BlockPlacement } from "@/features/profile/components/layout/block-types";
import { BlockView } from "@/features/profile/components/layout/block-views";
import { AchievementsStrip } from "@/features/profile/components/layout/blocks/achievements-strip";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { BLOCK_ICONS } from "./block-icons";
import {
  CanvasDataContext,
  useCanvasAchievements,
  type CanvasBlockData,
} from "./canvas-data";
import { blockLabel, emptyBlockNote, emptyBlockText } from "./studio-text";

/**
 * What a block shows inside its frame on the canvas: the public page's own
 * view of it, from the owner's real data.
 *
 * The frame, the outline, the handle and the toolbar around it are the
 * editor's; what is inside is the page's, drawn by `BLOCK_VIEWS` exactly as a
 * visitor would get it. Two states are the editor's alone: the placeholder
 * of a block with nothing to show yet (the public page leaves such a block
 * out), and a read that failed, with a way to try again.
 */
export function CanvasBlockBody({
  block,
  state,
  placement,
  preview,
  fill = false,
  lang,
}: {
  block: ProfileBlock;
  state: CanvasBlockData<BlockType>;
  placement: BlockPlacement;
  /** Drawn for a visitor (the preview) rather than for its owner. */
  preview: boolean;
  /** In a canvas element's box, of a size of its own, rather than in a column. */
  fill?: boolean;
  lang: UiLang;
}) {
  const context = useContext(CanvasDataContext);
  // Only blocks that read something load, and each of those has a skeleton
  // in the shape it will take.
  if (state.status === "loading")
    return <BlockSkeleton block={block} lang={lang} />;
  if (state.status === "error")
    return (
      <LoadError
        lang={lang}
        what={blockLabel(lang, block).toLowerCase()}
        onRetry={state.retry}
      />
    );
  if (state.data === null || !context)
    return fill ? (
      <EmptyBlockInBox block={block} lang={lang} />
    ) : (
      <EmptyBlock block={block} lang={lang} />
    );
  return (
    <BlockView
      block={block}
      data={state.data as BlockDataMap[BlockType]}
      bundle={context.views[preview ? "preview" : "editing"]}
      lang={lang}
      placement={placement}
      slots={
        block.type === "identity"
          ? { achievements: <CanvasAchievements lang={lang} /> }
          : undefined
      }
    />
  );
}

/** The header's achievements strip, from the session's answers. */
function CanvasAchievements({ lang }: { lang: UiLang }) {
  const context = useContext(CanvasDataContext);
  const data = useCanvasAchievements();
  return data && context ? (
    <AchievementsStrip
      data={data}
      username={context.bundle.profile.username}
      lang={lang}
    />
  ) : null;
}

/** The editor's stand-in for a block that has nothing to show yet. */
function EmptyBlock({ block, lang }: { block: ProfileBlock; lang: UiLang }) {
  const Icon = BLOCK_ICONS[block.type];
  return (
    <div
      data-studio-empty
      className="flex min-w-0 items-start gap-3 rounded-12 border border-dashed border-line-strong bg-inset/50 p-4 text-left"
    >
      <span
        aria-hidden
        className="grid size-9 flex-none place-items-center rounded-8 bg-raised text-dim"
      >
        <Icon size={17} />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <strong className="truncate text-13 font-semibold text-fg">
          {blockLabel(lang, block)}
        </strong>
        <span className="text-12 leading-normal text-pretty text-dim">
          {emptyBlockText(lang, block)}
        </span>
        <span className="text-11 leading-normal text-muted">
          {emptyBlockNote(lang)}
        </span>
      </span>
    </div>
  );
}

/** Left out of a box under 20rem by 8rem: written whole, as Tailwind reads it. */
const ROOMY = "@max-[20rem]/ph:hidden [@container_ph_(height_<_8rem)]:hidden";

/**
 * The same stand-in in a canvas element's box, which may be any size: the
 * box is a size container (`ph`) and the stand-in says as much as fits
 * whole. A box of 20rem by 8rem or more has the block's name, what will
 * appear there and (from 11rem tall) that visitors do not see it yet; a
 * smaller one the icon and the name, side by side when it is short; under
 * 8rem wide or 2rem tall, the icon alone. Nothing is cut mid-sentence.
 */
function EmptyBlockInBox({
  block,
  lang,
}: {
  block: ProfileBlock;
  lang: UiLang;
}) {
  const Icon = BLOCK_ICONS[block.type];
  return (
    <div
      data-studio-empty
      className="@container-[size]/ph flex size-full min-w-0 overflow-hidden rounded-12 border border-dashed border-line-strong bg-inset/50"
    >
      <div
        className={cn(
          "m-auto flex max-h-full w-full min-w-0 items-center gap-3 p-3 text-left",
          "[@container_ph_(width_>=_20rem)_and_(height_>=_8rem)]:items-start",
          "[@container_ph_(height_<_4rem)]:gap-2 [@container_ph_(height_<_4rem)]:px-2 [@container_ph_(height_<_4rem)]:py-1",
          "@max-[8rem]/ph:justify-center [@container_ph_(height_<_2rem)]:justify-center",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "grid size-9 flex-none place-items-center rounded-8 bg-raised text-dim",
            "[@container_ph_(height_<_4rem)]:size-6 [@container_ph_(height_<_4rem)]:bg-transparent",
          )}
        >
          <Icon size={17} />
        </span>
        <span className="flex min-w-0 flex-col gap-1 @max-[8rem]/ph:hidden [@container_ph_(height_<_2rem)]:hidden">
          <strong className="truncate text-13 font-semibold text-fg">
            {blockLabel(lang, block)}
          </strong>
          <span
            className={cn(
              "line-clamp-4 text-12 leading-normal text-pretty text-dim",
              ROOMY,
            )}
          >
            {emptyBlockText(lang, block)}
          </span>
          <span
            className={cn(
              "text-11 leading-normal text-muted",
              ROOMY,
              "[@container_ph_(height_<_11rem)]:hidden",
            )}
          >
            {emptyBlockNote(lang)}
          </span>
        </span>
      </div>
    </div>
  );
}
