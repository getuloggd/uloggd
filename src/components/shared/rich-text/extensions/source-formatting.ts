import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { Root, RootContent } from "hast";
import type { DialectName } from "@/shared/text/markdown/dialects";
import {
  readSource,
  type CodeBlockReading,
  type InlineLook,
  type LineLook,
  type SourceReading,
} from "@/shared/text/markdown/source-reading";
import { inlineLookClass, lineLookClass } from "../source-looks";
import { sourceText } from "./source-document";
import { emojiAttributes } from "./twemoji-decorations";

type Highlighter = typeof import("@/shared/text/markdown/highlight");

/**
 * The classes each look takes: the compact field's tables by default, the
 * long editor's own (`FULL_LOOKS`, on a larger type) where it passes them.
 */
export type LookTables = {
  inline: Record<InlineLook, string>;
  line: Record<LineLook, string>;
};

const COMPACT_LOOKS: LookTables = {
  inline: inlineLookClass,
  line: lineLookClass,
};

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

type Highlight = Pick<Highlighter, "codeLanguage" | "highlightCode">;

/**
 * The highlighted runs of the code blocks met lately, by highlighter, then
 * by language and code, as offsets into the code: a long text is drawn
 * again after each pause in the typing, and a block nobody typed in is not
 * highlighted again for it.
 */
const highlighted = new WeakMap<
  Highlight["highlightCode"],
  Map<string, HighlightRun[]>
>();
const HIGHLIGHTED_KEPT = 32;

/** The code's highlighting, as runs over the code itself. */
function codeRuns(value: string, language: string, highlight: Highlight) {
  let kept = highlighted.get(highlight.highlightCode);
  if (!kept) {
    kept = new Map();
    highlighted.set(highlight.highlightCode, kept);
  }
  const key = `${language}\n${value}`;
  const known = kept.get(key);
  if (known) {
    // The most recent last, so the oldest is the one to go.
    kept.delete(key);
    kept.set(key, known);
    return known;
  }
  const runs: HighlightRun[] = [];
  let offset = 0;
  const walk = (nodes: (Root | RootContent)[], classes: string[]) => {
    for (const node of nodes) {
      if (node.type === "text") {
        const from = offset;
        offset += node.value.length;
        if (classes.length)
          runs.push({ from, to: offset, className: classes.join(" ") });
      } else if (node.type === "element" || node.type === "root") {
        const own =
          node.type === "element" && Array.isArray(node.properties?.className)
            ? node.properties.className.map(String)
            : [];
        walk(node.children, [...classes, ...own]);
      }
    }
  };
  walk([highlight.highlightCode(value, language)], []);
  kept.set(key, runs);
  const oldest = kept.keys().next();
  if (kept.size > HIGHLIGHTED_KEPT && !oldest.done) kept.delete(oldest.value);
  return runs;
}

/**
 * A code block's highlighting, as runs over the text: the block's code
 * highlighted whole (a comment over several lines stays one), each run
 * cut at the line breaks and put where its line's code stands.
 */
export function highlightRuns(
  block: CodeBlockReading,
  highlight: Highlight,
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
  // The runs come in the code's order, so the line a run starts on only
  // moves forward.
  let first = 0;
  for (const run of codeRuns(value, block.language, highlight)) {
    while (first + 1 < starts.length && starts[first + 1] <= run.from)
      first += 1;
    // Cut at the line breaks, each piece placed on its line.
    for (
      let index = first;
      index < block.lines.length && starts[index] < run.to;
      index++
    ) {
      const line = block.lines[index];
      const lineFrom = starts[index];
      const lineTo = lineFrom + (line?.text.length ?? 0);
      const start = Math.max(run.from, lineFrom);
      const end = Math.min(run.to, lineTo);
      if (!line || end <= start) continue;
      runs.push({
        from: line.from + start - lineFrom,
        to: line.from + end - lineFrom,
        className: run.className,
      });
    }
  }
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
  highlight: Highlight | null,
  looks: LookTables = COMPACT_LOOKS,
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
    inline(from, to, { class: looks.inline[look], "data-look": look });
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
    const own = reading.lines.get(index);
    if (own?.size)
      decorations.push(
        Decoration.node(position, position + line.nodeSize, {
          // A look a table leaves empty adds no class.
          class: [...own]
            .map((look) => looks.line[look])
            .filter(Boolean)
            .join(" "),
          "data-looks": [...own].join(" "),
        }),
      );
    position += line.nodeSize;
  });
  return decorations;
}

