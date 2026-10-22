import type { DialectName } from "../dialects";
import { canonical } from "./canonical";
import type { RichNode } from "./document";
import { normalizeDocument } from "./normalize";

/**
 * What a document means, as the key the reading of a written text is
 * checked against (docs/architecture/rich-text.md, section 2, (c) and (d)):
 * its written form (`normalize.ts`), compared without spoiler groups or a
 * picture's form. Internal to the codec.
 */
export function meaningKey(blocks: readonly RichNode[], dialect: DialectName) {
  return canonical(normalizeDocument(blocks, dialect), "ignore");
}

/**
 * The texts of a document's source atoms. A written text is read with these
 * kept as source atoms wherever a piece of it is exactly one of them: a
 * piece kept as source because its fresh writing would draw differently, or
 * because it holds a reference, means the same written back byte for byte,
 * though read alone it could map to nodes (or, for a reference, to text).
 */
export function sourcesOf(
  blocks: readonly RichNode[],
  found = new Set<string>(),
) {
  for (const block of blocks) {
    if (block.type === "sourceBlock")
      found.add(String(block.attrs?.source ?? ""));
    if (block.content) sourcesOf(block.content, found);
  }
  return found;
}
