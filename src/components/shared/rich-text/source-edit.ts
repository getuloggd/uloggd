import {
  parseMarkdown,
  type RichNode,
} from "@/shared/text/markdown/codec/markdown-codec";
import type { DialectName } from "@/shared/text/markdown/dialects";

const SOURCE_NODES = new Set(["sourceBlock", "sourceInline"]);

/** Whether a parsed piece still holds source the dialect cannot show. */
function holdsSource(nodes: readonly RichNode[]): boolean {
  return nodes.some(
    (node) => SOURCE_NODES.has(node.type) || holdsSource(node.content ?? []),
  );
}

/**
 * What an edited source becomes (docs/architecture/rich-text.md, section
 * 2, "Source atom contract"): read again as the dialect reads it, the
 * nodes it now makes when every part of it fits the editor, or the source
 * kept as an atom when any part still does not. Empty, the atom goes.
 */
export function editedSource(
  source: string,
  dialect: DialectName,
):
  | { kind: "remove" }
  | { kind: "keep" }
  | { kind: "replace"; nodes: RichNode[] } {
  if (!source.trim()) return { kind: "remove" };
  const { content } = parseMarkdown(source, dialect, { ids: false });
  return holdsSource(content)
    ? { kind: "keep" }
    : { kind: "replace", nodes: content };
}
