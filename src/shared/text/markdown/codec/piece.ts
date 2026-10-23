import type { DialectName } from "../dialects";
import type { RichNode } from "./document";
import { mapTree, Unmappable } from "./from-tree";
import {
  readText,
  sanitized,
  treeKey,
  type HastNode,
  type Reading,
} from "./reading";

/**
 * One piece of a text (one or more whole blocks) read and mapped, and the
 * tree the page draws for it. Internal to the codec.
 */
export type Piece = {
  reading: Reading;
  /** The page's tree for the piece, sanitized. */
  drawn: HastNode;
  /** The piece as the editor's blocks, or null when it must stay source. */
  blocks: RichNode[] | null;
};

export function readPiece(
  text: string,
  dialect: DialectName,
  groupPrefix: string,
): Piece {
  const reading = readText(text, dialect);
  const drawn = sanitized(reading.tree, dialect);
  // The mapper never trusts what the page itself would drop: a piece the
  // sanitizer changes stays as its source.
  if (treeKey(reading.tree, "drop") !== treeKey(drawn, "drop"))
    return { reading, drawn, blocks: null };
  try {
    return {
      reading,
      drawn,
      blocks: mapTree(reading.tree, {
        dialect,
        processed: reading.processed,
        groupPrefix,
      }),
    };
  } catch (error) {
    if (error instanceof Unmappable) return { reading, drawn, blocks: null };
    throw error;
  }
}

/** The page's tree for a text, as a comparable string. */
export function drawnKey(text: string, dialect: DialectName) {
  return treeKey(sanitized(readText(text, dialect).tree, dialect));
}
