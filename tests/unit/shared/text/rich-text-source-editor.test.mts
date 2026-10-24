import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { Fragment, Slice, type Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection, type Plugin } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import {
  compactKeymapPlugin,
  type CompactKeymapOptions,
} from "@/components/shared/rich-text/extensions/compact-keymap";
import {
  offsetOf,
  positionOf,
  sourceDocument,
  sourceJSON,
  sourceSlice,
  sourceText,
} from "@/components/shared/rich-text/extensions/source-document";
import {
  highlightRuns,
  sourceDecorations,
  sourceFormattingKey,
  sourceFormattingPlugin,
} from "@/components/shared/rich-text/extensions/source-formatting";
import {
  pastedText,
  sourceInputPlugin,
} from "@/components/shared/rich-text/extensions/source-input";
import { toggleFormat } from "@/components/shared/rich-text/extensions/source-shortcuts";
import { inlineLookClass } from "@/components/shared/rich-text/source-looks";
import {
  DIALECTS,
  measureText,
  type DialectName,
} from "@/shared/text/markdown/dialects";
import { codeLanguage, highlightCode } from "@/shared/text/markdown/highlight";
import type { SpanFormat } from "@/shared/text/markdown/source-reading";
import { RICH_TEXT_CORPUS } from "./markdown/corpus.mts";

/**
 * The compact field as a source editor (docs/architecture/rich-text.md,
 * section 3, the owner's decision of 2026-10-24): what is typed is what is
 * stored, markers included; the formatting is decorations over those very
 * characters; Ctrl+B, I and E write and take away markers; Enter follows
 * the dialect's policy, continuing a list.
 */

const schemas = new Map<boolean, Schema>();
const schemaFor = (dialect: DialectName) => {
  const { multiline } = DIALECTS[dialect];
  let schema = schemas.get(multiline);
  if (!schema) {
    schema = getSchema(sourceDocument(multiline));
    schemas.set(multiline, schema);
  }
  return schema;
};

function start(
  dialect: DialectName,
  text = "",
  extra: Plugin[] = [],
): EditorState {
  const schema = schemaFor(dialect);
  return EditorState.create({
    schema,
    doc: schema.nodeFromJSON(sourceJSON(text)),
    plugins: [sourceFormattingPlugin(dialect), ...extra],
  });
}

/** Typing, key by key: a character inserted, a line break a new line. */
function type(state: EditorState, text: string) {
  let next = state;
  for (const character of text) {
    const tr =
      character === "\n"
        ? next.tr.split(next.selection.from)
        : next.tr.insertText(character);
    next = next.apply(tr);
  }
  return next;
}

const atEnd = (state: EditorState) =>
  state.apply(
    state.tr.setSelection(
      TextSelection.create(state.doc, state.doc.content.size - 1),
    ),
  );

const select = (state: EditorState, from: number, to = from) =>
  state.apply(
    state.tr.setSelection(
      TextSelection.create(
        state.doc,
        positionOf(state.doc, from),
        positionOf(state.doc, to),
      ),
    ),
  );

/** The caret or selection, as offsets into the text. */
const caret = (state: EditorState) => [
  offsetOf(state.doc, state.selection.from),
  offsetOf(state.doc, state.selection.to),
];

test("what is typed is what is stored, markers and all, for every text of the corpus", () => {
  const dialects = new Set<DialectName>([
    "comment",
    "caption",
    "bio",
    "thought",
  ]);
  let checked = 0;
  for (const entry of RICH_TEXT_CORPUS) {
    const dialect: DialectName = dialects.has(entry.dialect as DialectName)
      ? (entry.dialect as DialectName)
      : "note";
    const text = DIALECTS[dialect].multiline
      ? entry.text.replace(/\r\n?/g, "\n")
      : pastedText(entry.text, false);
    const state = type(start(dialect), text);
    assert.equal(sourceText(state.doc), text, `${entry.from}: ${entry.text}`);
    // And the decorations never fall outside the text.
    const set = sourceFormattingKey.getState(state)?.set;
    for (const decoration of set?.find() ?? [])
      assert.ok(decoration.to <= state.doc.content.size, entry.text);
    checked += 1;
  }
  assert.ok(checked > 100, `only ${checked} texts`);
});

test("a loaded text is the document's lines, and offsets map both ways", () => {
  const text = "um\n\n**dois**\ntrês";
  const state = start("comment", text);
  assert.equal(sourceText(state.doc), text);
  assert.equal(state.doc.childCount, 4);
  for (let offset = 0; offset <= text.length; offset++)
    assert.equal(
      offsetOf(state.doc, positionOf(state.doc, offset)),
      offset,
      String(offset),
    );
  // The caret carried from the plain field lands at the same character.
  assert.equal(
    state.doc.textBetween(0, positionOf(state.doc, 8), "\n"),
    "um\n\n**do",
  );
});

