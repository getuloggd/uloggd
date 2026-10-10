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
import type { UiLang } from "@/shared/i18n/ui-text";
import { BLOCK_ICONS } from "./block-icons";
import { CanvasDataContext, type CanvasBlockData } from "./canvas-data";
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
  lang,
}: {
  block: ProfileBlock;
  state: CanvasBlockData<BlockType>;
  placement: BlockPlacement;
  /** Drawn for a visitor (the preview) rather than for its owner. */
  preview: boolean;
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
    return <EmptyBlock block={block} lang={lang} />;
  return (
    <BlockView
      block={block}
      data={state.data as BlockDataMap[BlockType]}
      bundle={context.views[preview ? "preview" : "editing"]}
      lang={lang}
      placement={placement}
    />
  );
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
