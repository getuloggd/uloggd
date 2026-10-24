import { Extension } from "@tiptap/core";
import {
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import type { DialectName } from "@/shared/text/markdown/dialects";
import {
  writesFormat,
  type SpanFormat,
} from "@/shared/text/markdown/source-reading";
import { offsetOf, positionOf } from "./source-document";
import { sourceReadingOf } from "./source-formatting";

/** What each format is written with. */
const MARKERS: Record<SpanFormat, string> = {
  strong: "**",
  emphasis: "*",
  strike: "~~",
  code: "`",
  spoiler: "||",
};

/** The backticks that hold `text` as code: one more than its longest run. */
function codeFence(text: string) {
  const longest = Math.max(
    0,
    ...Array.from(text.matchAll(/`+/g), ([run]) => run.length),
  );
  const ticks = "`".repeat(longest + 1);
  // A span that starts or ends with a backtick needs a space inside.
  const pad = /^`|`$/.test(text) ? " " : "";
  return { open: `${ticks}${pad}`, close: `${pad}${ticks}` };
}

/**
 * A shortcut's change, as Discord makes it (docs/architecture/rich-text.md,
 * section 3): the format's markers written into the text, or taken out.
 *
 * - A selection that is a formatted run's words (or the run, markers and
 *   all) loses its markers; any other selection is wrapped, without the
 *   spaces at its edges (`** x**` is not bold).
 * - With nothing selected, a caret at the end of a run's words steps out
 *   past its closing marker (bold on, type, bold off, type); a caret in an
 *   empty pair (`**|**`) takes the pair away; anywhere else an empty pair
 *   is written with the caret inside it.
 *
 * Runs are found as the page reads them (`readSource`), so `**` inside code
 * or a lone `*` is never taken for a marker. Null when nothing changes.
 */
export function toggleFormat(
  state: EditorState,
  format: SpanFormat,
): Transaction | null {
  const reading = sourceReadingOf(state);
  if (!reading) return null;
  const { text } = reading;
  const { doc, selection } = state;
  const from = offsetOf(doc, selection.from);
  const to = offsetOf(doc, selection.to);
  const runs = reading.spans.filter((span) => span.format === format);
  const tr = state.tr;
  const select = (anchor: number, head = anchor) =>
    tr.setSelection(
      TextSelection.create(
        tr.doc,
        positionOf(tr.doc, anchor),
        positionOf(tr.doc, head),
      ),
    );
  const remove = (start: number, end: number) =>
    tr.delete(positionOf(tr.doc, start), positionOf(tr.doc, end));
  const write = (at: number, marker: string) =>
    tr.insertText(marker, positionOf(tr.doc, at));

  if (selection.empty) {
    const ending = runs.find(
      (run) => from === run.innerTo && run.innerTo > run.innerFrom,
    );
    if (ending) return select(ending.to);
    const marker = MARKERS[format];
    const size = marker.length;
    const pair =
      text.slice(from - size, from) === marker &&
      text.slice(from, from + size) === marker &&
      text[from - size - 1] !== marker[0] &&
      text[from + size] !== marker[0];
    if (pair) {
      remove(from - size, from + size);
      return select(from - size);
    }
    write(from, marker + marker);
    return select(from + size);
  }

  const exact = runs.find(
    (run) =>
      (from === run.innerFrom && to === run.innerTo) ||
      (from === run.from && to === run.to),
  );
  if (exact) {
    // The closing marker first, so the opening one's offsets still hold.
    remove(exact.innerTo, exact.to);
    remove(exact.from, exact.innerFrom);
    const length = exact.innerTo - exact.innerFrom;
    return select(exact.from, exact.from + length);
  }

  // The words selected, without the spaces around them.
  let start = from;
  let end = to;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (start === end) {
    start = from;
    end = to;
  }
  const { open, close } =
    format === "code"
      ? codeFence(text.slice(start, end))
      : { open: MARKERS[format], close: MARKERS[format] };
  write(end, close);
  write(start, open);
  return select(start + open.length, end + open.length);
}

/**
 * The format shortcuts of the compact field: Ctrl/Cmd+B bold, +I italic,
 * +E inline code, +Shift+X strikethrough, each where the dialect's page
 * draws it. Bold and italic are taken even where they do nothing, so the
 * browser never formats the editable itself.
 */
export const SourceShortcuts = Extension.create<{ dialect: DialectName }>({
  name: "sourceShortcuts",

  addOptions() {
    return { dialect: "comment" };
  },

  addKeyboardShortcuts() {
    const { dialect } = this.options;
    const run = (format: SpanFormat, always: boolean) => () => {
      if (!writesFormat(dialect, format)) return always;
      const tr = toggleFormat(this.editor.state, format);
      if (tr) this.editor.view.dispatch(tr.scrollIntoView());
      return true;
    };
    return {
      "Mod-b": run("strong", true),
      "Mod-i": run("emphasis", true),
      "Mod-e": run("code", false),
      "Mod-Shift-x": run("strike", false),
    };
  },
});