test("the decorations sit on the very characters the reading names, line by line", () => {
  const text = "a **b**\n||c\nd||";
  const state = start("comment", text);
  const set = sourceFormattingKey.getState(state)!.set;
  const inline = set
    .find()
    .filter(
      (decoration) =>
        (decoration as unknown as { type: { attrs?: Record<string, string> } })
          .type.attrs?.["data-look"],
    )
    .map((decoration) => ({
      text: state.doc.textBetween(decoration.from, decoration.to),
      look: (
        decoration as unknown as { type: { attrs: Record<string, string> } }
      ).type.attrs["data-look"],
    }));
  assert.deepEqual(
    inline.map(({ text: chars, look }) => `${look}:${chars}`).sort(),
    [
      "marker:**",
      "marker:**",
      "strong:b",
      "spoilerOpen:||",
      // A spoiler over two lines is cut at the line break, a piece a line.
      "spoiler:c",
      "spoiler:d",
      "spoilerClose:||",
    ].sort(),
  );
  // Each look's classes, from the looks' table.
  const strong = set
    .find()
    .find(
      (decoration) =>
        state.doc.textBetween(decoration.from, decoration.to) === "b",
    );
  assert.equal(
    (strong as unknown as { type: { attrs: Record<string, string> } }).type
      .attrs.class,
    inlineLookClass.strong,
  );
});

test("a code block's lines take its look, and its code is highlighted where it stands", () => {
  const text = "```ts\nconst a = 1;\n```";
  const state = start("comment", text);
  const lines = sourceFormattingKey
    .getState(state)!
    .set.find()
    .filter(
      (decoration) =>
        (decoration as unknown as { type: { attrs?: Record<string, string> } })
          .type.attrs?.["data-looks"],
    )
    .map(
      (decoration) =>
        (decoration as unknown as { type: { attrs: Record<string, string> } })
          .type.attrs["data-looks"],
    );
  assert.deepEqual(lines, ["code codeStart", "code", "code codeEnd"]);
  const reading = sourceFormattingKey.getState(state)!.reading;
  const runs = highlightRuns(reading.codeBlocks[0], {
    codeLanguage,
    highlightCode,
  });
  const keyword = runs.find((run) => run.className.includes("hljs-keyword"));
  assert.ok(keyword);
  assert.equal(text.slice(keyword.from, keyword.to), "const");
  // Drawn as decorations once the highlighter is there.
  const decorations = sourceDecorations(state.doc, reading, {
    codeLanguage,
    highlightCode,
  });
  assert.ok(
    decorations.some(
      (decoration) =>
        (
          decoration as unknown as { type: { attrs?: Record<string, string> } }
        ).type.attrs?.class?.includes("hljs-keyword") &&
        state.doc.textBetween(decoration.from, decoration.to) === "const",
    ),
  );
  // A language the highlighter does not know stays plain.
  const plain = start("comment", "```foo\nconst a\n```");
  assert.deepEqual(
    highlightRuns(sourceFormattingKey.getState(plain)!.reading.codeBlocks[0], {
      codeLanguage,
      highlightCode,
    }),
    [],
  );
});

/** A shortcut pressed: the change it makes, applied. */
function press(state: EditorState, format: SpanFormat) {
  const tr = toggleFormat(state, format);
  assert.ok(tr, `${format} changes nothing`);
  return state.apply(tr);
}

test("Ctrl+B wraps the selected words in ** and takes them away again", () => {
  let state = select(start("comment", "um dois três"), 3, 7);
  state = press(state, "strong");
  assert.equal(sourceText(state.doc), "um **dois** três");
  assert.deepEqual(caret(state), [5, 9]);
  state = press(state, "strong");
  assert.equal(sourceText(state.doc), "um dois três");
  assert.deepEqual(caret(state), [3, 7]);
  // The run selected markers and all is unwrapped too.
  state = press(select(start("comment", "**x** y"), 0, 5), "strong");
  assert.equal(sourceText(state.doc), "x y");
  // The spaces at a selection's edges stay outside the markers.
  state = press(select(start("comment", "a b c"), 1, 4), "strong");
  assert.equal(sourceText(state.doc), "a **b** c");
});

test("italic, code and strike wrap with their own markers", () => {
  let state = press(select(start("comment", "leve"), 0, 4), "emphasis");
  assert.equal(sourceText(state.doc), "*leve*");
  state = press(state, "emphasis");
  assert.equal(sourceText(state.doc), "leve");
  state = press(select(start("comment", "x = 1"), 0, 5), "code");
  assert.equal(sourceText(state.doc), "`x = 1`");
  state = press(state, "code");
  assert.equal(sourceText(state.doc), "x = 1");
  // Code holding backticks gets a longer run around it.
  state = press(select(start("comment", "a`b"), 0, 3), "code");
  assert.equal(sourceText(state.doc), "``a`b``");
  state = press(select(start("note", "riscado"), 0, 7), "strike");
  assert.equal(sourceText(state.doc), "~~riscado~~");
  // Bold inside italic is italic's words, not its run.
  state = press(select(start("comment", "**forte**"), 2, 7), "emphasis");
  assert.equal(sourceText(state.doc), "***forte***");
});

