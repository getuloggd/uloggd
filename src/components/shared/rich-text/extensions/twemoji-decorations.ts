import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { findEmoji } from "@/shared/text/emoji-match";
import { cssUrl } from "@/shared/utils/css-url";

/** An emoji in the document: its characters' range and its Twemoji image. */
export type EmojiRange = { from: number; to: number; src: string };

/**
 * The emoji in one textblock that starts at `pos`. Code keeps its
 * characters, a code block and inline code alike, as on the page
 * (`rehypeEmoji` leaves `code` and `pre` alone).
 */
export function textblockEmoji(block: PmNode, pos: number): EmojiRange[] {
  if (block.type.spec.code) return [];
  const found: EmojiRange[] = [];
  block.forEach((child, offset) => {
    if (!child.isText || child.marks.some((mark) => mark.type.spec.code))
      return;
    const start = pos + 1 + offset;
    for (const match of findEmoji(child.text ?? "")) {
      const from = start + match.offset;
      found.push({ from, to: from + match.raw.length, src: match.src });
    }
  });
  return found;
}

/** Every emoji the document holds. */
export function documentEmoji(doc: PmNode): EmojiRange[] {
  const found: EmojiRange[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    found.push(...textblockEmoji(node, pos));
    return false;
  });
  return found;
}

/**
 * The textblocks a transaction touched, in its new document: each step's
 * changed range carried through the steps after it, widened by one so a
 * join or a split between two blocks reaches both.
 */
export function changedTextblocks(tr: Transaction) {
  const doc = tr.doc;
  const blocks = new Map<number, PmNode>();
  tr.mapping.maps.forEach((map, index) => {
    const after = tr.mapping.slice(index + 1);
    map.forEach((_oldFrom, _oldTo, newFrom, newTo) => {
      const from = Math.max(0, after.map(newFrom, -1) - 1);
      const to = Math.min(doc.content.size, after.map(newTo, 1) + 1);
      doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isTextblock) return true;
        blocks.set(pos, node);
        return false;
      });
    });
  });
  return [...blocks].map(([pos, node]) => ({ pos, node }));
}

/**
 * How an emoji is drawn while it is edited: its characters stay in the text
 * (so the caret, selection, IME and copy see what is stored) in a
 * transparent colour, with the Twemoji image behind them, the size of the
 * text as `img.twemoji` is on the page. The caret keeps the text's colour,
 * and a selection over the emoji is tinted rather than filled, so the
 * image still shows through it.
 */
const EMOJI_CLASS =
  "bg-(image:--twemoji) bg-size-[1em] bg-center bg-no-repeat text-transparent caret-fg selection:bg-brand/30";

export function emojiAttributes(src: string) {
  const image = cssUrl(src);
  return image
    ? { class: EMOJI_CLASS, style: `--twemoji: ${image}`, "data-twemoji": "" }
    : null;
}

function decorations(ranges: EmojiRange[]) {
  return ranges.flatMap(({ from, to, src }) => {
    const attributes = emojiAttributes(src);
    return attributes ? [Decoration.inline(from, to, attributes)] : [];
  });
}

export const twemojiDecorationsKey = new PluginKey<DecorationSet>(
  "twemojiDecorations",
);

/**
 * The plugin: the whole document is read once, then only the textblocks
 * each change touched, so typing costs the block being typed in.
 */
export function twemojiDecorationsPlugin() {
  return new Plugin<DecorationSet>({
    key: twemojiDecorationsKey,
    state: {
      init: (_, state) =>
        DecorationSet.create(state.doc, decorations(documentEmoji(state.doc))),
      apply(tr, set) {
        if (!tr.docChanged) return set;
        let next = set.map(tr.mapping, tr.doc);
        for (const { pos, node } of changedTextblocks(tr)) {
          next = next.remove(next.find(pos, pos + node.nodeSize));
          next = next.add(tr.doc, decorations(textblockEmoji(node, pos)));
        }
        return next;
      },
    },
    props: {
      decorations(state) {
        return twemojiDecorationsKey.getState(state);
      },
    },
  });
}

/**
 * Twemoji in the editor (docs/architecture/rich-text.md, section 4), as
 * decorations rather than node views, so an emoji stays text: the page-wide
 * pass (`twemoji-manager.tsx`) skips anything under `[contenteditable]`,
 * and swapping the editor's text for images there corrupted CodeMirror's
 * document once. Not part of the schema: an editor adds it to
 * `extensionsFor(dialect)`.
 */
export const TwemojiDecorations = Extension.create({
  name: "twemojiDecorations",

  addProseMirrorPlugins() {
    return [twemojiDecorationsPlugin()];
  },
});
