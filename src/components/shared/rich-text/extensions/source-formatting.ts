import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { Root, RootContent } from "hast";
import type { DialectName } from "@/shared/text/markdown/dialects";
import {
  readSource,
  type CodeBlockReading,
  type SourceReading,
} from "@/shared/text/markdown/source-reading";
import { inlineLookClass, lineLookClass } from "../source-looks";
import { sourceText } from "./source-document";
import { emojiAttributes } from "./twemoji-decorations";

type Highlighter = typeof import("@/shared/text/markdown/highlight");

/**
 * The highlighter, once a code block named a language: loaded on demand,
 * as the page's `CodeBlock` loads it, and shared by every field.
 */
let highlighter: Highlighter | null = null;
let loadingHighlighter: Promise<Highlighter> | null = null;

function loadHighlighter() {
  loadingHighlighter ??= import("@/shared/text/markdown/highlight").then(
    (module) => (highlighter = module),
  );
  return loadingHighlighter;
}

/** A highlighted run of code: its offsets in the text and its classes. */
export type HighlightRun = { from: number; to: number; className: string };

/**
 * A code block's highlighting, as runs over the text: the block's code
 * highlighted whole (a comment over several lines stays one), each run
 * cut at the line breaks and put where its line's code stands.
 */
export function highlightRuns(
  block: CodeBlockReading,
  highlight: Pick<Highlighter, "codeLanguage" | "highlightCode">,
): HighlightRun[] {
  if (!block.language || !highlight.codeLanguage(block.language)) return [];
  if (!block.lines.length) return [];
  const value = block.lines.map((line) => line?.text ?? "").join("\n");
  const starts: number[] = [];
  let at = 0;
  for (const line of block.lines) {
    starts.push(at);
    at += (line?.text.length ?? 0) + 1;
  }
  const runs: HighlightRun[] = [];
  let offset = 0;
  const walk = (nodes: (Root | RootContent)[], classes: string[]) => {
    for (const node of nodes) {
      if (node.type === "text") {
        const from = offset;
        offset += node.value.length;
        if (!classes.length) continue;
        // Cut at the line breaks, each piece placed on its line.
        for (let index = 0; index < block.lines.length; index++) {
          const line = block.lines[index];
          const lineFrom = starts[index];
          const lineTo = lineFrom + (line?.text.length ?? 0);
          const start = Math.max(from, lineFrom);
          const end = Math.min(offset, lineTo);
          if (!line || end <= start) continue;
          runs.push({
            from: line.from + start - lineFrom,
            to: line.from + end - lineFrom,
            className: classes.join(" "),
          });
        }
      } else if (node.type === "element" || node.type === "root") {
        const own =
          node.type === "element" && Array.isArray(node.properties?.className)
            ? node.properties.className.map(String)
            : [];
        walk(node.children, [...classes, ...own]);
      }
    }
  };
  walk([highlight.highlightCode(value, block.language)], []);
  return runs;
}

/**
 * The decorations of a reading over its document: each look on its
 * characters (a run over several lines cut at each line), each line's look
 * on its line, the emoji drawn as Twemoji, and code highlighted once the
 * highlighter is there.
 */