type FormattingState = {
  /** The reading the decorations were drawn from. */
  reading: SourceReading;
  set: DecorationSet;
  /**
   * The text changed since `reading`: the decorations were moved with the
   * change, not drawn from the text, and a new reading is on its way.
   */
  stale: boolean;
  /** The plugin's reading of a document, made once and kept with it. */
  readDoc: (doc: PmNode) => SourceReading;
};

export const sourceFormattingKey = new PluginKey<FormattingState>(
  "sourceFormatting",
);

/**
 * The reading of the text as it is now, for a key or a command that acts on
 * it (Enter, a shortcut, a toolbar button, the people list's check): exact
 * even while the drawing waits, at the cost of reading the text then (once
 * for each version of it). Nothing that runs on every change or every
 * render may call it, or a long text is read on every key again: those
 * take `drawnReading`.
 */
export function sourceReadingOf(state: EditorState) {
  const value = sourceFormattingKey.getState(state);
  if (!value) return null;
  return value.stale ? value.readDoc(state.doc) : value.reading;
}

/**
 * The reading the field is drawn from, or null while a long text waits to
 * be read again: for what runs on every change or render (the toolbar's
 * pressed buttons), which keeps what it last showed rather than read.
 */
export function drawnReading(state: EditorState) {
  const value = sourceFormattingKey.getState(state);
  return value && !value.stale ? value.reading : null;
}

/** Whether a document position is inside code, as the page reads it. */
export function inSourceCode(state: EditorState, position: number) {
  const reading = sourceReadingOf(state);
  if (!reading) return false;
  const offset = state.doc.textBetween(0, position, "\n").length;
  return reading.code.some(([from, to]) => offset > from && offset < to);
}

const HIGHLIGHTER_LOADED = "sourceHighlighterLoaded";

/**
 * A transaction carrying this meta has the text read at once: the plugin's
 * own after a pause in the typing, and a text loaded from outside (a draft,
 * a revert), which nobody is typing in.
 */
export const SOURCE_REREAD = "sourceReread";

/** How long after the last change a long text is read again. */
export const REREAD_DELAY = 120;

/**
 * The length (UTF-16 units) above which a change is drawn by moving the
 * decorations with it and the text is read once the typing pauses. A
 * compact field almost never gets there; a review and a showcase do, where
 * one reading costs from 3 ms (5000 characters) to 15 ms (10000) on a
 * computer, and three to five times that on a phone.
 */
const DEFER_ABOVE = 2000;

/** The stored text's length: each line's node adds two edges, less a `\n`. */
const textLength = (doc: PmNode) => doc.content.size - doc.childCount - 1;

export type SourceFormattingOptions = {
  dialect: DialectName;
  /** The classes of each look; the compact field's tables by default. */
  looks?: LookTables;
  /** Above this length a change waits for a pause to be read (2000). */
  deferAbove?: number;
  /** The reading itself (`readSource`), for a test to count its calls. */
  read?: (text: string, dialect: DialectName) => SourceReading;
};

/**
 * The plugin: the text read again on each change and drawn from that
 * reading, and drawn again once the highlighter arrives for a block that
 * names a language.
 *
 * - Above `deferAbove`, and at any length while a keyboard composes a word
 *   (ProseMirror's `composition` meta), a change moves the decorations
 *   with it instead, and the plugin's view reads the text again once
 *   nothing has changed for `REREAD_DELAY` and no composition is open. A
 *   composing word is never drawn again under the keyboard.
 * - The view's timer is its own: a view made again (TipTap's editor moved
 *   to another place, as the full screen does) starts one for a reading
 *   still owed.
 */