test("with nothing selected, bold opens a pair, steps out of it, or takes an empty one away", () => {
  let state = atEnd(start("thought", ""));
  state = press(state, "strong");
  assert.equal(sourceText(state.doc), "****");
  assert.deepEqual(caret(state), [2, 2]);
  // Pressed again at once: the empty pair goes.
  assert.equal(sourceText(press(state, "strong").doc), "");
  state = type(state, "oi");
  assert.equal(sourceText(state.doc), "**oi**");
  // At the end of the bold words: out past the closing marker, to type on.
  state = press(state, "strong");
  assert.deepEqual(caret(state), [6, 6]);
  state = type(state, " tchau");
  assert.equal(sourceText(state.doc), "**oi** tchau");
  // `**` in code is no marker: the caret does not step out of code.
  const code = atEnd(start("comment", "`**x`"));
  assert.notEqual(sourceText(press(code, "strong").doc), "`**x`");
});

/** Enter pressed through the compact keymap. */
function enter(
  state: EditorState,
  init: Partial<KeyboardEvent> = {},
  options: Partial<CompactKeymapOptions> = {},
) {
  let next = state;
  let sent = 0;
  const plugin = compactKeymapPlugin({
    policy: "send",
    suggesting: () => false,
    canSend: () => true,
    send: () => {
      sent += 1;
    },
    finePointer: () => true,
    ...options,
  });
  const view = {
    get state() {
      return next;
    },
    composing: false,
    dispatch(tr: Parameters<EditorState["apply"]>[0]) {
      next = next.apply(tr);
    },
  };
  const taken = plugin.props.handleKeyDown?.call(
    plugin,
    view as never,
    {
      key: "Enter",
      keyCode: 13,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      isComposing: false,
      ...init,
    } as KeyboardEvent,
  );
  return { state: next, sent, taken };
}

test("Enter sends a comment from a computer; Shift+Enter is a new line of the text", () => {
  const state = atEnd(start("comment", "primeira"));
  assert.equal(enter(state).sent, 1);
  const broken = enter(state, { shiftKey: true });
  assert.equal(broken.sent, 0);
  assert.equal(
    sourceText(type(broken.state, "segunda").doc),
    "primeira\nsegunda",
  );
  // Under a finger Enter is the new line.
  const finger = enter(state, {}, { finePointer: () => false });
  assert.equal(finger.sent, 0);
  assert.equal(sourceText(finger.state.doc), "primeira\n");
});

test("Enter in a list writes the next item's marker, and in an empty item ends the list", () => {
  let state = atEnd(start("comment", "- um"));
  let pressed = enter(state);
  assert.equal(pressed.sent, 0);
  assert.equal(sourceText(pressed.state.doc), "- um\n- ");
  state = type(pressed.state, "dois");
  assert.equal(sourceText(state.doc), "- um\n- dois");
  pressed = enter(state);
  pressed = enter(pressed.state);
  assert.equal(sourceText(pressed.state.doc), "- um\n- dois\n");
  // Numbered items count on, in a quote's list too (a note).
  pressed = enter(atEnd(start("comment", "1. um")));
  assert.equal(sourceText(pressed.state.doc), "1. um\n2. ");
  pressed = enter(atEnd(start("note", "> - [x] feito")));
  assert.equal(sourceText(pressed.state.doc), "> - [x] feito\n> - [ ] ");
});

test("Enter in an open code block adds a line of code; after the closing fence it sends", () => {
  const open = enter(atEnd(start("comment", "```js")));
  assert.equal(open.sent, 0);
  assert.equal(sourceText(open.state.doc), "```js\n");
  const closed = enter(atEnd(start("comment", "```\nx\n```")));
  assert.equal(closed.sent, 1);
});

test("a one-line field submits on Enter and never splits its line", () => {
  const state = atEnd(start("thought", "jogando"));
  assert.equal(enter(state, {}, { policy: "submit" }).sent, 1);
  const shifted = enter(state, { shiftKey: true }, { policy: "submit" });
  assert.equal(shifted.sent, 0);
  assert.equal(sourceText(shifted.state.doc), "jogando");
});

test("a paste is its text, flowing into the line at the caret", () => {
  const state = select(start("comment", "antes depois"), 6);
  const pasted = state.apply(
    state.tr.replaceSelection(
      sourceSlice(state.schema, pastedText("**um**\r\n\n- dois\n", true)),
    ),
  );
  assert.equal(sourceText(pasted.doc), "antes **um**\n\n- dois\ndepois");
  // A one-line field takes the lines as spaces.
  assert.equal(
    pastedText("linha um\n  linha dois", false),
    "linha um linha dois",
  );
});