export function sourceDecorations(
  doc: PmNode,
  reading: SourceReading,
  highlight: Pick<Highlighter, "codeLanguage" | "highlightCode"> | null,
) {
  const { lineStarts, text } = reading;
  const decorations: Decoration[] = [];
  const lineEnd = (line: number) =>
    line + 1 < lineStarts.length ? lineStarts[line + 1] - 1 : text.length;
  // The document position of a text offset: the line's node edges before.
  const at = (offset: number, line: number) => offset + line + 1;
  const lineOf = (offset: number) => {
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (lineStarts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const inline = (
    from: number,
    to: number,
    attributes: Record<string, string>,
  ) => {
    for (
      let line = lineOf(from);
      line <= lineOf(Math.max(from, to - 1));
      line++
    ) {
      const start = Math.max(from, lineStarts[line]);
      const end = Math.min(to, lineEnd(line));
      if (end > start)
        decorations.push(
          Decoration.inline(at(start, line), at(end, line), attributes),
        );
    }
  };

  for (const { from, to, look } of reading.marks)
    inline(from, to, { class: inlineLookClass[look], "data-look": look });
  // ProseMirror draws the looks on one run of characters as one span, their
  // classes together: the emoji's transparent glyph must win over a look's
  // colour (an emoji in a link's words).
  for (const { from, to, src } of reading.emoji) {
    const attributes = emojiAttributes(src);
    if (attributes)
      inline(from, to, {
        ...attributes,
        class: `${attributes.class} text-transparent!`,
      });
  }
  if (highlight)
    for (const block of reading.codeBlocks)
      for (const run of highlightRuns(block, highlight))
        inline(run.from, run.to, { class: run.className });

  // Each line's looks, on its node.
  let position = 0;
  doc.forEach((line, _offset, index) => {
    const looks = reading.lines.get(index);
    if (looks?.size)
      decorations.push(
        Decoration.node(position, position + line.nodeSize, {
          class: [...looks].map((look) => lineLookClass[look]).join(" "),
          "data-looks": [...looks].join(" "),
        }),
      );
    position += line.nodeSize;
  });
  return decorations;
}

type FormattingState = { reading: SourceReading; set: DecorationSet };

export const sourceFormattingKey = new PluginKey<FormattingState>(
  "sourceFormatting",
);

/** The reading the field's decorations were drawn from. */
export function sourceReadingOf(state: EditorState) {
  return sourceFormattingKey.getState(state)?.reading ?? null;
}

/** Whether a document position is inside code, as the page reads it. */
export function inSourceCode(state: EditorState, position: number) {
  const reading = sourceReadingOf(state);
  if (!reading) return false;
  const offset = state.doc.textBetween(0, position, "\n").length;
  return reading.code.some(([from, to]) => offset > from && offset < to);
}

const HIGHLIGHTER_LOADED = "sourceHighlighterLoaded";

function draw(doc: PmNode, dialect: DialectName): FormattingState {
  const reading = readSource(sourceText(doc), dialect);
  return {
    reading,
    set: DecorationSet.create(
      doc,
      sourceDecorations(doc, reading, highlighter),
    ),
  };
}

/**
 * The plugin: the whole text read again on each change (a field holds a
 * few hundred characters, a note a thousand), and drawn again once the
 * highlighter arrives for a block that names a language.
 */
export function sourceFormattingPlugin(dialect: DialectName) {
  return new Plugin<FormattingState>({
    key: sourceFormattingKey,
    state: {
      init: (_, state) => draw(state.doc, dialect),
      apply(tr, value) {
        if (!tr.docChanged && !tr.getMeta(HIGHLIGHTER_LOADED)) return value;
        return draw(tr.doc, dialect);
      },
    },
    props: {
      decorations: (state) => sourceFormattingKey.getState(state)?.set,
    },
    view: (editorView) => {
      const highlightWhenNamed = (view: EditorView) => {
        if (highlighter) return;
        const reading = sourceReadingOf(view.state);
        if (!reading?.codeBlocks.some((block) => block.language)) return;
        void loadHighlighter().then(() => {
          if (!view.isDestroyed)
            view.dispatch(view.state.tr.setMeta(HIGHLIGHTER_LOADED, true));
        });
      };
      highlightWhenNamed(editorView);
      return { update: highlightWhenNamed };
    },
  });
}

/**
 * The compact field's live formatting (docs/architecture/rich-text.md,
 * section 3): decorations over the text as typed, so the markers stay and
 * what they hold looks as the page draws it. The text itself never
 * changes: a screen reader, the caret, copy and the stored text all see
 * the characters typed.
 */
export const SourceFormatting = Extension.create<{ dialect: DialectName }>({
  name: "sourceFormatting",

  addOptions() {
    return { dialect: "comment" };
  },

  addProseMirrorPlugins() {
    return [sourceFormattingPlugin(this.options.dialect)];
  },
});
