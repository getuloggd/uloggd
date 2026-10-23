import type { Node } from "@tiptap/pm/model";
import { Selection, TextSelection } from "@tiptap/pm/state";

/** Any other atom (a picture, a game): a character no text is made of. */
const OBJECT = String.fromCharCode(0xfffc);

/** How an atom reads in the text: a mention as its name, a source as its. */
function leafText(node: Node) {
  if (node.type.name === "mention") return `@${node.attrs.username ?? ""}`;
  if (node.type.name === "hardBreak") return "\n";
  if (typeof node.attrs.source === "string") return node.attrs.source;
  return OBJECT;
}

/** What a document shows up to a position, a line per block. */
const shown = (doc: Node, to: number) => doc.textBetween(0, to, "\n", leafText);

/**
 * Where a caret at `offset` in the stored text stands in the editor's
 * document, for the handover from the plain field to the editor
 * (`CompactField`). The stored text before the caret is walked beside what
 * the document shows: a character the document shows next is passed in
 * both, anything else (`**`, a backslash, a second newline) is markup and
 * is passed in the text alone. The caret goes after as much shown text, so
 * a caret after `**an` lands after "an". At either end it is the
 * document's own start or end.
 */
export function selectionForOffset(
  doc: Node,
  text: string,
  offset: number,
): Selection {
  if (offset <= 0) return Selection.atStart(doc);
  if (offset >= text.length) return Selection.atEnd(doc);
  const visible = shown(doc, doc.content.size);
  let matched = 0;
  for (let index = 0; index < offset; index += 1)
    if (visible[matched] === text[index]) matched += 1;
  // The first position with that much shown text before it.
  let low = 0;
  let high = doc.content.size;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (shown(doc, middle).length < matched) low = middle + 1;
    else high = middle;
  }
  return TextSelection.near(doc.resolve(low));
}
