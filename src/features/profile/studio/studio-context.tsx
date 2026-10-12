"use client";

import { createContext, useContext } from "react";
import type { ElementOrder } from "@/features/profile/layout/canvas-operations";
import type { BlockType } from "@/features/profile/layout/layout-blocks";
import type {
  ElementBox,
  ElementType,
  EmbeddableBlockType,
} from "@/features/profile/layout/layout-canvas";
import type { ImageSource } from "@/features/profile/layout/profile-layout";
import type { Alignment } from "./studio-geometry";

/**
 * What the canvas, the layers and the palette can ask the workspace to do.
 *
 * One object for the whole session, created once: the functions read the
 * workspace's latest state when they run, not when they were made, so a
 * memoised block that holds them never has to redraw because the document
 * around it changed.
 */
export type StudioActions = {
  selectBlock: (id: string) => void;
  /** Scrolls a block into view on the canvas (picked in the layers). */
  revealBlock: (id: string) => void;
  selectSection: (id: string) => void;
  selectPage: () => void;
  stepBlock: (id: string, direction: -1 | 1) => void;
  duplicateBlock: (id: string) => void;
  toggleHidden: (id: string) => void;
  /** Removes at once, or asks first when the block holds something written. */
  removeBlock: (id: string) => void;
  moveBlockTo: (id: string, columnId: string) => void;
  /** Opens the palette aimed at a column (its "Add" button). */
  insertInto: (columnId: string) => void;
  addBlockAt: (type: BlockType, columnId: string, index: number) => void;
  moveBlockBefore: (
    id: string,
    columnId: string,
    before: string | null,
  ) => void;
  resizeColumns: (sectionId: string, divider: number, delta: number) => void;
  stepSection: (id: string, direction: -1 | 1) => void;
  removeSection: (id: string) => void;
  /** A copy of the section right after it, or the reason it cannot be. */
  duplicateSection: (id: string) => void;
  addSection: (spans: readonly number[], index?: number) => void;
  /** A canvas section, at the end or at `index`. */
  addCanvas: (index?: number) => void;
  /** Opens the properties (a sheet on a phone, the panel on a desktop). */
  showProperties: () => void;
  /** Every column a block could move to, for "Move to...". */
  columnChoices: (blockId: string) => ColumnChoice[];

  /** Selects an element; with `extend` it joins or leaves the selection (Shift-click). */
  selectElement: (id: string, extend?: boolean) => void;
  /** The selection as a whole (a marquee, the layers). */
  selectElements: (ids: readonly string[]) => void;
  selectAllIn: (sectionId: string) => void;
  /** Scrolls an element into view (picked in the layers). */
  revealElement: (id: string) => void;
  /** A new image, text, shape or embedded block on a canvas, selected once there. */
  addElement: (
    /** Null: a new canvas, made in the same step. */
    sectionId: string | null,
    spec:
      | {
          type: Exclude<ElementType, "block">;
          box?: Partial<ElementBox>;
          config?: Record<string, unknown>;
        }
      | {
          type: "block";
          block: EmbeddableBlockType;
          box?: Partial<ElementBox>;
        },
  ) => void;
  /**
   * An image from the library: on the canvas the selection is in (or the
   * last canvas), at `at` when given; without any canvas, an image block in
   * the flow, so the picture always lands somewhere.
   */
  placeImage: (
    source: ImageSource,
    options?: {
      sectionId?: string;
      at?: { x: number; y: number };
      size?: { width: number; height: number } | null;
    },
  ) => void;
  /**
   * Image files dropped or pasted: uploaded, then placed on `sectionId` at
   * `at` (the canvas the selection is in, or the last one, at its middle,
   * when not given; an image block when there is no canvas).
   */
  dropFiles: (
    files: readonly File[],
    sectionId?: string | null,
    at?: { x: number; y: number },
  ) => void;
  /** After a drag: every selected element moved by (dx, dy) canvas units. */
  moveElements: (ids: readonly string[], dx: number, dy: number) => void;
  /** A keyboard nudge, in nudge units (ten with Shift). */
  nudgeElements: (ids: readonly string[], dx: number, dy: number) => void;
  resizeElement: (id: string, box: ElementBox) => void;
  rotateElement: (id: string, degrees: number) => void;
  setElementOpacity: (id: string, opacity: number) => void;
  reorderElement: (id: string, to: ElementOrder) => void;
  duplicateElements: (ids: readonly string[]) => void;
  removeElements: (ids: readonly string[]) => void;
  copyElements: (ids: readonly string[]) => void;
  cutElements: (ids: readonly string[]) => void;
  /** Pastes into `sectionId`, the selection's canvas or the last one, at `at` or offset. */
  pasteElements: (sectionId?: string, at?: { x: number; y: number }) => void;
  /** Whether something has been copied. */
  canPaste: () => boolean;
  setElementsLocked: (ids: readonly string[], locked: boolean) => void;
  toggleElementHidden: (id: string) => void;
  /**
   * Aligns by what the elements draw: one alone to the canvas, several to
   * each other (locked ones hold their place and count). Aligning a text
   * or a heading to a side also aligns its words that way.
   */
  alignElements: (ids: readonly string[], how: Alignment) => void;
  distributeElements: (ids: readonly string[], axis: "x" | "y") => void;
  /** A box brought to its content's measured height, without an undo step of its own. */
  hugElement: (id: string, height: number) => void;
  /** An image's frame brought to its new picture's proportions, without an undo step of its own. */
  fitImage: (id: string, natural: { width: number; height: number }) => void;
  /** Tab and Shift+Tab: the next element of the canvas, selected and focused. */
  cycleElement: (id: string, direction: 1 | -1) => void;
};

export type ColumnChoice = {
  id: string;
  label: string;
  /** The spans of its section, and which of them this column is. */
  spans: number[];
  column: number;
  current: boolean;
  full: boolean;
};

export const StudioActionsContext = createContext<StudioActions | null>(null);

export function useStudioActions() {
  const actions = useContext(StudioActionsContext);
  if (!actions) throw new Error("useStudioActions outside the studio");
  return actions;
}