test("a drop is its text too: what ProseMirror parsed from HTML becomes lines again", () => {
  for (const dialect of ["comment", "thought"] as const) {
    const { multiline } = DIALECTS[dialect];
    const plugin = sourceInputPlugin({
      dialect,
      multiline,
      max: () => null,
      onRefuse: () => {},
    });
    const state = start(dialect, "", [plugin]);
    const { schema } = state;
    // A drop's HTML parsed by ProseMirror: its own line breaks stay inside
    // one line (a line keeps its spaces, `whitespace: "pre"`), which shifted
    // every look after them and stored a line break in a thought.
    const parsed = new Slice(
      Fragment.from(schema.nodes.line.create(null, schema.text("**a**\nb"))),
      0,
      0,
    );
    const transform = plugin.props.transformPasted!;
    const view = { state, dragging: null } as unknown as EditorView;
    const dropped = state.apply(
      state.tr.replaceSelection(transform.call(plugin, parsed, view, false)),
    );
    assert.equal(sourceText(dropped.doc), multiline ? "**a**\nb" : "**a** b");
    dropped.doc.forEach((line) => assert.ok(!line.textContent.includes("\n")));

    // A drop from outside the field brings its plain text, which wins over
    // its HTML, pasted into the text nearest the pointer: here the pointer
    // is past the text (position 0, before the line), and the words still
    // land inside the line, with no empty line beside them.
    const drop = plugin.props.handleDOMEvents!.drop!;
    const data: Record<string, string> = {
      "text/plain": "um\r\ndois",
      "text/html": "<p>outra coisa</p>",
    };
    let after = state;
    let prevented = false;
    const outside = (editable: boolean) =>
      ({
        state,
        dragging: null,
        editable,
        posAtCoords: () => ({ pos: 0, inside: -1 }),
        focus: () => {},
        dispatch: (tr: typeof state.tr) => {
          after = state.apply(tr);
        },
      }) as unknown as EditorView;
    const event = {
      dataTransfer: { getData: (type: string) => data[type] ?? "" },
      clientX: 0,
      clientY: 0,
      preventDefault: () => {
        prevented = true;
      },
    } as unknown as DragEvent;
    // A field turned off takes none (ProseMirror asks before it checks).
    assert.equal(drop.call(plugin, outside(false), event), false);
    assert.ok(!prevented);
    assert.equal(after, state);
    assert.equal(drop.call(plugin, outside(true), event), true);
    assert.ok(prevented);
    assert.equal(sourceText(after.doc), multiline ? "um\ndois" : "um dois");
  }
});

test("a line break the browser wrote inside a line becomes a line, or a space", () => {
  // On Chrome for Android ProseMirror leaves Enter to the browser, and a
  // Shift+Enter there wrote `\n` inside the line, shifting every look
  // after it (`positionOf` counts a line's edges, not a `\n` in it).
  for (const dialect of ["comment", "thought"] as const) {
    const { multiline } = DIALECTS[dialect];
    const plugin = sourceInputPlugin({
      dialect,
      multiline,
      max: () => null,
      onRefuse: () => {},
    });
    const state = atEnd(start(dialect, "linha", [plugin]));
    const broken = state.applyTransaction(state.tr.insertText("\num **x**"));
    const { doc, selection } = broken.state;
    assert.equal(
      sourceText(doc),
      multiline ? "linha\num **x**" : "linha um **x**",
    );
    doc.forEach((line) => assert.ok(!line.textContent.includes("\n")));
    assert.equal(doc.childCount, multiline ? 2 : 1);
    // The caret stays after what was typed.
    assert.equal(offsetOf(doc, selection.head), "linha\num **x**".length);
  }
});

test("the limit counts the stored text, markers and all, and refuses what passes it", () => {
  let refused = 0;
  const limit = sourceInputPlugin({
    dialect: "thought",
    multiline: false,
    max: () => 6,
    onRefuse: () => {
      refused += 1;
    },
  });
  let state = atEnd(start("thought", "", [limit]));
  state = type(state, "**oi**");
  assert.equal(measureText("thought", sourceText(state.doc)), 6);
  state = type(state, "!");
  assert.equal(sourceText(state.doc), "**oi**");
  assert.equal(refused, 1);
  // A text loaded over the limit can be cut down, never grown.
  const over = atEnd(start("thought", "abcdefgh", [limit]));
  const cut = over.apply(
    over.tr.delete(over.selection.from - 1, over.selection.from),
  );
  assert.equal(sourceText(cut.doc), "abcdefg");
  assert.equal(sourceText(type(cut, "x").doc), "abcdefg");
});
