"use client";

import { createContext, useContext } from "react";
import type { BlockType } from "@/features/profile/layout/layout-blocks";
import type { ImageSource } from "@/features/profile/layout/profile-layout";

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
  /** Opens the properties (a sheet on a phone, the panel on a desktop). */
  showProperties: () => void;
  /** Every column a block could move to, for "Move to...". */
  columnChoices: (blockId: string) => ColumnChoice[];
  /**
   * An image from the library, as an image block where a click on the
   * palette puts one.
   */
  placeImage: (source: ImageSource) => void;
  /** Image files dropped or pasted: uploaded, then each placed as an image block. */
  dropFiles: (files: readonly File[]) => void;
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