export function sourceFormattingPlugin(
  dialect: DialectName,
  options: Omit<SourceFormattingOptions, "dialect"> = {},
) {
  const looks = options.looks ?? COMPACT_LOOKS;
  const deferAbove = options.deferAbove ?? DEFER_ABOVE;
  const read = options.read ?? readSource;
  const readings = new WeakMap<PmNode, SourceReading>();
  const readDoc = (doc: PmNode) => {
    let reading = readings.get(doc);
    if (!reading) {
      reading = read(sourceText(doc), dialect);
      readings.set(doc, reading);
    }
    return reading;
  };
  const draw = (doc: PmNode, reading = readDoc(doc)): FormattingState => ({
    reading,
    set: DecorationSet.create(
      doc,
      sourceDecorations(doc, reading, highlighter, looks),
    ),
    stale: false,
    readDoc,
  });
  const stale = (state: EditorState) =>
    Boolean(sourceFormattingKey.getState(state)?.stale);

  return new Plugin<FormattingState>({
    key: sourceFormattingKey,
    state: {
      init: (_, state) => draw(state.doc),
      apply(tr, value) {
        const now = tr.getMeta(SOURCE_REREAD) === true;
        if (tr.docChanged) {
          const composing = tr.getMeta("composition") !== undefined;
          if (!now && (composing || textLength(tr.doc) > deferAbove))
            return {
              ...value,
              set: value.set.map(tr.mapping, tr.doc),
              stale: true,
            };
          return draw(tr.doc);
        }
        if (now) return value.stale ? draw(tr.doc) : value;
        // The highlighter, now there, draws the reading already made; a
        // reading still owed is drawn with it when it comes.
        if (tr.getMeta(HIGHLIGHTER_LOADED) && !value.stale)
          return draw(tr.doc, value.reading);
        return value;
      },
    },
    props: {
      decorations: (state) => sourceFormattingKey.getState(state)?.set,
    },
    view: (editorView) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const stop = () => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
      };
      const rereadLater = (view: EditorView) => {
        stop();
        timer = setTimeout(() => {
          timer = null;
          if (view.isDestroyed || !stale(view.state)) return;
          // A word still being composed is the keyboard's: wait for it.
          if (view.composing) rereadLater(view);
          else view.dispatch(view.state.tr.setMeta(SOURCE_REREAD, true));
        }, REREAD_DELAY);
      };
      // Read from the drawn reading only: the exact one would read a long
      // text on every key until a block named a language.
      const highlightWhenNamed = (view: EditorView) => {
        if (highlighter) return;
        const reading = drawnReading(view.state);
        if (!reading?.codeBlocks.some((block) => block.language)) return;
        void loadHighlighter().then(() => {
          if (!view.isDestroyed)
            view.dispatch(view.state.tr.setMeta(HIGHLIGHTER_LOADED, true));
        });
      };
      if (stale(editorView.state)) rereadLater(editorView);
      highlightWhenNamed(editorView);
      return {
        update(view, previous) {
          // Each change starts the wait again; a text drawn meanwhile (cut
          // back under the length) ends it.
          if (!stale(view.state)) stop();
          else if (view.state.doc !== previous.doc || timer === null)
            rereadLater(view);
          highlightWhenNamed(view);
        },
        destroy: stop,
      };
    },
  });
}

/**
 * The source editors' live formatting (docs/architecture/rich-text.md,
 * section 3): decorations over the text as typed, so the markers stay and
 * what they hold looks as the page draws it. The text itself never
 * changes: a screen reader, the caret, copy and the stored text all see
 * the characters typed. The long editor passes its own `looks`.
 */
export const SourceFormatting = Extension.create<SourceFormattingOptions>({
  name: "sourceFormatting",

  addOptions() {
    return { dialect: "comment" };
  },

  addProseMirrorPlugins() {
    const { dialect, ...options } = this.options;
    return [sourceFormattingPlugin(dialect, options)];
  },
});
